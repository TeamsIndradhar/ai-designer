import type { AiActivity, JobChangedMessage, JobSummary } from '@ai-designer/contracts';
import type { Prisma } from '@ai-designer/db';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Response } from 'express';
import { filter, type Subscription } from 'rxjs';

import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { ResourceResolverRegistry } from '../../platform/authz/resource-resolvers.js';
import { AppError } from '../../platform/errors/app-error.js';
import { JobEventsBus } from '../../platform/jobs/job-events.js';
import { JobSubjectRegistry } from '../../platform/jobs/job-subjects.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AiActivityService } from '../ai/ai-activity.service.js';
import { DesignsService } from '../designs/designs.service.js';

type JobRow = Prisma.JobGetPayload<object>;

/** Seconds between keep-alive comments on an open stream. */
const KEEP_ALIVE_MS = 15_000;

/**
 * Jobs overview and live job events (ADR-089, I21). Reads the platform `jobs` table; a job's
 * access follows the record it works for (registered by the feature in `JobSubjectRegistry`), and
 * Stop is delegated to that feature so its own record is updated. Streams are Server-Sent Events:
 * a snapshot on connect, then one per change published by the worker, plus keep-alive comments.
 */
@Injectable()
export class JobsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolvers: ResourceResolverRegistry,
    private readonly subjects: JobSubjectRegistry,
    private readonly events: JobEventsBus,
    private readonly activityOf: AiActivityService,
    private readonly designs: DesignsService,
  ) {}

  onModuleInit(): void {
    this.resolvers.register('job', {
      label: 'Job',
      organizationOf: async (id) =>
        (await this.prisma.job.findFirst({ where: { id }, select: { organizationId: true } }))
          ?.organizationId ?? null,
      governedBy: async (id) => {
        const job = await this.prisma.job.findFirst({
          where: { id },
          select: { subjectType: true, subjectId: true, designId: true },
        });
        if (!job) return null;
        const handler = this.subjects.get(job.subjectType);
        if (handler && job.subjectId) return { type: handler.resourceType, id: job.subjectId };
        return job.designId ? { type: 'design', id: job.designId } : null;
      },
    });
  }

  /** Every job of the organization, newest first (AI activity overview). */
  async list(ctx: AuthzContext, opts: { active?: boolean; limit: number }) {
    return this.summaries(
      await this.prisma.job.findMany({
        where: {
          organizationId: ctx.organizationId,
          subjectType: { not: null },
          ...(opts.active ? { status: { in: ['queued', 'running'] } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: opts.limit,
      }),
    );
  }

  async listForDesign(
    ctx: AuthzContext,
    designId: string,
    opts: { active?: boolean; limit: number },
  ) {
    await this.designs.get(ctx, designId);
    return this.summaries(
      await this.prisma.job.findMany({
        where: {
          organizationId: ctx.organizationId,
          designId,
          ...(opts.active ? { status: { in: ['queued', 'running'] } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: opts.limit,
      }),
    );
  }

  async get(ctx: AuthzContext, jobId: string): Promise<JobSummary> {
    const [summary] = (await this.summaries([await this.find(ctx, jobId)])).items;
    return summary!;
  }

  async activity(ctx: AuthzContext, jobId: string): Promise<AiActivity> {
    const a = await this.activityOf.activityOfJob(ctx.organizationId, jobId);
    if (!a) throw AppError.notFound('Job');
    return a;
  }

  /** Stop, done by the feature the job works for (it marks its own record). */
  async cancel(ctx: AuthzContext, jobId: string): Promise<JobSummary> {
    const job = await this.find(ctx, jobId);
    const handler = this.subjects.get(job.subjectType);
    if (!handler || !job.subjectId)
      throw new AppError('INVALID_STATE_TRANSITION', 'This job cannot be stopped');
    if (job.status !== 'queued' && job.status !== 'running')
      throw new AppError('INVALID_STATE_TRANSITION', 'The job has already ended');
    await handler.stop(ctx, job.subjectId);
    return this.get(ctx, jobId);
  }

  /** SSE: one job. */
  async streamJob(ctx: AuthzContext, jobId: string, res: Response): Promise<void> {
    await this.find(ctx, jobId);
    this.stream(
      res,
      (m) => m.jobId === jobId,
      async () => [await this.get(ctx, jobId)],
    );
  }

  /** SSE: every job of a design. */
  async streamDesign(ctx: AuthzContext, designId: string, res: Response): Promise<void> {
    await this.designs.get(ctx, designId);
    this.stream(
      res,
      (m) => m.organizationId === ctx.organizationId && m.designId === designId,
      async (m) =>
        m
          ? [await this.get(ctx, m.jobId)]
          : (await this.listForDesign(ctx, designId, { active: true, limit: 20 })).items,
    );
  }

  /** SSE: every job of the organization (overview page). */
  streamOrganization(ctx: AuthzContext, res: Response): void {
    this.stream(
      res,
      (m) => m.organizationId === ctx.organizationId && m.subjectType !== null,
      async (m) =>
        m
          ? [await this.get(ctx, m.jobId)]
          : (await this.list(ctx, { active: true, limit: 20 })).items,
    );
  }

  private stream(
    res: Response,
    match: (m: JobChangedMessage) => boolean,
    load: (m: JobChangedMessage | null) => Promise<JobSummary[]>,
  ): void {
    this.events.listen();
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    // First bytes at once (proxies hold the headers until the body starts); reconnect after 3 s.
    res.write('retry: 3000\n\n');
    let seq = 0;
    let closed = false;
    const send = async (m: JobChangedMessage | null) => {
      try {
        for (const job of await load(m)) {
          if (closed) return;
          res.write(`id: ${++seq}\nevent: job\ndata: ${JSON.stringify(job)}\n\n`);
        }
      } catch {
        // The job may have been deleted or access revoked meanwhile: skip this event.
      }
    };
    void send(null);
    const sub: Subscription = this.events.changes
      .pipe(filter((m) => match(m)))
      .subscribe((m) => void send(m));
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), KEEP_ALIVE_MS);
    res.on('close', () => {
      closed = true;
      clearInterval(keepAlive);
      sub.unsubscribe();
    });
  }

  private async find(ctx: AuthzContext, id: string): Promise<JobRow> {
    const job = await this.prisma.job.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!job) throw AppError.notFound('Job');
    return job;
  }

  private async summaries(rows: JobRow[]): Promise<{ items: JobSummary[] }> {
    const counts = rows.length
      ? await this.prisma.aiCall.groupBy({
          by: ['jobId'],
          where: { jobId: { in: rows.map((r) => r.id) } },
          _count: { _all: true },
        })
      : [];
    const n = new Map(counts.map((c) => [c.jobId, c._count._all]));
    return {
      items: rows.map((j) => {
        const p = j.progress as { step?: number; steps?: number; label?: string } | null;
        const failure = j.failure as { message?: string } | null;
        const active = j.status === 'queued' || j.status === 'running';
        return {
          id: j.id,
          displayId: j.displayId,
          kind: j.kind,
          status: j.status as JobSummary['status'],
          subjectType: j.subjectType,
          subjectId: j.subjectId,
          designId: j.designId,
          progress:
            p && typeof p.step === 'number' && typeof p.steps === 'number'
              ? { step: p.step, steps: p.steps, label: p.label ?? '' }
              : null,
          attempts: j.attempts,
          maxAttempts: j.maxAttempts,
          cancelRequested: active && !!j.cancelRequestedAt,
          failure: failure?.message ? { message: failure.message.slice(0, 500) } : null,
          aiCalls: n.get(j.id) ?? 0,
          createdBy: j.createdBy,
          createdAt: j.createdAt.toISOString(),
          startedAt: j.startedAt?.toISOString() ?? null,
          heartbeatAt: j.heartbeatAt?.toISOString() ?? null,
          completedAt: j.completedAt?.toISOString() ?? null,
        };
      }),
    };
  }
}
