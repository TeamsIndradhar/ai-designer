import { randomUUID } from 'node:crypto';

import {
  createDurableJob,
  createPrismaClient,
  type PrismaClient,
  SYSTEM_ACTOR,
} from '@ai-designer/db';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type JobHandler, runDurableJob } from '../src/jobs/durable-job-processor.js';

/**
 * Long jobs and Stop (ADR-088): the processor keeps a running job alive while one long call is in
 * flight (so the sweeper never re-queues it), reports progress, and ends the job `cancelled` when
 * Stop is pressed.
 */
describe('durable jobs: heartbeat, progress, Stop (integration)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createPrismaClient(process.env.DATABASE_URL ?? '');
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const newJob = (kind: string) =>
    createDurableJob(prisma, { kind, payload: {} }, { actor: SYSTEM_ACTOR });

  it('beats while the handler waits and stops when Stop is requested', async () => {
    const job = await newJob('test.long');
    let sawProgress = false;
    const handler: JobHandler = async (ctx) => {
      await ctx.progress(1, 3, 'Waiting for the AI');
      sawProgress = true;
      // One very long "AI call" that only ends when the job is stopped.
      await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
      return { done: true };
    };
    const started = Date.now();
    const pending = runDurableJob(job.id, {
      prisma,
      handlers: new Map([['test.long', handler]]),
      workerId: 'it',
      logger: pino({ level: 'silent' }),
      heartbeatMs: 50,
      cancelPollMs: 50,
    });
    await new Promise((r) => setTimeout(r, 400));
    const running = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(running.status).toBe('running');
    expect(running.progress).toEqual({ step: 1, steps: 3, label: 'Waiting for the AI' });
    // Alive although the handler has not returned (the sweeper's stale check passes).
    expect(running.heartbeatAt!.getTime()).toBeGreaterThan(started + 200);

    await prisma.job.update({ where: { id: job.id }, data: { cancelRequestedAt: new Date() } });
    await expect(pending).resolves.toBe('cancelled');
    expect(sawProgress).toBe(true);
    const done = await prisma.job.findUniqueOrThrow({
      where: { id: job.id },
      include: { attemptsLog: true },
    });
    expect(done.status).toBe('cancelled');
    expect(done.attemptsLog[0]?.status).toBe('cancelled');
  });

  it('does not start a job whose requester left the organization (re-authorization)', async () => {
    const orgId = randomUUID();
    const job = await createDurableJob(
      prisma,
      { kind: 'test.ai', payload: {}, subject: { type: 'pattern_edit', id: randomUUID() } },
      { actor: { type: 'human', id: randomUUID() }, organizationId: orgId },
    );
    let ran = false;
    const published: string[] = [];
    const outcome = await runDurableJob(job.id, {
      prisma,
      handlers: new Map<string, JobHandler>([
        [
          'test.ai',
          async () => {
            ran = true;
          },
        ],
      ]),
      workerId: 'it',
      logger: pino({ level: 'silent' }),
      publish: async (m) => {
        published.push(m.jobId);
      },
    });
    expect(outcome).toBe('cancelled');
    expect(ran).toBe(false);
    const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(row).toMatchObject({ status: 'cancelled', subjectType: 'pattern_edit' });
    expect(row.failure).toMatchObject({ name: 'AUTHORIZATION_REVOKED' });
    // Live viewers heard about it (running, then cancelled).
    expect(published.filter((id) => id === job.id).length).toBeGreaterThanOrEqual(2);
  });
});
