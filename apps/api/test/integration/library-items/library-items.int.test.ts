import { type LibraryItem } from '@ai-designer/contracts';
import { newId } from '@ai-designer/db';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../../src/platform/prisma/prisma.service.js';
import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';

/** Photo, fabric and material libraries (ADR-125). */
describe('library items (integration)', () => {
  let app: INestApplication;
  let t: TenantFixture;
  let other: TenantFixture;
  let assetId: string;

  beforeAll(async () => {
    let baseUrl: string;
    ({ app, baseUrl } = await startTestApp());
    await clearRateLimits(app.get<Redis>(REDIS));
    t = await createTenant(fixtureDeps(baseUrl), 'Library Studio', ['designer', 'viewer']);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Library', ['designer']);
    assetId = newId();
    await app.get(PrismaService).asset.create({
      data: {
        id: assetId,
        organizationId: t.orgId,
        displayId: `AST-${assetId.slice(-6)}`,
        assetType: 'source_image',
        status: 'ready',
        bucket: 'b',
        storageKey: `org/${t.orgId}/${assetId}`,
        mediaType: 'image/png',
        fileName: 'kurta.png',
      },
    });
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  const base = (x: TenantFixture) => `/v1/orgs/${x.orgId}/library-items`;

  it('keeps photos once, renames, finds and removes them; the file is protected meanwhile', async () => {
    const designer = t.members.designer!.client;
    const body = { kind: 'garment_photo', name: 'Red kurta', assetId };
    const created = await designer.post(base(t), body);
    expect(created.status, await created.clone().text()).toBe(201);
    const item = await json<LibraryItem>(created);
    const again = await json<LibraryItem>(await designer.post(base(t), { ...body, name: 'Again' }));
    expect(again.id).toBe(item.id);

    const renamed = await designer.patch(`${base(t)}/${item.id}`, { name: 'Festive kurta' });
    expect((await json<LibraryItem>(renamed)).name).toBe('Festive kurta');
    const viewer = t.members.viewer!.client;
    const found = await json<{ items: LibraryItem[] }>(
      await viewer.get(`${base(t)}?kinds=garment_photo,sketch&q=festive`),
    );
    expect(found.items.map((i) => i.id)).toEqual([item.id]);
    const none = await json<{ items: LibraryItem[] }>(await viewer.get(`${base(t)}?kinds=fabric`));
    expect(none.items).toEqual([]);
    expect((await viewer.patch(`${base(t)}/${item.id}`, { name: 'No' })).status).toBe(403);

    const file = `/v1/orgs/${t.orgId}/assets/${assetId}`;
    expect((await t.owner.client.delete(file)).status).toBe(409);
    expect((await designer.delete(`${base(t)}/${item.id}`)).status).toBe(204);
    expect((await t.owner.client.delete(file)).status).toBe(204);
  });

  it('fabrics and materials keep valid details in their own library', async () => {
    const designer = t.members.designer!.client;
    const res = await designer.post(base(t), {
      kind: 'fabric',
      name: 'Cotton lawn',
      data: {
        type: 'fabric',
        composition: '100% cotton',
        widthCm: 140,
        price: 320,
        currency: 'INR',
      },
    });
    const fabric = await json<LibraryItem>(res);
    expect(fabric.data).toMatchObject({ composition: '100% cotton', widthCm: 140, price: 320 });
    expect(fabric.data).not.toHaveProperty('id');
    const bad = [
      { kind: 'fabric', name: 'X', data: { type: 'button' } },
      { kind: 'material', name: 'X', data: { type: 'fabric' } },
      { kind: 'fabric', name: 'X', data: { type: 'fabric', widthCm: -4 } },
      { kind: 'garment_photo', name: 'No picture' },
    ];
    for (const b of bad) expect((await designer.post(base(t), b)).status).toBe(400);
  });

  it('accessories keep their class, change their picture, and take over materials', async () => {
    const designer = t.members.designer!.client;
    const pictures = [newId(), newId()];
    for (const id of pictures)
      await app.get(PrismaService).asset.create({
        data: {
          id,
          organizationId: t.orgId,
          displayId: `AST-${id.slice(-6)}`,
          assetType: 'source_image',
          status: 'ready',
          bucket: 'b',
          storageKey: `org/${t.orgId}/${id}`,
          mediaType: 'image/png',
          fileName: 'rose.png',
        },
      });
    const item = await json<LibraryItem>(
      await designer.post(base(t), {
        kind: 'accessory',
        name: 'Rose',
        assetId: pictures[0],
        data: { type: 'other', accessory: 'embroidery', supplier: 'Thread House', price: 45 },
      }),
    );
    expect(item).toMatchObject({ kind: 'accessory', data: { accessory: 'embroidery', price: 45 } });
    const changed = await json<LibraryItem>(
      await designer.patch(`${base(t)}/${item.id}`, { assetId: pictures[1] }),
    );
    expect(changed).toMatchObject({ assetId: pictures[1], data: { supplier: 'Thread House' } });
    const wrong = await designer.patch(`${base(t)}/${item.id}`, { assetId: newId() });
    expect(wrong.status).toBe(404);

    const button = await json<LibraryItem>(
      await designer.post(base(t), { kind: 'material', name: 'Shell', data: { type: 'button' } }),
    );
    const moved = await designer.patch(`${base(t)}/${button.id}`, {
      kind: 'accessory',
      data: { ...button.data, accessory: 'button' },
    });
    expect((await json<LibraryItem>(moved)).kind).toBe('accessory');
    const toFabric = await designer.patch(`${base(t)}/${button.id}`, { kind: 'fabric' });
    expect(toFabric.status).toBe(400);
  });

  it('another organization sees and touches nothing', async () => {
    const mine = await json<LibraryItem>(
      await t.members.designer!.client.post(base(t), { kind: 'fabric', name: 'Private' }),
    );
    const them = other.members.designer!.client;
    expect((await them.get(base(t))).status).toBe(404);
    expect((await them.patch(`${base(other)}/${mine.id}`, { name: 'Mine now' })).status).toBe(404);
    expect((await them.delete(`${base(other)}/${mine.id}`)).status).toBe(404);
    const theirs = await them.post(base(other), {
      kind: 'garment_photo',
      name: 'Stolen',
      assetId,
    });
    expect(theirs.status).toBe(404);
  });
});
