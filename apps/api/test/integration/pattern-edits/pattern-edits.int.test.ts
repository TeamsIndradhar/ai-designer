import { FakeProvider } from '@ai-designer/ai';
import type { Design, PatternEdit, Project, WorkingCopy } from '@ai-designer/contracts';
import { fakeResponders, proposePatternEdit } from '@ai-designer/design-ai';
import type { GarmentDesignState, Markup } from '@ai-designer/garment-model';
import { pieceOutline } from '@ai-designer/pattern-model';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../../src/platform/prisma/prisma.service.js';
import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';

/** Sketch markups → AI pattern changes (ADR-082): marks in the design, request, proposal, decision. */
describe('pattern edits (integration)', () => {
  let app: INestApplication;
  let t: TenantFixture;
  let other: TenantFixture;

  beforeAll(async () => {
    let baseUrl: string;
    ({ app, baseUrl } = await startTestApp());
    await clearRateLimits(app.get<Redis>(REDIS));
    t = await createTenant(fixtureDeps(baseUrl), 'Sketch Studio', ['designer', 'viewer']);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Sketch', []);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  it('keeps marks in the design, proposes changed pieces and records the decision', async () => {
    const org = `/v1/orgs/${t.orgId}`;
    const designer = t.members.designer!.client;
    const viewer = t.members.viewer!.client;
    const prisma = app.get(PrismaService);
    const project = await json<Project>(await designer.post(`${org}/projects`, { name: 'Sketch' }));
    const made = await designer.post(`${org}/projects/${project.id}/block-designs`, {
      name: 'Skirt',
      patternSpec: { family: 'skirt', audience: 'women', size: 'M' },
    });
    expect(made.status, await made.clone().text()).toBe(201);
    const { design } = await json<{ design: Design }>(made);
    const wc = await json<WorkingCopy>(
      await designer.get(`${org}/designs/${design.id}/working-copy`),
    );
    const state = wc.state as unknown as GarmentDesignState;
    const piece = state.patternPieces![0]!;
    const c = pieceOutline(piece)[0]!;
    const mark: Markup = {
      id: 'mk_bite00000001',
      kind: 'area',
      pieceId: piece.pieceId,
      points: [
        { x: c.x - 25, y: c.y - 25 },
        { x: c.x + 30, y: c.y - 25 },
        { x: c.x + 30, y: c.y + 30 },
        { x: c.x - 25, y: c.y + 30 },
      ],
      closed: true,
      widthMm: 2,
      color: '#e11d48',
      fill: null,
      intent: 'remove',
      text: 'round off this corner',
    };
    // Marks are a design operation (saved, undoable); the pieces do not change.
    const op = await designer.post(`${org}/designs/${design.id}/operations`, {
      expectedVersion: wc.version,
      operation: { type: 'set_markups', markups: [mark] },
    });
    expect(op.status, await op.clone().text()).toBe(201);

    const base = `${org}/designs/${design.id}/pattern-edits`;
    const body = { markupIds: [mark.id], note: 'keep the waist', provider: 'fake' };
    expect((await viewer.post(base, body)).status).toBe(403);
    expect((await designer.post(base, { ...body, markupIds: ['mk_unknown000001'] })).status).toBe(
      400,
    );
    const res = await designer.post(base, body);
    expect(res.status, await res.clone().text()).toBe(201);
    const edit = await json<PatternEdit>(res);
    expect(edit).toMatchObject({
      status: 'queued',
      markupIds: [mark.id],
      note: 'keep the waist',
      proposal: null,
      decision: null,
    });
    expect(
      (
        await prisma.job.findFirst({
          where: { kind: 'pattern.edit' },
          orderBy: { createdAt: 'desc' },
        })
      )?.payload,
    ).toEqual({ editId: edit.id });
    expect(
      (await other.owner.client.get(`/v1/orgs/${t.orgId}/pattern-edits/${edit.id}`)).status,
    ).toBe(404);
    // Not ready: nothing to decide yet.
    expect(
      (await designer.post(`${org}/pattern-edits/${edit.id}/decision`, { decision: 'applied' }))
        .status,
    ).toBe(409);

    // Simulate the worker.
    const proposal = await proposePatternEdit(
      { description: null, pieces: state.patternPieces!, markups: [mark], note: 'keep the waist' },
      [],
      { provider: new FakeProvider(fakeResponders) },
    );
    await prisma.patternEdit.update({
      where: { id: edit.id },
      data: {
        status: 'succeeded',
        stage: null,
        proposal: JSON.parse(JSON.stringify(proposal)) as object,
      },
    });
    const ready = await json<PatternEdit>(await viewer.get(`${org}/pattern-edits/${edit.id}`));
    expect(ready.proposal?.pieces[0]?.pieceId).toBe(piece.pieceId);
    expect(ready.proposal!.pieces[0]!.areaChangeMm2).toBeLessThan(0);
    expect((await json<{ items: PatternEdit[] }>(await viewer.get(base))).items).toHaveLength(1);

    expect(
      (await viewer.post(`${org}/pattern-edits/${edit.id}/decision`, { decision: 'applied' }))
        .status,
    ).toBe(403);
    const decided = await designer.post(`${org}/pattern-edits/${edit.id}/decision`, {
      decision: 'applied',
    });
    expect(decided.status, await decided.clone().text()).toBe(200);
    expect((await json<PatternEdit>(decided)).decision).toBe('applied');
    expect(
      (await designer.post(`${org}/pattern-edits/${edit.id}/decision`, { decision: 'discarded' }))
        .status,
    ).toBe(409);
  });
});
