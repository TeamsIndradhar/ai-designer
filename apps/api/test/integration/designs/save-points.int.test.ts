import { randomUUID } from 'node:crypto';

import type {
  Design,
  EditorState,
  Project,
  SavePoint,
  SubmitOperationResponse,
  UndoHistoryItem,
} from '@ai-designer/contracts';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';

/**
 * Save points and undo after a reload (owner request R2, ADR-094): snapshots of the working copy,
 * restore as one undoable operation (the state before kept as an automatic save point), and the
 * steps since the last commit listed with their labels.
 */
describe('save points (integration)', () => {
  let app: INestApplication;
  let t: TenantFixture;
  let other: TenantFixture;

  beforeAll(async () => {
    let baseUrl: string;
    ({ app, baseUrl } = await startTestApp());
    await clearRateLimits(app.get<Redis>(REDIS));
    t = await createTenant(fixtureDeps(baseUrl), 'Save Point Studio', ['designer', 'viewer']);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Save Points', []);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  it('makes, lists, restores (undoably), renames and deletes save points', async () => {
    const org = `/v1/orgs/${t.orgId}`;
    const designer = t.members.designer!.client;
    const viewer = t.members.viewer!.client;
    const project = await json<Project>(await designer.post(`${org}/projects`, { name: 'SP' }));
    const { design } = await json<{ design: Design }>(
      await designer.post(`${org}/projects/${project.id}/block-designs`, {
        name: 'Skirt',
        patternSpec: { family: 'skirt', audience: 'women', size: 'M' },
      }),
    );
    const d = `${org}/designs/${design.id}`;
    const state = async () => json<EditorState>(await designer.get(`${d}/editor-state`));
    const component = async () => {
      const s = await state();
      const c = (s.workingCopy.state as { components: { componentId: string }[] }).components[0]!;
      return { version: s.workingCopy.version, id: c.componentId };
    };
    const rename = async (name: string, label: string, groupId: string | null = null) => {
      const c = await component();
      const res = await designer.post(`${d}/operations`, {
        expectedVersion: c.version,
        operation: { type: 'rename_component', componentId: c.id, displayName: name },
        meta: { label, groupId },
      });
      expect(res.status, await res.clone().text()).toBe(201);
      return json<SubmitOperationResponse>(res);
    };
    const nameNow = async () =>
      (
        (await state()).workingCopy.state as {
          components: { componentId: string; displayName: string }[];
        }
      ).components[0]!.displayName;

    await rename('Front A', 'Rename to A');
    const body = { id: randomUUID(), name: '10:00 — Rename to A' };
    expect((await viewer.post(`${d}/save-points`, body)).status).toBe(403);
    const made = await designer.post(`${d}/save-points`, body);
    expect(made.status, await made.clone().text()).toBe(201);
    const sp = await json<SavePoint>(made);
    expect(sp).toMatchObject({ name: body.name, auto: false, reason: 'manual' });
    // The same id twice is one save point.
    expect((await json<SavePoint>(await designer.post(`${d}/save-points`, body))).id).toBe(sp.id);
    // An automatic one equal to the newest is not repeated.
    const auto = await json<SavePoint>(
      await designer.post(`${d}/save-points`, {
        id: randomUUID(),
        name: 'auto',
        auto: true,
        reason: 'interval',
      }),
    );
    expect(auto.id).toBe(sp.id);
    expect(
      (await other.owner.client.get(`/v1/orgs/${t.orgId}/designs/${design.id}/save-points`)).status,
    ).toBe(404);

    await rename('Front B', 'Rename to B');
    expect(await nameNow()).toBe('Front B');

    // Restore: the state before becomes an automatic save point, then one undoable operation.
    const v = (await state()).workingCopy.version;
    const restored = await designer.post(`${d}/save-points/${sp.id}/restore`, {
      expectedVersion: v,
      beforeName: 'before restoring',
    });
    expect(restored.status, await restored.clone().text()).toBe(200);
    const op = await json<SubmitOperationResponse>(restored);
    expect(op.operation.operationType).toBe('replace_state');
    expect(op.operation.revertible).toBe(true);
    expect(await nameNow()).toBe('Front A');
    const list = await json<{ items: SavePoint[] }>(await viewer.get(`${d}/save-points`));
    expect(list.items.map((x) => [x.name, x.auto, x.reason])).toEqual([
      ['before restoring', true, 'restore'],
      [body.name, false, 'manual'],
    ]);
    // Restoring again changes nothing.
    expect(
      (
        await designer.post(`${d}/save-points/${sp.id}/restore`, {
          expectedVersion: op.workingCopy.version,
        })
      ).status,
    ).toBe(409);
    // The restore can be undone like any change.
    const undo = await designer.post(`${d}/operations`, {
      expectedVersion: op.workingCopy.version,
      operation: { type: 'revert_operation', operationId: op.operation.id },
    });
    expect(undo.status, await undo.clone().text()).toBe(201);
    expect(await nameNow()).toBe('Front B');

    // Undo history after a reload: my steps with their labels, undone ones still listed.
    const hist = await json<{ items: UndoHistoryItem[] }>(
      await designer.get(`${d}/operations/undo-history`),
    );
    expect(hist.items.map((i) => i.label)).toEqual([
      null,
      'Restore save point “10:00 — Rename to A”',
      'Rename to B',
      'Rename to A',
    ]);
    expect(hist.items[0]!.revertsOperationId).toBe(op.operation.id);
    expect((await viewer.get(`${d}/operations/undo-history`)).status).toBe(200);
    expect(
      (await json<{ items: UndoHistoryItem[] }>(await viewer.get(`${d}/operations/undo-history`)))
        .items,
    ).toEqual([]);

    // Rename and delete.
    const renamed = await designer.patch(`${d}/save-points/${sp.id}`, { name: 'Sleeve reshaped' });
    expect(renamed.status).toBe(200);
    expect((await json<SavePoint>(renamed)).name).toBe('Sleeve reshaped');
    expect((await viewer.delete(`${d}/save-points/${sp.id}`)).status).toBe(403);
    expect((await designer.delete(`${d}/save-points/${sp.id}`)).status).toBe(204);
    expect((await designer.get(`${d}/save-points/${sp.id}`)).status).toBe(404);
  });

  it('a revision restore keeps the state before as an automatic save point', async () => {
    const org = `/v1/orgs/${t.orgId}`;
    const designer = t.members.designer!.client;
    const project = await json<Project>(await designer.post(`${org}/projects`, { name: 'SP2' }));
    const { design } = await json<{ design: Design }>(
      await designer.post(`${org}/projects/${project.id}/block-designs`, {
        name: 'Skirt 2',
        patternSpec: { family: 'skirt', audience: 'women', size: 'M' },
      }),
    );
    const d = `${org}/designs/${design.id}`;
    const s = await json<EditorState>(await designer.get(`${d}/editor-state`));
    const head = s.headRevision!;
    const c = (s.workingCopy.state as { components: { componentId: string }[] }).components[0]!;
    const changed = await json<SubmitOperationResponse>(
      await designer.post(`${d}/operations`, {
        expectedVersion: s.workingCopy.version,
        operation: { type: 'rename_component', componentId: c.componentId, displayName: 'Changed' },
      }),
    );
    const res = await designer.post(`${d}/restore`, {
      revisionId: head.id,
      expectedVersion: changed.workingCopy.version,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const list = await json<{ items: SavePoint[] }>(await designer.get(`${d}/save-points`));
    expect(list.items[0]).toMatchObject({ auto: true, reason: 'restore' });
    expect(list.items[0]!.name).toMatch(/^Before restoring R\d+$/);
  });
});
