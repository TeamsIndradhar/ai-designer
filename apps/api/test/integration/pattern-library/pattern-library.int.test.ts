import type {
  Design,
  PatternLibraryItem,
  PatternLibraryItemDetail,
  Project,
  WorkingCopy,
} from '@ai-designer/contracts';
import type { GarmentDesignState } from '@ai-designer/garment-model';
import { draftPattern, draftToState, libraryPayload } from '@ai-designer/pattern-model';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';

const shirt = (style: Record<string, unknown> = {}) =>
  draftPattern({
    family: 'top',
    audience: 'men',
    size: 'L',
    style: {
      topType: 'shirt',
      collar: 'shirt',
      closure: 'front_buttons',
      sleeve: 'long',
      cuff: 'shirt',
      ...style,
    },
  }).spec;
const payloadOf = (spec: ReturnType<typeof shirt>, partId?: 'collar') =>
  libraryPayload(spec, draftToState(null, draftPattern(spec)).patternPieces, 'main', partId);

/** Pattern library (ADR-078): private vs shared, search, reuse, similarity, isolation. */
describe('pattern library (integration)', () => {
  let app: INestApplication;
  let t: TenantFixture;
  let other: TenantFixture;

  beforeAll(async () => {
    let baseUrl: string;
    ({ app, baseUrl } = await startTestApp());
    await clearRateLimits(app.get<Redis>(REDIS));
    t = await createTenant(fixtureDeps(baseUrl), 'Pattern Lib', [
      'designer',
      'design_lead',
      'viewer',
    ]);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Lib', []);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  it('saves privately or for everyone, finds by words and styles, reuses and ranks similar', async () => {
    const base = `/v1/orgs/${t.orgId}/pattern-library`;
    const designer = t.members.designer!.client;
    const lead = t.members.design_lead!.client;
    const viewer = t.members.viewer!.client;

    // A designer keeps a mandarin collar for themselves.
    const mine = await designer.post(base, {
      kind: 'part',
      partId: 'collar',
      name: 'House mandarin',
      tags: ['house'],
      scope: 'private',
      payload: payloadOf(shirt({ collar: 'mandarin' }), 'collar'),
    });
    expect(mine.status, await mine.clone().text()).toBe(201);
    const part = await json<PatternLibraryItem>(mine);
    expect(part).toMatchObject({
      kind: 'part',
      partId: 'collar',
      scope: 'private',
      mine: true,
      source: 'saved',
    });
    expect(part.displayId).toMatch(/^PLB-\d{4}$/);
    expect(part.tags).toEqual(expect.arrayContaining(['house', 'Mandarin collar']));
    expect(part.preview.length).toBeGreaterThan(0);
    // Nobody else sees a private item.
    expect((await viewer.get(`${base}/${part.id}`)).status).toBe(404);
    expect((await json<{ items: PatternLibraryItem[] }>(await lead.get(base))).items).toHaveLength(
      0,
    );
    // Sharing with everyone needs publish rights (design lead).
    expect(
      (
        await designer.post(base, {
          kind: 'garment',
          name: 'Shared?',
          scope: 'organization',
          payload: payloadOf(shirt()),
        })
      ).status,
    ).toBe(403);
    expect((await designer.post(`${base}/${part.id}/share`)).status).toBe(403);
    const shared = await lead.post(base, {
      kind: 'garment',
      name: 'Oxford shirt',
      scope: 'organization',
      payload: payloadOf(shirt({ pockets: 'patch' })),
    });
    expect(shared.status, await shared.clone().text()).toBe(201);
    const garment = await json<PatternLibraryItem>(shared);
    // Saving the same pattern again returns what is there.
    const again = await lead.post(base, {
      kind: 'garment',
      name: 'Oxford shirt copy',
      scope: 'organization',
      payload: payloadOf(shirt({ pockets: 'patch' })),
    });
    expect((await json<PatternLibraryItem>(again)).id).toBe(garment.id);

    // Search: words, facets, part, scope.
    const find = async (who: typeof viewer, qs: string) =>
      (await json<{ items: PatternLibraryItem[] }>(await who.get(`${base}?${qs}`))).items.map(
        (i) => i.name,
      );
    expect(await find(viewer, 'q=oxford')).toEqual(['Oxford shirt']);
    expect(await find(viewer, 'q=patch+pocket')).toEqual(['Oxford shirt']);
    expect(await find(designer, 'q=mandarin')).toEqual(['House mandarin']);
    expect(await find(designer, 'facets=collar:mandarin')).toEqual(['House mandarin']);
    expect(await find(designer, 'partId=collar')).toEqual(['House mandarin']);
    expect(await find(designer, 'scope=mine')).toEqual(['House mandarin']);
    expect(await find(designer, 'scope=organization')).toEqual(['Oxford shirt']);
    expect(await find(designer, 'kind=garment&family=top')).toEqual(['Oxford shirt']);

    // Use: counted, pieces returned.
    const used = await json<PatternLibraryItemDetail>(
      await viewer.post(`${base}/${garment.id}/use`),
    );
    expect(used.usageCount).toBe(1);
    expect(used.payload.patternPieces.length).toBeGreaterThan(5);

    // Similar: a shirt with short sleeves still finds the Oxford shirt; a dress finds nothing.
    const sim = await json<{
      items: { item: PatternLibraryItem; score: number; matched: string[] }[];
    }>(await viewer.post(`${base}/similar`, { patternSpec: shirt({ sleeve: 'short' }) }));
    expect(sim.items[0]!.item.id).toBe(garment.id);
    expect(sim.items[0]!.score).toBeGreaterThan(0.5);
    expect(sim.items[0]!.matched).toContain('collar:shirt');
    const none = await json<{ items: unknown[] }>(
      await viewer.post(`${base}/similar`, {
        patternSpec: draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} })
          .spec,
      }),
    );
    expect(none.items).toEqual([]);

    // Start a design from the saved garment: its exact pieces.
    const project = await json<Project>(
      await lead.post(`/v1/orgs/${t.orgId}/projects`, { name: 'From library' }),
    );
    const made = await lead.post(`/v1/orgs/${t.orgId}/projects/${project.id}/block-designs`, {
      name: 'Oxford again',
      patternSpec: shirt(),
      libraryItemId: garment.id,
    });
    expect(made.status, await made.clone().text()).toBe(201);
    const { design } = await json<{ design: Design }>(made);
    const wc = await json<WorkingCopy>(
      await lead.get(`/v1/orgs/${t.orgId}/designs/${design.id}/working-copy`),
    );
    const state = wc.state as unknown as GarmentDesignState;
    expect(state.patternSpec!.style.pockets).toBe('patch');
    expect(state.patternPieces!.filter((p) => p.source === 'library').length).toBeGreaterThan(5);
    // A part cannot start a design.
    expect(
      (
        await designer.post(`/v1/orgs/${t.orgId}/projects/${project.id}/block-designs`, {
          name: 'Collar only',
          patternSpec: shirt(),
          libraryItemId: part.id,
        })
      ).status,
    ).toBe(400);

    // Rename / remove: the author or a library editor; viewers never.
    expect((await viewer.delete(`${base}/${garment.id}`)).status).toBe(403);
    expect((await designer.delete(`${base}/${garment.id}`)).status).toBe(403);
    expect((await designer.patch(`${base}/${part.id}`, { name: 'House band collar' })).status).toBe(
      200,
    );
    expect((await lead.patch(`${base}/${part.id}`, { name: 'Taken' })).status).toBe(404);

    // Other organizations never see anything.
    expect((await other.owner.client.get(`${base}/${garment.id}`)).status).toBe(404);
    expect(
      (
        await json<{ items: unknown[] }>(
          await other.owner.client.get(`/v1/orgs/${other.orgId}/pattern-library`),
        )
      ).items,
    ).toEqual([]);

    expect((await lead.delete(`${base}/${garment.id}`)).status).toBe(204);
    expect((await viewer.get(`${base}/${garment.id}`)).status).toBe(404);
    expect(await find(viewer, 'q=oxford')).toEqual([]);
  });
});
