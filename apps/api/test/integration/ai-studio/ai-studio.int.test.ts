import { FAKE_MODELS, FakeProvider, supports } from '@ai-designer/ai';
import type {
  AiStatus,
  Analysis,
  Design,
  Look,
  Project,
  TechPack,
  TechPackSummary,
  WorkingCopy,
} from '@ai-designer/contracts';
import {
  analyzeDesign,
  fakeResponders,
  readSketch,
  suggestFromFabric,
} from '@ai-designer/design-ai';
import type { GarmentDesignState } from '@ai-designer/garment-model';
import { EicarTestScanner, processAsset } from '@ai-designer/media';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../src/platform/config/app-config.js';
import { PrismaService } from '../../../src/platform/prisma/prisma.service.js';
import { REDIS } from '../../../src/platform/redis/redis.module.js';
import {
  OBJECT_STORAGE,
  type ObjectStorage,
} from '../../../src/platform/storage/object-storage.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';
import type { TestClient } from '../helpers/http-client.js';

/**
 * AI studio API (ADR-056). The worker's jobs are covered by the e2e demo flow; here the analysis
 * result is produced in-process with the fake provider (exactly what the worker stores) so the API
 * side — preflight, review → design, library reuse, tech pack requests — is tested on its own.
 */
describe('AI studio: analyzer and tech packs (integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let config: AppConfig;
  let prisma: PrismaService;
  let storage: ObjectStorage;
  let redis: Redis;
  let t: TenantFixture;
  let other: TenantFixture;
  let designer: TestClient;
  let viewer: TestClient;
  let orgId: string;
  let project: Project;

  const org = () => `/v1/orgs/${orgId}`;

  const png = (color: string) =>
    sharp({ create: { width: 400, height: 500, channels: 3, background: color } })
      .png()
      .toBuffer();

  async function uploadImage(fileName: string, color: string, assetType = 'source_image') {
    const bytes = await png(color);
    const start = await designer.post(`${org()}/assets/uploads`, {
      assetType,
      fileName,
      mediaType: 'image/png',
      sizeBytes: bytes.length,
    });
    expect(start.status).toBe(201);
    const body = await json<{ asset: { id: string }; uploadUrl: string }>(start);
    await designer.putBytes(body.uploadUrl, bytes);
    await processAsset(
      {
        prisma,
        storage,
        scanner: new EicarTestScanner(),
        buckets: config.storage.buckets,
        maxPixels: 50_000_000,
      },
      body.asset.id,
    );
    return body.asset.id;
  }

  /** What the worker does for `design.analysis` (minus crops), with the fake provider. */
  async function completeAnalysis(a: Analysis, hint: string) {
    const result = await analyzeDesign(
      {
        images: a.inputs.map((i, index) => ({
          index,
          role: i.role,
          fileName: i.fileName,
          image: { mediaType: 'image/png', data: new Uint8Array([1]) },
        })),
        garmentHint: hint,
      },
      { provider: new FakeProvider(fakeResponders), library: [] },
    );
    await prisma.designAnalysis.update({
      where: { id: a.id },
      data: {
        status: 'succeeded',
        stage: null,
        result: JSON.parse(JSON.stringify(result)) as object,
        completedAt: new Date(),
      },
    });
  }

  beforeAll(async () => {
    ({ app, baseUrl, config } = await startTestApp());
    prisma = app.get(PrismaService);
    storage = app.get(OBJECT_STORAGE);
    redis = app.get(REDIS);
    await clearRateLimits(redis);
    t = await createTenant(fixtureDeps(baseUrl), 'Studio Atelier', ['designer', 'viewer']);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Studio', []);
    orgId = t.orgId;
    designer = t.members.designer!.client;
    viewer = t.members.viewer!.client;
    project = await json<Project>(await designer.post(`${org()}/projects`, { name: 'SS27 AI' }));
  }, 120_000);

  beforeEach(async () => {
    await clearRateLimits(redis);
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports providers without secrets', async () => {
    const res = await designer.get(`${org()}/ai/status`);
    expect(res.status).toBe(200);
    const status = await json<AiStatus>(res);
    expect(status.providers.map((p) => p.name).sort()).toEqual(['fake', 'gemini', 'openai']);
    expect(JSON.stringify(status)).not.toMatch(/api[_-]?key/i);
  });

  it('analysis → review → design with fabrics, library entries and provisional patterns', async () => {
    const sketch = await uploadImage('shirt-sketch.png', '#ffffff', 'sketch');
    const fabric = await uploadImage('blue-oxford.png', '#3b5b8c', 'fabric_image');

    // Viewers cannot run AI.
    const denied = await viewer.post(`${org()}/projects/${project.id}/analyses`, {
      inputs: [{ assetId: sketch, role: 'sketch' }],
    });
    expect(denied.status).toBe(403);

    const res = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      inputs: [
        { assetId: sketch, role: 'sketch' },
        { assetId: fabric, role: 'fabric' },
      ],
      garmentHint: 'shirt',
      provider: 'fake',
    });
    expect(res.status).toBe(201);
    const analysis = await json<Analysis>(res);
    expect(analysis).toMatchObject({ status: 'queued', provider: 'fake' });
    expect(analysis.displayId).toMatch(/^ANL-/);
    const job = await prisma.job.findFirst({
      where: { kind: 'design.analysis' },
      orderBy: { createdAt: 'desc' },
    });
    expect(job?.payload).toEqual({ analysisId: analysis.id });

    // Creating a design before it finished is refused.
    const early = await designer.post(`${org()}/analyses/${analysis.id}/design`, {
      name: 'Too early',
    });
    expect(early.status).toBe(409);

    await completeAnalysis(analysis, 'shirt');
    const done = await json<Analysis>(await designer.get(`${org()}/analyses/${analysis.id}`));
    expect(done.status).toBe('succeeded');
    expect(
      (done.result as { decomposition: { garment: { category: string } } }).decomposition.garment
        .category,
    ).toBe('woven_shirt');

    // Cross-tenant: 404.
    expect((await other.owner.client.get(`/v1/orgs/${orgId}/analyses/${analysis.id}`)).status).toBe(
      404,
    );

    const created = await designer.post(`${org()}/analyses/${analysis.id}/design`, {
      name: 'AI oxford shirt',
      decisions: { pocket: 'skip' },
      fabricAssignments: { body: 'fabric_a', collar: 'fabric_a' },
    });
    expect(created.status).toBe(201);
    const out = await json<{
      design: Design;
      libraryEntriesCreated: number;
      fabricsCreated: number;
      notes: string[];
    }>(created);
    expect(out.fabricsCreated).toBeGreaterThanOrEqual(1);
    expect(out.libraryEntriesCreated).toBeGreaterThan(3);
    const wc = await json<WorkingCopy>(
      await designer.get(`${org()}/designs/${out.design.id}/working-copy`),
    );
    const state = wc.state as unknown as GarmentDesignState;
    expect(state.garmentCategory).toBe('woven_shirt');
    expect(state.components.some((c) => c.displayName === 'Chest pocket')).toBe(false);
    expect(state.patternPieces?.length).toBeGreaterThan(5);
    expect(state.sources?.map((s) => s.role)).toEqual(['sketch', 'fabric']);
    const collar = state.components.find((c) => c.componentType === 'collar')!;
    expect(collar.properties['material.fabric_ref']?.status).toBe('confirmed');
    for (const c of state.components)
      for (const pv of Object.values(c.properties))
        if (pv.sourceType === 'ai_interpretation') expect(pv.status).not.toBe('confirmed');

    // The new library entries carry a match signature (so the next analysis can reuse them).
    const cuffs = await prisma.artifact.findMany({
      where: { organizationId: orgId, category: 'cuff', tags: { has: 'ai' } },
      include: { currentRevision: true },
    });
    expect(cuffs).toHaveLength(1);
    expect(
      (cuffs[0]!.currentRevision!.definition as { matchSignature?: unknown }).matchSignature,
    ).toMatchObject({
      componentType: 'cuff',
    });

    // Tech pack: for the committed head revision; queued for the worker.
    const tp = await designer.post(`${org()}/designs/${out.design.id}/techpacks`, {
      provider: 'fake',
    });
    expect(tp.status).toBe(201);
    const summary = await json<TechPackSummary>(tp);
    expect(summary).toMatchObject({
      status: 'queued',
      revisionLabel: 'R001',
      designId: out.design.id,
    });
    expect(summary.displayId).toMatch(/^TPK-/);
    expect(
      (
        await prisma.job.findFirst({
          where: { kind: 'techpack.generate' },
          orderBy: { createdAt: 'desc' },
        })
      )?.payload,
    ).toEqual({ techPackId: summary.id });
    const list = await json<{ items: TechPackSummary[] }>(
      await viewer.get(`${org()}/designs/${out.design.id}/techpacks`),
    );
    expect(list.items.map((i) => i.id)).toEqual([summary.id]);
    const one = await json<TechPack>(await viewer.get(`${org()}/techpacks/${summary.id}`));
    expect(one.document).toBeNull();
    expect((await viewer.post(`${org()}/designs/${out.design.id}/techpacks`, {})).status).toBe(403);
    expect((await other.owner.client.get(`/v1/orgs/${orgId}/techpacks/${summary.id}`)).status).toBe(
      404,
    );
  });

  it('sketch → AI reading → drafted pattern design with dimensions (ADR-058)', async () => {
    const sketch = await uploadImage('party-dress.png', '#ffffff', 'sketch');
    const res = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      mode: 'sketch',
      inputs: [{ assetId: sketch, role: 'sketch' }],
      audience: 'girls',
      size: '8y',
      provider: 'fake',
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const a = await json<Analysis>(res);
    expect(a).toMatchObject({ mode: 'sketch', size: '8y', audience: 'girls' });
    // Simulate the worker: read the sketch.
    const reading = await readSketch(
      {
        images: [{ mediaType: 'image/png', data: new Uint8Array([1]) }],
        audience: 'girls',
        size: '8y',
      },
      { provider: new FakeProvider(fakeResponders) },
    );
    await prisma.designAnalysis.update({
      where: { id: a.id },
      data: {
        status: 'succeeded',
        stage: null,
        result: JSON.parse(JSON.stringify(reading)) as object,
        completedAt: new Date(),
      },
    });
    const bad = await designer.post(`${org()}/analyses/${a.id}/design`, {
      name: 'Broken',
      patternSpec: { family: 'cape', audience: 'girls', size: '8y' },
    });
    expect(bad.status).toBe(400);
    const created = await designer.post(`${org()}/analyses/${a.id}/design`, {
      name: 'Party dress',
      patternSpec: {
        ...reading.spec,
        style: { ...reading.spec.style, sleeve: 'long', cuff: 'band' },
      },
    });
    expect(created.status, await created.clone().text()).toBe(201);
    const out = await json<{ design: Design }>(created);
    const wc = await json<WorkingCopy>(
      await designer.get(`${org()}/designs/${out.design.id}/working-copy`),
    );
    const state = wc.state as unknown as GarmentDesignState;
    expect(state.patternSpec).toMatchObject({
      family: 'dress',
      size: '8y',
      style: { sleeve: 'long' },
    });
    expect(state.sources).toEqual([{ assetId: sketch, role: 'sketch', label: 'party-dress.png' }]);
    const names = state.patternPieces!.map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'Bodice front',
        'Bodice back',
        'Sleeve',
        'Sleeve band',
        'Skirt front',
        'Skirt back',
      ]),
    );
    // ADR-078: the generated pattern is in the organization's pattern library, by default.
    const lib = await json<{
      items: {
        name: string;
        source: string;
        scope: string;
        sourceDesignId: string;
        facets: string[];
      }[];
    }>(await viewer.get(`${org()}/pattern-library?source=generated`));
    const gen = lib.items.find((i) => i.sourceDesignId === out.design.id)!;
    expect(gen).toMatchObject({ name: 'Party dress', source: 'generated', scope: 'organization' });
    expect(gen.facets).toEqual(
      expect.arrayContaining(['family:dress', 'sleeve:long', 'cuff:band']),
    );
    const front = state.patternPieces!.find((p) => p.name === 'Bodice front')!;
    expect(front.edges!.map((e) => e.name)).toEqual(
      expect.arrayContaining(['neck', 'shoulder', 'armhole', 'side', 'waist']),
    );
    expect(front.draft).toMatchObject({ method: 'parametric', template: 'bodice_front' });

    // Look preview (ADR-064): drawn from the patterns of the committed head revision.
    const lookRes = await designer.post(`${org()}/designs/${out.design.id}/looks`, {
      provider: 'fake',
      note: 'first try',
      views: ['right', 'front', 'front'],
    });
    expect(lookRes.status, await lookRes.clone().text()).toBe(201);
    const look = await json<Look>(lookRes);
    expect(look).toMatchObject({
      status: 'queued',
      style: 'model',
      note: 'first try',
      revisionLabel: 'R001',
      designId: out.design.id,
    });
    expect(look.displayId).toMatch(/^LOK-/);
    // Only the chosen views (deduplicated, fixed order) — each one is an AI image.
    expect(look.views.map((v) => [v.view, v.assetId])).toEqual([
      ['front', null],
      ['right', null],
    ]);
    const none = await designer.post(`${org()}/designs/${out.design.id}/looks`, {
      provider: 'fake',
      views: [],
    });
    expect(none.status).toBe(400);
    // A line sketch draws only front and back, each garment on its own.
    const sideSketch = await designer.post(`${org()}/designs/${out.design.id}/looks`, {
      provider: 'fake',
      style: 'sketch',
      views: ['front', 'left'],
    });
    expect(sideSketch.status).toBe(400);
    expect(await prisma.job.count({ where: { kind: 'look.generate' } })).toBe(1);
    const sketchRes = await designer.post(`${org()}/designs/${out.design.id}/looks`, {
      provider: 'fake',
      style: 'sketch',
      views: ['back', 'front'],
    });
    expect(sketchRes.status, await sketchRes.clone().text()).toBe(201);
    const sketchLook = await json<Look>(sketchRes);
    expect(sketchLook.style).toBe('sketch');
    expect(sketchLook.views.map((v) => [v.garment, v.view])).toEqual([
      ['main', 'front'],
      ['main', 'back'],
    ]);
    expect(sketchLook.views[0]!.garmentName).toBe('Dress');
    expect(look.views.every((v) => v.garment === null)).toBe(true);
    expect(
      (
        await prisma.job.findFirst({
          where: { kind: 'look.generate' },
          orderBy: { createdAt: 'desc' },
        })
      )?.payload,
    ).toEqual({ lookId: sketchLook.id });
    const looks = await json<{ items: Look[] }>(
      await viewer.get(`${org()}/designs/${out.design.id}/looks`),
    );
    expect(looks.items.map((l) => l.id)).toEqual([sketchLook.id, look.id]);
    expect((await viewer.get(`${org()}/looks/${look.id}`)).status).toBe(200);
    expect((await viewer.post(`${org()}/designs/${out.design.id}/looks`, {})).status).toBe(403);
    expect((await other.owner.client.get(`/v1/orgs/${orgId}/looks/${look.id}`)).status).toBe(404);
    // Tech pack size range (ADR-067): checked against the standard, ordered, custom charts copied.
    const tpBase = `${org()}/designs/${out.design.id}/techpacks`;
    const badSize = await designer.post(tpBase, {
      provider: 'fake',
      sizing: { system: 'uk', baseSize: '7-8y', sizes: ['M'] },
    });
    expect(badSize.status).toBe(400);
    // ADR-128: the model for the sewing instructions is kept; one that is not connected is refused.
    const fakeModel = {
      provider: 'fake',
      model: FAKE_MODELS.find((m) => supports(m, 'techpack_documentation'))!.id,
    };
    const withModel = await designer.post(tpBase, {
      kind: 'techpack',
      sewingInstructions: true,
      model: fakeModel,
    });
    expect(withModel.status, await withModel.clone().text()).toBe(201);
    const withModelRow = await prisma.techPack.findUnique({
      where: { id: (await json<{ id: string }>(withModel)).id },
    });
    expect(withModelRow!.options).toMatchObject({ sewingInstructions: true, model: fakeModel });
    const unknown = await designer.post(tpBase, {
      kind: 'techpack',
      sewingInstructions: true,
      model: { provider: 'fake', model: 'no-such-model' },
    });
    expect(unknown.ok).toBe(false);
    const graded = await designer.post(tpBase, {
      provider: 'fake',
      sizing: { system: 'uk', baseSize: '7-8y', sizes: ['9-10y', '5-6y', '7-8y'] },
    });
    expect(graded.status, await graded.clone().text()).toBe(201);
    const gradedRow = await prisma.techPack.findUnique({
      where: { id: (await json<{ id: string }>(graded)).id },
    });
    expect((gradedRow!.options as { sizing: unknown }).sizing).toEqual({
      system: 'uk',
      baseSize: '7-8y',
      sizes: ['5-6y', '7-8y', '9-10y'],
    });
    const boysChart = await json<{ id: string }>(
      await designer.post(`${org()}/size-charts`, {
        name: 'Boys house',
        audience: 'boys',
        sizes: [{ label: 'B1', body: { height: 1200 } }],
      }),
    );
    expect(
      (
        await designer.post(tpBase, {
          provider: 'fake',
          sizing: { system: 'custom', chartId: boysChart.id, baseSize: 'B1', sizes: ['B1'] },
        })
      ).status,
    ).toBe(400);
    const girlsChart = await json<{ id: string }>(
      await designer.post(`${org()}/size-charts`, {
        name: 'Girls house',
        audience: 'girls',
        sizes: [
          { label: 'G1', body: { height: 1160 } },
          { label: 'G2', body: { height: 1280 } },
        ],
      }),
    );
    const custom = await designer.post(tpBase, {
      provider: 'fake',
      sizing: { system: 'custom', chartId: girlsChart.id, baseSize: 'G1', sizes: ['G2'] },
    });
    expect(custom.status, await custom.clone().text()).toBe(201);
    const customRow = await prisma.techPack.findUnique({
      where: { id: (await json<{ id: string }>(custom)).id },
    });
    expect((customRow!.options as { sizing: unknown }).sizing).toMatchObject({
      system: 'custom',
      customChart: { name: 'Girls house', audience: 'girls' },
      sizes: ['G1', 'G2'],
    });

    // R7: the build-only tech pack uses the design's own standard and base size (extra sizes of it
    // only), no AI, the tech pack's look (none finished yet) and the skipped materials.
    const spec = (await prisma.designRevision.findFirst({
      where: { designId: out.design.id },
      orderBy: { revisionNumber: 'desc' },
    }))!.snapshot as { patternSpec: { size: string; sizeSystem?: string } };
    expect(
      (await designer.post(tpBase, { kind: 'techpack', extraSizes: ['XXL-not-a-size'] })).status,
    ).toBe(400);
    const build = await designer.post(tpBase, {
      kind: 'techpack',
      extraSizes: [],
      toBeSpecified: ['care_label'],
      cuttingLayout: false,
    });
    expect(build.status, await build.clone().text()).toBe(201);
    const buildSummary = await json<TechPackSummary>(build);
    expect(buildSummary.kind).toBe('techpack');
    const buildRow = await prisma.techPack.findUnique({ where: { id: buildSummary.id } });
    expect(buildRow!.options).toMatchObject({
      kind: 'techpack',
      toBeSpecified: ['care_label'],
      cuttingLayout: false,
      cover: null,
      sizing: { baseSize: spec.patternSpec.size, sizes: [spec.patternSpec.size] },
    });
    expect((buildRow!.options as { designerName?: string }).designerName).toBeTruthy();
    expect(
      (await designer.patch(`${org()}/looks/${look.id}`, { usedInTechPack: true })).status,
    ).toBe(409);
    expect((await viewer.patch(`${org()}/looks/${look.id}`, { usedInTechPack: true })).status).toBe(
      403,
    );

    // A stored view is protected from deletion while the look references it.
    const view = await uploadImage('front.png', '#dddddd');
    await prisma.designLook.update({
      where: { id: look.id },
      data: { status: 'succeeded', views: [{ view: 'front', assetId: view, note: null }] },
    });
    const del = await t.owner.client.delete(`${org()}/assets/${view}`);
    expect(del.status, await del.clone().text()).toBe(409);

    // ADR-130: the cover's picture. A finished look of these patterns is used; "always" adds a new
    // one for the tech pack's job to draw; stopping the tech pack ends it.
    type Cover = { lookId: string; assetId: string | null; note?: string } | null;
    const pack = async (body: object) => {
      const res = await designer.post(tpBase, { kind: 'techpack', provider: 'fake', ...body });
      expect(res.status, await res.clone().text()).toBe(201);
      const { id } = await json<TechPackSummary>(res);
      const row = await prisma.techPack.findUnique({ where: { id } });
      return { id, cover: (row!.options as { cover: Cover }).cover };
    };
    await prisma.designLook.update({ where: { id: look.id }, data: { style: 'model' } });
    const shown = (await prisma.designLook.findUnique({ where: { id: look.id } }))!;
    const head = (await prisma.designRevision.findFirst({
      where: { designId: out.design.id },
      orderBy: { revisionNumber: 'desc' },
    }))!;
    await prisma.designLook.update({ where: { id: look.id }, data: { revisionId: head.id } });
    expect((await pack({ drawLook: 'if_needed' })).cover).toEqual({
      lookId: look.id,
      lookDisplayId: shown.displayId,
      assetId: view,
    });
    // A line sketch does not do when the design is set to "on a model".
    await prisma.designLook.update({ where: { id: look.id }, data: { style: 'sketch' } });
    expect((await pack({ drawLook: 'if_needed' })).cover).toMatchObject({ assetId: null });
    expect((await pack({ cover: 'flat', drawLook: 'if_needed' })).cover).toBeNull();
    const fresh = await pack({ drawLook: 'always' });
    expect(fresh.cover).toMatchObject({ assetId: null });
    expect(
      await prisma.designLook.findUnique({ where: { id: fresh.cover!.lookId } }),
    ).toMatchObject({ status: 'queued', style: 'model', revisionId: head.id, jobId: null });
    expect((await designer.post(`${org()}/looks/${fresh.cover!.lookId}/stop`)).status).toBe(409);
    const stop = await designer.post(`${org()}/techpacks/${fresh.id}/stop`);
    expect(stop.ok, await stop.clone().text()).toBe(true);
    expect(
      (await prisma.designLook.findUnique({ where: { id: fresh.cover!.lookId } }))!.status,
    ).toBe('cancelled');
  });

  it('from a prompt (ADR-129): pictures changed one prompt at a time, every version kept', async () => {
    const res = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      mode: 'prompt',
      notes: 'A red wrap dress',
      promptOutput: 'image',
      provider: 'fake',
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const a = await json<Analysis>(res);
    expect(a.result).toMatchObject({
      mode: 'prompt_design',
      versions: [],
      pending: { prompt: 'A red wrap dress', output: 'image', from: null },
    });
    const change = (body: object, who = designer) =>
      who.post(`${org()}/analyses/${a.id}/prompt-change`, body);
    // Not while the first picture is still being drawn.
    expect((await change({ prompt: 'Longer' })).status).toBe(409);
    const picture = await uploadImage('version-1.png', '#aa2233');
    const versions = [
      { prompt: 'A red wrap dress', output: 'image', assetId: picture, from: null },
    ];
    await prisma.designAnalysis.update({
      where: { id: a.id },
      data: {
        status: 'succeeded',
        stage: null,
        result: { mode: 'prompt_design', output: 'image', versions },
        completedAt: new Date(),
      },
    });
    // Nothing is read yet, so there is no design to make.
    expect((await designer.post(`${org()}/analyses/${a.id}/design`, { name: 'x' })).status).toBe(
      409,
    );
    expect((await change({ prompt: '  ' })).status).toBe(400);
    expect((await change({ prompt: 'Longer', from: 3 })).status).toBe(400);
    expect((await change({ prompt: 'Longer' }, viewer)).status).toBe(403);
    const next = await change({ prompt: 'Longer sleeves', output: 'sketch' });
    expect(next.status, await next.clone().text()).toBe(201);
    expect(await json<Analysis>(next)).toMatchObject({
      status: 'queued',
      result: {
        versions,
        chat: [{ prompt: 'A red wrap dress', reply: null, version: 0, from: null }],
        pending: { prompt: 'Longer sleeves', output: 'sketch', from: 0 },
      },
    });
    expect((await change({ prompt: 'Again' })).status).toBe(409);
    // A failed change keeps the versions and can be asked again.
    await prisma.designAnalysis.update({ where: { id: a.id }, data: { status: 'failed' } });
    expect((await change({ prompt: 'Again' })).status).toBe(201);
    // ADR-132: naming another wearer changes who the picture is for.
    await prisma.designAnalysis.update({ where: { id: a.id }, data: { status: 'succeeded' } });
    expect(
      await json<Analysis>(await change({ prompt: 'Put it on a man instead of a woman' })),
    ).toMatchObject({ result: { pending: { audience: 'men' } } });
  });

  it('from a photo and from a fabric (ADR-066): modes, suggestions, choosing one', async () => {
    const photo = await uploadImage('model.png', '#aa3355');
    const photoRes = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      mode: 'photo',
      inputs: [{ assetId: photo, role: 'reference' }],
      provider: 'fake',
    });
    expect(photoRes.status, await photoRes.clone().text()).toBe(201);
    expect(await json<Analysis>(photoRes)).toMatchObject({ mode: 'photo', status: 'queued' });

    const fabric = await uploadImage('daisy.png', '#223366');
    const tooMany = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      mode: 'fabric',
      inputs: Array.from({ length: 4 }, () => ({ assetId: fabric, role: 'fabric' })),
      provider: 'fake',
    });
    expect(tooMany.status).toBe(400);
    const res = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      mode: 'fabric',
      inputs: [{ assetId: fabric, role: 'fabric' }],
      provider: 'fake',
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const a = await json<Analysis>(res);
    expect(a.mode).toBe('fabric');
    const choose = (body: object, who = designer) =>
      who.post(`${org()}/analyses/${a.id}/fabric-choice`, body);
    // Nothing to choose until the suggestions are there.
    expect((await choose({ suggestion: 0 })).status).toBe(409);

    // Simulate the worker's first step: the fabric reading and suggestions (AI decided the wearer).
    const suggestions = await suggestFromFabric(
      { images: [{ mediaType: 'image/png', data: new Uint8Array([1]) }], audience: null },
      { provider: new FakeProvider(fakeResponders) },
    );
    await prisma.designAnalysis.update({
      where: { id: a.id },
      data: {
        status: 'succeeded',
        stage: null,
        result: JSON.parse(JSON.stringify(suggestions)) as object,
        completedAt: new Date(),
      },
    });
    // A design needs a chosen, drawn and read garment first.
    expect((await designer.post(`${org()}/analyses/${a.id}/design`, { name: 'x' })).status).toBe(
      409,
    );
    expect((await choose({ suggestion: 9 })).status).toBe(400);
    expect((await choose({ suggestion: 0 }, viewer)).status).toBe(403);
    expect(
      (
        await other.owner.client.post(`/v1/orgs/${orgId}/analyses/${a.id}/fabric-choice`, {
          suggestion: 0,
        })
      ).status,
    ).toBe(404);
    const chosen = await choose({ suggestion: 1, size: '8y' });
    expect(chosen.status, await chosen.clone().text()).toBe(201);
    const queued = await json<Analysis>(chosen);
    expect(queued).toMatchObject({
      status: 'queued',
      audience: 'girls',
      garmentHint: 'Shirt and shorts set',
      size: '8y',
    });
    expect(queued.result).toMatchObject({ mode: 'fabric_suggestions', chosen: 1 });
    expect(
      (
        await prisma.job.findFirst({
          where: { kind: 'design.analysis' },
          orderBy: { createdAt: 'desc' },
        })
      )?.payload,
    ).toEqual({ analysisId: a.id });
    // While it runs, it cannot be chosen again.
    expect((await choose({ suggestion: 0 })).status).toBe(409);

    // Simulate the worker's second step; the design is made of the fabric (ADR-079).
    const reading = await readSketch(
      {
        images: [{ mediaType: 'image/png', data: new Uint8Array([1]) }],
        audience: 'girls',
        size: '8y',
      },
      { provider: new FakeProvider(fakeResponders) },
    );
    await prisma.designAnalysis.update({
      where: { id: a.id },
      data: {
        status: 'succeeded',
        stage: null,
        result: JSON.parse(
          JSON.stringify({ ...reading, fabric: suggestions.fabric, chosen: 1 }),
        ) as object,
        completedAt: new Date(),
      },
    });
    const made = await designer.post(`${org()}/analyses/${a.id}/design`, { name: 'Daisy' });
    expect(made.status, await made.clone().text()).toBe(201);
    const { design } = await json<{ design: { id: string } }>(made);
    const wc = await prisma.workingCopy.findFirst({ where: { designId: design.id } });
    const surface = (wc?.state as { patternSpec?: { surface?: Record<string, { base: unknown }> } })
      .patternSpec?.surface;
    expect(surface?.['main']?.base).toMatchObject({ fabricAssetId: fabric, colorName: 'navy' });
  });

  it('rejects inputs that are not ready images and unconfigured providers', async () => {
    const bad = await designer.post(`${org()}/projects/${project.id}/analyses`, {
      inputs: [{ assetId: '00000000-0000-4000-8000-000000000000', role: 'sketch' }],
    });
    expect(bad.status).toBe(404);
    const status = await json<AiStatus>(await designer.get(`${org()}/ai/status`));
    if (!status.providers.find((p) => p.name === 'openai')?.configured) {
      const sketch = await uploadImage('s.png', '#eeeeee', 'sketch');
      const res = await designer.post(`${org()}/projects/${project.id}/analyses`, {
        inputs: [{ assetId: sketch, role: 'sketch' }],
        provider: 'openai',
      });
      expect(res.status).toBe(422);
    }
  });

  it('garment blocks (ADR-073): a three-piece suit drafted without a sketch or AI', async () => {
    const base = `${org()}/projects/${project.id}/block-designs`;
    const spec = {
      family: 'top',
      audience: 'men',
      size: 'L',
      style: { topType: 'shirt', collar: 'shirt', closure: 'front_buttons', sleeve: 'long' },
      garments: [
        { key: 'jacket', family: 'jacket', style: { jacketType: 'blazer', collar: 'notched' } },
        { key: 'trousers', family: 'trousers', style: {} },
      ],
    };
    const res = await designer.post(base, { name: 'Suit', patternSpec: spec });
    expect(res.status, await res.clone().text()).toBe(201);
    const { design } = await json<{ design: { id: string } }>(res);
    const wc = await json<{
      state: { components: { componentType: string }[]; patternPieces: unknown[] };
    }>(await designer.get(`${org()}/designs/${design.id}/working-copy`));
    expect(wc.state.components.filter((c) => c.componentType === 'set_garment')).toHaveLength(3);
    expect(wc.state.patternPieces.length).toBeGreaterThan(10);
    // Invalid options and viewers are refused.
    expect(
      (await designer.post(base, { name: 'Bad', patternSpec: { family: 'cape' } })).status,
    ).toBe(400);
    expect((await viewer.post(base, { name: 'Nope', patternSpec: spec })).status).toBe(403);
  });
});
