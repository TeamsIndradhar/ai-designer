import { FakeProvider } from '@ai-designer/ai';
import type {
  AiActivity,
  ConversationSummary,
  Design,
  JobSummary,
  PatternEdit,
  Project,
  WorkingCopy,
} from '@ai-designer/contracts';
import { newId } from '@ai-designer/db';
import { fakeResponders, proposePatternEdit } from '@ai-designer/design-ai';
import type { GarmentDesignState, Markup } from '@ai-designer/garment-model';
import { pieceOutline } from '@ai-designer/pattern-model';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { JobEventsBus } from '../../../src/platform/jobs/job-events.js';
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

    // ADR-088 — Stop: a waiting run ends at once (job and row cancelled).
    const waiting = await json<PatternEdit>(await designer.post(base, body));
    expect((await viewer.post(`${org}/pattern-edits/${waiting.id}/stop`, {})).status).toBe(403);
    const stopped = await designer.post(`${org}/pattern-edits/${waiting.id}/stop`, {});
    expect(stopped.status, await stopped.clone().text()).toBe(200);
    expect(await json<PatternEdit>(stopped)).toMatchObject({
      status: 'cancelled',
      error: { kind: 'cancelled' },
    });
    const waitingRow = await prisma.patternEdit.findUniqueOrThrow({ where: { id: waiting.id } });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: waitingRow.jobId! } })).status).toBe(
      'cancelled',
    );
    expect((await designer.post(`${org}/pattern-edits/${waiting.id}/stop`, {})).status).toBe(409);
    // A stopped run can be dismissed (never applied).
    expect(
      (await designer.post(`${org}/pattern-edits/${waiting.id}/decision`, { decision: 'applied' }))
        .status,
    ).toBe(409);
    expect(
      (
        await designer.post(`${org}/pattern-edits/${waiting.id}/decision`, {
          decision: 'discarded',
        })
      ).status,
    ).toBe(200);

    // A running run is asked to stop; its progress and every AI call are visible meanwhile.
    const running = await json<PatternEdit>(await designer.post(base, body));
    const runningRow = await prisma.patternEdit.findUniqueOrThrow({ where: { id: running.id } });
    await prisma.job.update({
      where: { id: runningRow.jobId! },
      data: {
        status: 'running',
        startedAt: new Date(),
        progress: { step: 3, steps: 4, label: 'Asking the AI to change the pattern' },
      },
    });
    await prisma.patternEdit.update({ where: { id: running.id }, data: { status: 'running' } });
    await prisma.aiCall.create({
      data: {
        id: newId(),
        organizationId: t.orgId,
        jobId: runningRow.jobId,
        subjectType: 'pattern_edit',
        subjectId: running.id,
        task: 'pattern_edit',
        kind: 'structured',
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        attempt: 1,
        status: 'running',
        system: 'You are a pattern maker.',
        prompt: 'Change the marked pieces. keep the waist',
        images: [{ label: 'Front with marks', mediaType: 'image/png', bytes: 1200, key: null }],
        timeoutMs: 180_000,
      },
    });
    const act = await viewer.get(`${org}/pattern-edits/${running.id}/activity`);
    expect(act.status, await act.clone().text()).toBe(200);
    const activity = await json<AiActivity>(act);
    expect(activity).toMatchObject({
      status: 'running',
      progress: { step: 3, steps: 4 },
      cancelRequested: false,
      calls: [
        {
          model: 'gemini-3.8-flash',
          status: 'running',
          prompt: expect.stringContaining('keep the waist') as unknown,
          images: [{ label: 'Front with marks', url: null }],
          timeoutMs: 180_000,
        },
      ],
    });
    expect(
      (await other.owner.client.get(`/v1/orgs/${t.orgId}/pattern-edits/${running.id}/activity`))
        .status,
    ).toBe(404);
    const stopping = await designer.post(`${org}/pattern-edits/${running.id}/stop`, {});
    expect(stopping.status).toBe(200);
    expect(await json<PatternEdit>(stopping)).toMatchObject({
      status: 'running',
      stage: 'Stopping…',
    });
    expect(
      (await json<AiActivity>(await viewer.get(`${org}/pattern-edits/${running.id}/activity`)))
        .cancelRequested,
    ).toBe(true);
    expect(
      (await prisma.job.findUniqueOrThrow({ where: { id: runningRow.jobId! } })).cancelRequestedAt,
    ).not.toBeNull();

    // ADR-089 — jobs overview: the job knows what it works for; access follows that record.
    const jobPath = `${org}/jobs/${runningRow.jobId}`;
    expect(await json<JobSummary>(await viewer.get(jobPath))).toMatchObject({
      kind: 'pattern.edit',
      status: 'running',
      subjectType: 'pattern_edit',
      subjectId: running.id,
      designId: design.id,
      progress: { step: 3, steps: 4 },
      cancelRequested: true,
      aiCalls: 1,
    });
    expect(
      (await other.owner.client.get(`/v1/orgs/${t.orgId}/jobs/${runningRow.jobId}`)).status,
    ).toBe(404);
    expect(
      (await json<AiActivity>(await viewer.get(`${jobPath}/activity`))).calls.map((c) => c.model),
    ).toEqual(['gemini-3.8-flash']);
    const designJobs = await json<{ items: JobSummary[] }>(
      await viewer.get(`${org}/designs/${design.id}/jobs`),
    );
    expect(designJobs.items.map((j) => j.subjectId)).toEqual([running.id, waiting.id, edit.id]);
    // The organization overview is for admins (who ran what); no 2-step verification needed.
    expect((await designer.get(`${org}/jobs`)).status).toBe(403);
    expect((await t.owner.client.get(`${org}/jobs?active=true`)).status).toBe(200);

    // Generic Stop goes through the feature (its record is marked too).
    const third = await json<PatternEdit>(await designer.post(base, body));
    const thirdJob = (await prisma.patternEdit.findUniqueOrThrow({ where: { id: third.id } }))
      .jobId!;
    expect((await viewer.post(`${org}/jobs/${thirdJob}/cancel`, {})).status).toBe(403);
    const cancelled = await designer.post(`${org}/jobs/${thirdJob}/cancel`, {});
    expect(cancelled.status, await cancelled.clone().text()).toBe(200);
    expect((await json<JobSummary>(cancelled)).status).toBe('cancelled');
    expect(
      (await json<PatternEdit>(await viewer.get(`${org}/pattern-edits/${third.id}`))).status,
    ).toBe('cancelled');

    // Live events (SSE): a snapshot on connect, then one per change the worker publishes.
    const stream = await viewer.get(`${org}/designs/${design.id}/job-events`);
    expect(stream.status).toBe(200);
    expect(stream.headers.get('content-type')).toMatch(/text\/event-stream/);
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const until = async (re: RegExp) => {
      const deadline = Date.now() + 5_000;
      while (!re.test(text) && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
      }
      return re.test(text);
    };
    expect(await until(new RegExp(`"id":"${runningRow.jobId}"`))).toBe(true);
    await prisma.job.update({
      where: { id: runningRow.jobId! },
      data: { progress: { step: 4, steps: 4, label: 'Saving the proposal' } },
    });
    await app.get(JobEventsBus).publish({
      organizationId: t.orgId,
      jobId: runningRow.jobId!,
      designId: design.id,
      subjectType: 'pattern_edit',
      subjectId: running.id,
    });
    expect(await until(/Saving the proposal/)).toBe(true);
    await reader.cancel();
  });

  it('keeps conversations with the AI apart, in order, for the design’s people only (ADR-131)', async () => {
    const org = `/v1/orgs/${t.orgId}`;
    const designer = t.members.designer!.client;
    const viewer = t.members.viewer!.client;
    const prisma = app.get(PrismaService);
    const project = await json<Project>(await designer.post(`${org}/projects`, { name: 'Talk' }));
    const { design } = await json<{ design: Design }>(
      await designer.post(`${org}/projects/${project.id}/block-designs`, {
        name: 'Skirt',
        patternSpec: { family: 'skirt', audience: 'women', size: 'M' },
      }),
    );
    const base = `${org}/designs/${design.id}/pattern-edits`;
    const say = (conversationId: string, note: string) =>
      designer.post(base, { conversationId, note, provider: 'fake' });
    const [one, two] = [newId(), newId()];

    expect((await say(one, '')).status).toBe(400);
    expect((await viewer.post(base, { conversationId: one, note: 'Hi' })).status).toBe(403);
    const first = await json<PatternEdit>(await say(one, 'How long is it?'));
    expect(first).toMatchObject({ conversationId: one, answer: null, proposal: null });
    // One answer at a time in a conversation; another conversation is free.
    expect((await say(one, 'And the hem?')).status).toBe(409);
    expect((await say(two, 'Something else')).status).toBe(201);

    const assetId = newId();
    await prisma.patternEdit.update({
      where: { id: first.id },
      data: {
        status: 'succeeded',
        answer: {
          text: '60 cm.',
          pieceIds: [],
          pictures: [{ assetId, title: 'It' }],
          pictureError: null,
        },
      },
    });
    const answered = await json<PatternEdit>(await viewer.get(`${org}/pattern-edits/${first.id}`));
    expect(answered.answer).toMatchObject({ text: '60 cm.', pictures: [{ assetId }] });
    // Words only: there is nothing to apply.
    expect(
      (await designer.post(`${org}/pattern-edits/${first.id}/decision`, { decision: 'applied' }))
        .status,
    ).toBe(409);
    expect((await say(one, 'And the hem?')).status).toBe(201);

    const messages = await json<{ items: PatternEdit[] }>(
      await viewer.get(`${base}?conversationId=${one}`),
    );
    expect(messages.items.map((m) => m.note)).toEqual(['And the hem?', 'How long is it?']);
    // The marks' list does not mix with conversations.
    expect((await json<{ items: PatternEdit[] }>(await viewer.get(base))).items).toEqual([]);
    const list = await json<{ items: ConversationSummary[] }>(
      await viewer.get(`${base}/conversations`),
    );
    expect(list.items).toMatchObject([
      { id: one, title: 'How long is it?', messages: 2, pictures: [{ assetId }] },
      { id: two, title: 'Something else', messages: 1, pictures: [] },
    ]);
    expect(
      (
        await other.owner.client.get(
          `/v1/orgs/${t.orgId}/designs/${design.id}/pattern-edits/conversations`,
        )
      ).status,
    ).toBe(404);
  });
});
