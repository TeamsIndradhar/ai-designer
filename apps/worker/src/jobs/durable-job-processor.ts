import { AiProviderError } from '@ai-designer/ai';
import { aiErrorPolicy, type JobChangedMessage, JobFinishedEvent } from '@ai-designer/contracts';
import {
  appendOutboxEvent,
  type Job,
  newId,
  type PrismaClient,
  redactSecrets,
  SYSTEM_ACTOR,
} from '@ai-designer/db';
import type { Logger } from 'pino';

import { endSubject } from './subjects.js';

export interface JobHandlerContext {
  job: Job;
  payload: Record<string, unknown>;
  logger: Logger;
  /**
   * Marks the job alive. The processor also does this every few seconds while the handler runs
   * (ADR-088), so a long AI call never looks abandoned.
   */
  heartbeat(): Promise<void>;
  /** Aborted when the designer presses Stop (ADR-088): pass it to AI calls and stop early. */
  signal: AbortSignal;
  /** How far the job is (shown as "step 2 of 4"). */
  progress(step: number, steps: number, label: string): Promise<void>;
  /** Tells live viewers the job changed (after a write the handler made, ADR-089). */
  notify(): Promise<void>;
}

export type JobHandler = (ctx: JobHandlerContext) => Promise<Record<string, unknown> | void>;

export type JobRunOutcome = 'succeeded' | 'failed' | 'retry' | 'skipped' | 'cancelled';

export interface DurableJobDeps {
  prisma: PrismaClient;
  handlers: ReadonlyMap<string, JobHandler>;
  workerId: string;
  logger: Logger;
  /** How often the running job is marked alive (default 15 s) and Stop is checked (2 s). */
  heartbeatMs?: number;
  cancelPollMs?: number;
  /** Publishes "job changed" for live viewers (Redis pub/sub, ADR-089). */
  publish?: (msg: JobChangedMessage) => Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why a job did not start: its requester left the organization (FR-SEC-110). */
const REVOKED = {
  message: 'The person who asked for this is no longer a member',
  kind: 'authorization_revoked',
};

/** Thrown to make BullMQ retry the message after backoff (the DB job is back to `queued`). */
export class RetryableJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableJobError';
  }
}

function failureOf(err: unknown): Record<string, unknown> {
  if (err instanceof Error) return { name: err.name, message: err.message.slice(0, 2000) };
  return { message: String(err).slice(0, 2000) };
}

/**
 * Runs one durable job (ADR-023). The Postgres row is the source of truth: the job is claimed
 * atomically (`queued` → `running`), so duplicate queue messages never run it twice; the result or
 * failure is written with a `job.finished` outbox event. Failed attempts go back to `queued` until
 * `maxAttempts`, then the job is `failed` for good. While the handler runs the job is marked alive
 * every few seconds and Stop (`cancel_requested_at`) aborts `ctx.signal`; a stopped job ends
 * `cancelled` (ADR-088).
 */
