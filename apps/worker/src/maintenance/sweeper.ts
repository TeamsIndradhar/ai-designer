import { aiErrorPolicy, type JobChangedMessage } from '@ai-designer/contracts';
import { newId, type PrismaClient } from '@ai-designer/db';
import type { Logger } from 'pino';

import { endSubject } from '../jobs/subjects.js';

export interface SweeperOptions {
  intervalMs: number;
  requeueAfterMs: number;
  staleAfterMs: number;
}

export interface SweepResult {
  requeued: number;
  recovered: number;
  failed: number;
  /** Abandoned jobs that had called the AI: ended `outcome_unknown`, not re-run (ADR-090). */
  outcomeUnknown: number;
  expiredIdempotencyKeys: number;
  expiredInvitations: number;
}

/**
 * Periodic recovery (ADR-023): re-enqueues `queued` jobs whose queue message was lost, returns
 * abandoned `running` jobs (no heartbeat, e.g. the worker crashed) to `queued` — or `failed` when
 * out of attempts; one that had already called the AI ends `outcome_unknown` instead (ADR-090) — deletes expired idempotency keys and marks expired invitations.
 */
export class MaintenanceSweeper {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly enqueueJob: (jobId: string) => Promise<void>,
    private readonly options: SweeperOptions,
    private readonly logger: Logger,
    /** Live job events (ADR-089). */
    private readonly publish?: (msg: JobChangedMessage) => Promise<void>,
  ) {}

  private async notify(job: {
    id: string;
    organizationId: string | null;
    designId: string | null;
    subjectType: string | null;
    subjectId: string | null;
  }): Promise<void> {
    if (!this.publish || !job.organizationId) return;
    await this.publish({
      organizationId: job.organizationId,
      jobId: job.id,
      designId: job.designId,
      subjectType: job.subjectType,
      subjectId: job.subjectId,
    }).catch(() => undefined);
  }

  async sweepOnce(): Promise<SweepResult> {
    const now = Date.now();
    const staleBefore = new Date(now - this.options.staleAfterMs);
    const abandoned = await this.prisma.job.findMany({
      where: {
        status: 'running',
        OR: [{ heartbeatAt: { lt: staleBefore } }, { heartbeatAt: null }],
      },
      take: 500,
    });
    let recovered = 0;
    let failed = 0;
    let unknown = 0;
    for (const job of abandoned) {
      // A provider call was made: re-running could do (and charge) it twice. The job ends
      // `outcome_unknown` and a person decides to try again (ADR-090, JOB-010).
      const called = await this.prisma.aiCall.count({ where: { jobId: job.id } });
      if (called > 0) {
        const failure = {
          name: 'OutcomeUnknown',
          message: 'The worker stopped while the AI was working; the result is unknown',
        };
        const { count } = await this.prisma.job.updateMany({
          where: { id: job.id, status: 'running', attempts: job.attempts },
          data: { status: 'outcome_unknown', failure, completedAt: new Date() },
        });
        if (count === 0) continue;
        await this.prisma.jobAttempt.updateMany({
          where: { jobId: job.id, attemptNumber: job.attempts, status: 'running' },
          data: { status: 'outcome_unknown', error: failure, endedAt: new Date() },
        });
        await this.prisma.aiCall.updateMany({
          where: { jobId: job.id, status: 'running' },
          data: {
            status: 'unknown',
            errorKind: 'outcome_unknown',
            errorMessage: 'The worker stopped before the answer arrived',
            endedAt: new Date(),
          },
        });
        await endSubject(this.prisma, job, 'failed', {
          message: aiErrorPolicy('outcome_unknown').advice,
          kind: 'outcome_unknown',
        }).catch(() => undefined);
        await this.notify(job);
        unknown += 1;
        continue;
      }
      const final = job.attempts >= job.maxAttempts;
      const failure = {
        name: 'AbandonedJob',
        message: 'Worker stopped responding while running the job',
      };
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.job.updateMany({
          where: { id: job.id, status: 'running', attempts: job.attempts },
          data: final
            ? { status: 'failed', failure, completedAt: new Date() }
            : { status: 'queued', failure },
        });
        if (count === 0) return;
        await tx.jobAttempt.updateMany({
          where: { jobId: job.id, attemptNumber: job.attempts, status: 'running' },
          data: { status: 'abandoned', error: failure, endedAt: new Date() },
        });
        if (final) failed += 1;
        else recovered += 1;
      });
      if (!final) await this.enqueueJob(job.id);
      // Out of attempts: its feature record would otherwise wait forever (ADR-089).
      else
        await endSubject(this.prisma, job, 'failed', {
          message: aiErrorPolicy('abandoned').advice,
          kind: 'abandoned',
        }).catch(() => undefined);
      await this.notify(job);
    }

    const requeueBefore = new Date(now - this.options.requeueAfterMs);
    const queued = await this.prisma.job.findMany({
      where: { status: 'queued', updatedAt: { lte: requeueBefore } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    for (const job of queued) await this.enqueueJob(job.id);

    const { count: expiredIdempotencyKeys } = await this.prisma.idempotencyKey.deleteMany({
      where: { expiresAt: { lt: new Date(now) } },
    });

    // Organization invitations past their expiry (I06); acceptance already rejects them lazily.
    const { count: expiredInvitations } = await this.prisma.invitation.updateMany({
      where: { status: 'pending', expiresAt: { lt: new Date(now) } },
      data: { status: 'expired' },
    });

    const result = {
      requeued: queued.length,
      recovered,
      failed,
      outcomeUnknown: unknown,
      expiredIdempotencyKeys,
      expiredInvitations,
    };
    if (
      queued.length ||
      recovered ||
      failed ||
      unknown ||
      expiredIdempotencyKeys ||
      expiredInvitations
    ) {
      this.logger.info({ ...result, sweepId: newId() }, 'maintenance sweep');
    }
    return result;
  }

  start(): void {
    const tick = async (): Promise<void> => {
      try {
        await this.sweepOnce();
      } catch (err) {
        this.logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'maintenance sweep failed',
        );
      }
    };
    void tick();
    this.timer = setInterval(() => void tick(), this.options.intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
