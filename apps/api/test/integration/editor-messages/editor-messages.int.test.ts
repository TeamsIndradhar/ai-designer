import { randomUUID } from 'node:crypto';

import type { Design, EditorMessage, Project } from '@ai-designer/contracts';
import { createTenant, type TenantFixture } from '@ai-designer/test-utils';
import { type INestApplication } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REDIS } from '../../../src/platform/redis/redis.module.js';
import { clearRateLimits, fixtureDeps, json } from '../../security/fixtures.js';
import { startTestApp } from '../app-factory.js';

/** Editor messages (owner request R3): kept with the design, answered, withdrawn by undo. */
describe('editor messages (integration)', () => {
  let app: INestApplication;
  let t: TenantFixture;
  let other: TenantFixture;

  beforeAll(async () => {
    let baseUrl: string;
    ({ app, baseUrl } = await startTestApp());
    await clearRateLimits(app.get<Redis>(REDIS));
    t = await createTenant(fixtureDeps(baseUrl), 'Message Studio', ['designer', 'viewer']);
    other = await createTenant(fixtureDeps(baseUrl), 'Other Messages', []);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  it('records, answers, replaces and follows undo / redo', async () => {
    const org = `/v1/orgs/${t.orgId}`;
    const designer = t.members.designer!.client;
    const viewer = t.members.viewer!.client;
    const project = await json<Project>(await designer.post(`${org}/projects`, { name: 'Msg' }));
    const made = await designer.post(`${org}/projects/${project.id}/block-designs`, {
      name: 'Skirt',
      patternSpec: { family: 'skirt', audience: 'women', size: 'M' },
    });
    const { design } = await json<{ design: Design }>(made);
    const base = `${org}/designs/${design.id}/messages`;

    const question = {
      id: randomUUID(),
      kind: 'question',
      topic: 'follow_up',
      text: 'The side seams no longer fit',
      pieceIds: ['pc_back'],
      cause: 'op-1',
      payload: { fixes: [{ piece: 'pc_back' }] },
    };
    expect((await viewer.post(base, question)).status).toBe(403);
    const res = await designer.post(base, question);
    expect(res.status, await res.clone().text()).toBe(201);
    const q = await json<EditorMessage>(res);
    expect(q).toMatchObject({ state: 'open', cause: 'op-1', pieceIds: ['pc_back'] });
    // The same id twice is one message (retries).
    expect((await json<EditorMessage>(await designer.post(base, question))).id).toBe(q.id);
    expect((await json<{ items: EditorMessage[] }>(await viewer.get(base))).items).toHaveLength(1);
    expect(
      (await other.owner.client.get(`/v1/orgs/${t.orgId}/designs/${design.id}/messages`)).status,
    ).toBe(404);

    // Answered by a change (op-2); undoing that change opens the question again, redo answers it.
    const answered = await designer.patch(`${base}/${q.id}`, {
      state: 'answered',
      answer: 'Changed the back',
      answerCause: 'op-2',
    });
    expect(answered.status, await answered.clone().text()).toBe(200);
    expect(await json<EditorMessage>(answered)).toMatchObject({
      state: 'answered',
      answer: 'Changed the back',
    });
    const undoAnswer = await json<{ items: EditorMessage[] }>(
      await designer.post(`${base}/history`, { direction: 'undo', causes: ['op-2'] }),
    );
    expect(undoAnswer.items[0]!.state).toBe('open');
    await designer.post(`${base}/history`, { direction: 'redo', causes: ['op-2'] });
    expect((await json<{ items: EditorMessage[] }>(await viewer.get(base))).items[0]!.state).toBe(
      'answered',
    );

    // Undoing the change that raised a message withdraws it; redo brings it back.
    const second = await json<EditorMessage>(
      await designer.post(base, { ...question, id: randomUUID(), cause: 'op-3' }),
    );
    await designer.post(`${base}/history`, { direction: 'undo', causes: ['op-3'] });
    let list = (await json<{ items: EditorMessage[] }>(await viewer.get(base))).items;
    expect(list.find((m) => m.id === second.id)!.state).toBe('withdrawn');
    await designer.post(`${base}/history`, { direction: 'redo', causes: ['op-3'] });
    list = (await json<{ items: EditorMessage[] }>(await viewer.get(base))).items;
    expect(list.find((m) => m.id === second.id)!.state).toBe('open');

    // A newer question about the same piece replaces the open one.
    const third = await json<EditorMessage>(
      await designer.post(base, {
        ...question,
        id: randomUUID(),
        cause: 'op-4',
        replaces: { topic: 'follow_up', pieceIds: ['pc_back'] },
      }),
    );
    list = (await json<{ items: EditorMessage[] }>(await viewer.get(base))).items;
    expect(list.find((m) => m.id === second.id)).toMatchObject({
      state: 'withdrawn',
      answer: 'Replaced by a newer message',
    });
    expect(list.find((m) => m.id === third.id)!.state).toBe('open');
    // Dismissed.
    expect(
      (
        await json<EditorMessage>(
          await designer.patch(`${base}/${third.id}`, { state: 'dismissed' }),
        )
      ).state,
    ).toBe('dismissed');
  });
});