export async function runDurableJob(jobId: string, deps: DurableJobDeps): Promise<JobRunOutcome> {
  const { prisma, logger } = deps;
  const claimed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; attempts: number }[]>`
      UPDATE jobs
      SET status = 'running', attempts = attempts + 1, started_at = COALESCE(started_at, now()),
          heartbeat_at = now(), updated_at = now()
      WHERE id = ${jobId}::uuid AND status = 'queued'
      RETURNING id, attempts`;
    const row = rows[0];
    if (!row) return undefined;
    await tx.jobAttempt.create({
      data: {
        id: newId(),
        jobId,
        attemptNumber: row.attempts,
        status: 'running',
        workerId: deps.workerId,
      },
    });
    return tx.job.findUniqueOrThrow({ where: { id: jobId } });
  });
  if (!claimed) {
    logger.debug({ jobId }, 'job not claimable (already running or finished), skipped');
    return 'skipped';
  }

  const log = logger.child({
    jobId,
    jobDisplayId: claimed.displayId,
    kind: claimed.kind,
    attempt: claimed.attempts,
  });
  const handler = deps.handlers.get(claimed.kind);
  const notify = async (): Promise<void> => {
    if (!deps.publish || !claimed.organizationId) return;
    await deps
      .publish({
        organizationId: claimed.organizationId,
        jobId,
        designId: claimed.designId,
        subjectType: claimed.subjectType,
        subjectId: claimed.subjectId,
      })
      .catch(() => undefined);
  };
  const beatOnly = async (): Promise<void> => {
    await prisma.job.updateMany({
      where: { id: jobId, status: 'running' },
      data: { heartbeatAt: new Date() },
    });
  };
  /** Handlers call this after changing their record (stage): alive + live viewers told. */
  const heartbeat = async (): Promise<void> => {
    await beatOnly();
    await notify();
  };
  const abort = new AbortController();
  const progress = async (step: number, steps: number, label: string): Promise<void> => {
    await prisma.job.updateMany({
      where: { id: jobId, status: 'running' },
      data: { heartbeatAt: new Date(), progress: { step, steps, label } },
    });
    await notify();
  };
  // Alive while the handler runs, however long one call takes; Stop is noticed within seconds.
  const quiet = (p: Promise<unknown>) =>
    p.catch((err: unknown) => log.warn({ err: failureOf(err) }, 'job heartbeat failed'));
  const beat = setInterval(() => void quiet(beatOnly()), deps.heartbeatMs ?? 15_000);
  const poll = setInterval(
    () =>
      void quiet(
        prisma.job
          .findUnique({ where: { id: jobId }, select: { cancelRequestedAt: true } })
          .then((j) => {
            if (j?.cancelRequestedAt && !abort.signal.aborted) {
              log.info('stop requested, aborting the job');
              abort.abort();
            }
          }),
      ),
    deps.cancelPollMs ?? 2_000,
  );
  const stopTimers = () => {
    clearInterval(beat);
    clearInterval(poll);
  };
  /** Stopped by the designer: final, never retried. */
  const finishCancelled = async (): Promise<JobRunOutcome> => {
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: jobId },
        data: { status: 'cancelled', completedAt: new Date() },
      });
      await tx.jobAttempt.updateMany({
        where: { jobId, attemptNumber: claimed.attempts },
        data: { status: 'cancelled', endedAt: new Date() },
      });
      await appendOutboxEvent(
        tx,
        JobFinishedEvent,
        { jobId, kind: claimed.kind, status: 'cancelled' },
        {
          actor: SYSTEM_ACTOR,
          organizationId: claimed.organizationId,
          correlationId: claimed.correlationId,
        },
      );
    });
    log.info('job cancelled');
    await notify();
    return 'cancelled';
  };

  await notify();
  // Re-authorization at the start (FR-SEC-110): the requester must still be a member.
  if (claimed.organizationId && claimed.subjectType && UUID.test(claimed.createdBy ?? '')) {
    const member = await prisma.membership.findFirst({
      where: {
        organizationId: claimed.organizationId,
        userId: claimed.createdBy!,
        status: 'active',
      },
      select: { id: true },
    });
    if (!member) {
      stopTimers();
      log.warn('requester is no longer a member — job cancelled');
      await endSubject(prisma, claimed, 'cancelled', REVOKED);
      await prisma.job.update({
        where: { id: jobId },
        data: { failure: { name: 'AUTHORIZATION_REVOKED', message: REVOKED.message } },
      });
      return finishCancelled();
    }
  }

  try {
    if (!handler)
      throw Object.assign(new Error(`No handler registered for job kind "${claimed.kind}"`), {
        permanent: true,
      });
    const result = await handler({
      job: claimed,
      payload: (claimed.payload ?? {}) as Record<string, unknown>,
      logger: log,
      heartbeat,
      signal: abort.signal,
      progress,
      notify,
    });
    stopTimers();
    if (abort.signal.aborted) return await finishCancelled();
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: jobId },
        data: {
          status: 'succeeded',
          result: redactSecrets(result ?? {}) as object,
          failure: undefined,
          completedAt: new Date(),
        },
      });
      await tx.jobAttempt.updateMany({
        where: { jobId, attemptNumber: claimed.attempts },
        data: { status: 'succeeded', endedAt: new Date() },
      });
      await appendOutboxEvent(
        tx,
        JobFinishedEvent,
        { jobId, kind: claimed.kind, status: 'succeeded' },
        {
          actor: SYSTEM_ACTOR,
          organizationId: claimed.organizationId,
          correlationId: claimed.correlationId,
        },
      );
    });
    log.info('job succeeded');
    await notify();
    return 'succeeded';
  } catch (err) {
    stopTimers();
    if (abort.signal.aborted) return await finishCancelled();
    const failure = failureOf(err);
    // Retry by category (ADR-090): an AI error no retry can fix (key, quota, refusal) is final.
    const permanent =
      (typeof err === 'object' &&
        err !== null &&
        (err as { permanent?: unknown }).permanent === true) ||
      (err instanceof AiProviderError && !aiErrorPolicy(err.kind).retry);
    const final = permanent || claimed.attempts >= claimed.maxAttempts;
    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: jobId },
        data: final
          ? { status: 'failed', failure: failure as object, completedAt: new Date() }
          : { status: 'queued', failure: failure as object },
      });
      await tx.jobAttempt.updateMany({
        where: { jobId, attemptNumber: claimed.attempts },
        data: { status: 'failed', error: failure as object, endedAt: new Date() },
      });
      if (final) {
        await appendOutboxEvent(
          tx,
          JobFinishedEvent,
          { jobId, kind: claimed.kind, status: 'failed' },
          {
            actor: SYSTEM_ACTOR,
            organizationId: claimed.organizationId,
            correlationId: claimed.correlationId,
          },
        );
      }
    });
    await notify();
    if (final) {
      log.error({ err: failure }, 'job failed permanently');
      return 'failed';
    }
    log.warn({ err: failure }, 'job attempt failed, will retry');
    return 'retry';
  }
}
