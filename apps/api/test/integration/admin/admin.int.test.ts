import type { AdminMember, AdminOrganization, AdminUser } from '@ai-designer/contracts';
import type { INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../../../src/platform/prisma/prisma.service.js';
import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { startTestApp } from '../app-factory.js';
import { newEmail, signedInUser, TEST_PASSWORD } from '../helpers/accounts.js';
import { TestClient } from '../helpers/http-client.js';
import { tokenFromLink, waitForEmail } from '../helpers/mailpit.js';

const json = async <T>(res: Response) => (await res.json()) as T;
const code = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;
const NEW_PASSWORD = 'a brand new passphrase';

describe('platform administration (integration, ADR-133)', () => {
  const operatorEmail = newEmail('operator');
  const secondOperatorEmail = newEmail('operator2');
  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let operator: TestClient;

  beforeAll(async () => {
    ({ app, baseUrl } = await startTestApp({
      // As people type it: spaces and capitals.
      PLATFORM_ADMIN_EMAILS: ` ${operatorEmail.toUpperCase()} , ${secondOperatorEmail}`,
    }));
    prisma = app.get(PrismaService);
    operator = (await signedInUser(baseUrl, operatorEmail, 'Olga Operator', { mfa: false })).client;
  });
  beforeEach(async () => {
    const redis = app.get<Redis>(REDIS);
    const keys = await redis.keys('aid:rl:*');
    if (keys.length) await redis.del(...keys);
  });
  afterAll(async () => {
    await app.close();
  });

  const login = async (email: string, password: string) => {
    const client = new TestClient(baseUrl);
    return { client, res: await client.post('/v1/auth/login', { email, password }) };
  };
  async function organization(name = 'Mill One') {
    const email = newEmail('boss');
    const res = await operator.post('/v1/admin/organizations', {
      name,
      owner: { email, displayName: 'Bea Boss', password: TEST_PASSWORD },
    });
    expect(res.status).toBe(201);
    return { org: await json<AdminOrganization>(res), email };
  }
  const members = async (orgId: string) =>
    (
      await json<{ items: AdminMember[] }>(
        await operator.get(`/v1/admin/organizations/${orgId}/members`),
      )
    ).items;

  it('is closed to everybody else, organization owners included', async () => {
    const owner = await signedInUser(baseUrl, newEmail('owner'), 'Owner');
    expect((await owner.client.post('/v1/orgs', { name: 'Own Org' })).status).toBe(201);
    for (const path of ['/v1/admin/organizations', '/v1/admin/users']) {
      expect((await new TestClient(baseUrl).get(path)).status).toBe(401);
      const res = await owner.client.get(path);
      expect(res.status).toBe(403);
      expect(await code(res)).toBe('PERMISSION_DENIED');
    }
    const create = await owner.client.post('/v1/admin/users', {
      email: newEmail(),
      displayName: 'X',
      password: TEST_PASSWORD,
    });
    expect(create.status).toBe(403);
    expect(
      (await json<{ platformAdmin: boolean }>(await owner.client.get('/v1/me'))).platformAdmin,
    ).toBe(false);
    expect(
      (await json<{ platformAdmin: boolean }>(await operator.get('/v1/me'))).platformAdmin,
    ).toBe(true);
  });

  it('creates an organization whose owner can sign in and work at once', async () => {
    const { org, email } = await organization('Mill Two');
    expect(org).toMatchObject({ name: 'Mill Two', status: 'active', memberCount: 1 });
    expect(org.owners[0]!.email).toBe(email);
    const { client, res } = await login(email, TEST_PASSWORD);
    expect(res.status).toBe(200);
    const mine = await json<{ items: { id: string; membership: { roles: string[] } }[] }>(
      await client.get('/v1/orgs'),
    );
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({
      id: org.id,
      membership: { roles: ['organization_owner'] },
    });
  });

  it('gives an operator no access to an organization’s own content', async () => {
    const { org } = await organization();
    expect((await operator.get(`/v1/orgs/${org.id}/projects`)).status).toBe(404);
    expect((await operator.get(`/v1/orgs/${org.id}/members`)).status).toBe(404);
  });

  it('adds people with or without an account, changes their role and removes them', async () => {
    const { org } = await organization();
    const email = newEmail('designer');
    const path = `/v1/admin/organizations/${org.id}/members`;
    // Nobody has this email yet, so a name is needed.
    expect((await operator.post(path, { email, role: 'designer' })).status).toBe(400);
    const added = await operator.post(path, {
      email,
      displayName: 'Dana Designer',
      password: TEST_PASSWORD,
      role: 'designer',
    });
    expect(added.status).toBe(201);
    const dana = await json<AdminMember>(added);
    expect(dana).toMatchObject({ roles: ['designer'], accountStatus: 'active' });
    expect(await code(await operator.post(path, { email, role: 'viewer' }))).toBe('CONFLICT');
    const { client } = await login(email, TEST_PASSWORD);
    expect((await client.get(`/v1/orgs/${org.id}/projects`)).status).toBe(200);

    // The same person in a second organization; their password is never changed on the way.
    const { org: other } = await organization('Mill Three');
    const again = `/v1/admin/organizations/${other.id}/members`;
    expect(
      await code(await operator.post(again, { email, password: NEW_PASSWORD, role: 'viewer' })),
    ).toBe('CONFLICT');
    expect((await operator.post(again, { email, role: 'viewer' })).status).toBe(201);

    const changed = await operator.patch(`${path}/${dana.membershipId}`, { roles: ['viewer'] });
    expect((await json<AdminMember>(changed)).roles).toEqual(['viewer']);
    expect((await operator.delete(`${path}/${dana.membershipId}`)).status).toBe(204);
    // Cut off at once here, still in the other one.
    expect((await client.get(`/v1/orgs/${org.id}/projects`)).status).toBe(404);
    expect((await client.get(`/v1/orgs/${other.id}/projects`)).status).toBe(200);
    expect((await members(org.id)).map((m) => m.email)).not.toContain(email);
  });

  it('keeps an owner in every organization', async () => {
    const { org } = await organization();
    const path = `/v1/admin/organizations/${org.id}/members`;
    const [boss] = await members(org.id);
    for (const res of [
      await operator.delete(`${path}/${boss!.membershipId}`),
      await operator.patch(`${path}/${boss!.membershipId}`, { roles: ['viewer'] }),
      await operator.patch(`${path}/${boss!.membershipId}`, { status: 'suspended' }),
    ])
      expect(await code(res)).toBe('LAST_OWNER_REQUIRED');
    const heir = await json<AdminMember>(
      await operator.post(path, {
        email: newEmail('heir'),
        displayName: 'Hari Heir',
        password: TEST_PASSWORD,
        role: 'organization_admin',
      }),
    );
    const made = await operator.patch(`${path}/${heir.membershipId}`, {
      roles: ['organization_owner'],
    });
    expect((await json<AdminMember>(made)).roles).toEqual(['organization_owner']);
    expect((await operator.delete(`${path}/${boss!.membershipId}`)).status).toBe(204);
  });

  it('suspends an organization for everybody, and opens it again', async () => {
    const { org, email } = await organization();
    const { client } = await login(email, TEST_PASSWORD);
    const projects = async () => (await client.get(`/v1/orgs/${org.id}/projects`)).status;
    expect(await projects()).toBe(200);
    const path = `/v1/admin/organizations/${org.id}`;
    expect((await operator.patch(path, { status: 'suspended' })).status).toBe(200);
    expect(await projects()).toBe(404);
    expect((await operator.patch(path, { status: 'active', name: 'Mill Renamed' })).status).toBe(
      200,
    );
    expect(await projects()).toBe(200);
  });

  it('sets a password: the old one and every session stop working', async () => {
    const { email } = await organization();
    const { client } = await login(email, TEST_PASSWORD);
    const user = (
      await json<{ items: AdminUser[] }>(
        await operator.get(`/v1/admin/users?q=${encodeURIComponent(email)}`),
      )
    ).items[0]!;
    expect(user.organizations).toHaveLength(1);
    const path = `/v1/admin/users/${user.id}/password`;
    expect((await operator.post(path, { method: 'set', password: 'short' })).status).toBe(400);
    expect((await operator.post(path, { method: 'set', password: NEW_PASSWORD })).status).toBe(204);
    expect((await client.get('/v1/me')).status).toBe(401);
    expect((await login(email, TEST_PASSWORD)).res.status).toBe(401);
    expect((await login(email, NEW_PASSWORD)).res.status).toBe(200);
    const event = await prisma.auditEvent.findFirst({
      where: { eventType: 'platform.user.password_set', resourceId: user.id },
    });
    expect(event?.actorId).not.toBe(user.id);
    expect(JSON.stringify(event)).not.toContain(NEW_PASSWORD);
  });

  it('emails a link: a new account is welcomed, an existing one gets a reset', async () => {
    const email = newEmail('invitee');
    const created = await operator.post('/v1/admin/users', { email, displayName: 'Ivy Invitee' });
    expect(created.status).toBe(201);
    const ivy = await json<AdminUser>(created);
    expect(ivy.status).toBe('pending_verification');
    const mail = await waitForEmail(email, /account is ready/i);
    const reset = await new TestClient(baseUrl).post('/v1/auth/password/reset', {
      token: tokenFromLink(mail.text, '/reset-password'),
      newPassword: NEW_PASSWORD,
    });
    expect(reset.status).toBe(200);
    expect((await login(email, NEW_PASSWORD)).res.status).toBe(200);
    expect(
      (await operator.post(`/v1/admin/users/${ivy.id}/password`, { method: 'email' })).status,
    ).toBe(204);
    await waitForEmail(email, /reset your password/i);
  });

  it('blocks and unblocks an account', async () => {
    const { email, org } = await organization();
    const { client } = await login(email, TEST_PASSWORD);
    const id = org.owners[0]!.userId;
    expect((await operator.patch(`/v1/admin/users/${id}`, { status: 'suspended' })).status).toBe(
      200,
    );
    expect((await client.get('/v1/me')).status).toBe(401);
    expect(await code((await login(email, TEST_PASSWORD)).res)).toBe('ACCOUNT_NOT_ACTIVE');
    // A blocked account is not opened by a new password or by adding it somewhere.
    expect(
      await code(
        await operator.post(`/v1/admin/users/${id}/password`, {
          method: 'set',
          password: NEW_PASSWORD,
        }),
      ),
    ).toBe('CONFLICT');
    expect((await operator.patch(`/v1/admin/users/${id}`, { status: 'active' })).status).toBe(200);
    expect((await login(email, TEST_PASSWORD)).res.status).toBe(200);
  });

  it('an operator cannot take over or lock out an operator', async () => {
    await signedInUser(baseUrl, secondOperatorEmail, 'Otto Operator', { mfa: false });
    for (const email of [operatorEmail, secondOperatorEmail]) {
      const id = (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
      expect(
        await code(await operator.patch(`/v1/admin/users/${id}`, { status: 'suspended' })),
      ).toBe('CONFLICT');
      expect(
        await code(
          await operator.post(`/v1/admin/users/${id}/password`, {
            method: 'set',
            password: NEW_PASSWORD,
          }),
        ),
      ).toBe('CONFLICT');
    }
    expect((await operator.get('/v1/admin/users')).status).toBe(200);
  });

  it('asks for two-step verification when the server requires it', async () => {
    const strictEmail = newEmail('strict');
    const strict = await startTestApp({
      PLATFORM_ADMIN_EMAILS: strictEmail,
      PLATFORM_ADMIN_REQUIRE_MFA: 'true',
    });
    try {
      const plain = await signedInUser(strict.baseUrl, strictEmail, 'Stella', { mfa: false });
      const res = await plain.client.get('/v1/admin/users');
      expect(res.status).toBe(403);
      expect(await code(res)).toBe('MFA_REQUIRED');
    } finally {
      await strict.app.close();
    }
  });
});
