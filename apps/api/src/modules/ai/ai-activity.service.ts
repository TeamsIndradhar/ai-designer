import type { AiActivity, AiCallView } from '@ai-designer/contracts';
import type { Prisma } from '@ai-designer/db';
import { Inject, Injectable } from '@nestjs/common';

import { AppConfig } from '../../platform/config/app-config.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/object-storage.js';

export type AiSubjectType = 'pattern_edit' | 'design_analysis' | 'tech_pack' | 'design_look';

/** The feature row's own state (read by the feature module, never here). */
export interface AiRunState {
  status: string;
  stage: string | null;
  jobId: string | null;
  completedAt: Date | null;
}

type CallRow = Prisma.AiCallGetPayload<object>;
const LINK_SECONDS = 300;

/**
 * What an AI run is doing (ADR-088): its progress (from the durable job), every provider call with
 * the system text, prompt, pictures (short-lived links) and answer, and Stop. Owns `ai_calls`;
 * feature modules pass their own row's state and call `stop` for their job.
 */
@Injectable()
export class AiActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async activity(
    organizationId: string,
    subject: { type: AiSubjectType; id: string },
    run: AiRunState,
  ): Promise<AiActivity> {
    const [job, calls] = await Promise.all([
      run.jobId
        ? this.prisma.job.findFirst({
            where: { id: run.jobId, organizationId },
            select: { startedAt: true, progress: true, cancelRequestedAt: true, status: true },
          })
        : null,
      this.prisma.aiCall.findMany({
        where: { organizationId, subjectType: subject.type, subjectId: subject.id },
        orderBy: { startedAt: 'asc' },
        take: 100,
      }),
    ]);
    const progress = job?.progress as { step?: number; steps?: number; label?: string } | null;
    const active = run.status === 'queued' || run.status === 'running';
    return {
      status: run.status as AiActivity['status'],
      stage: run.stage,
      progress:
        progress && typeof progress.step === 'number' && typeof progress.steps === 'number'
          ? { step: progress.step, steps: progress.steps, label: progress.label ?? '' }
          : null,
      startedAt: job?.startedAt?.toISOString() ?? null,
      completedAt: run.completedAt?.toISOString() ?? null,
      cancelRequested: active && !!job?.cancelRequestedAt,
      calls: await Promise.all(calls.map((c) => this.callView(c))),
    };
  }

  /**
   * Stop (ADR-088). A queued job is cancelled at once (`stopped`: the caller marks its row); a
   * running one is asked to stop and the worker ends it within seconds (`stopping`).
   */
  async stop(organizationId: string, jobId: string | null): Promise<'stopped' | 'stopping'> {
    if (!jobId) return 'stopped';
    const now = new Date();
    const queued = await this.prisma.job.updateMany({
      where: { id: jobId, organizationId, status: 'queued' },
      data: { status: 'cancelled', cancelRequestedAt: now, completedAt: now },
    });
    if (queued.count) return 'stopped';
    const running = await this.prisma.job.updateMany({
      where: { id: jobId, organizationId, status: 'running' },
      data: { cancelRequestedAt: now },
    });
    // Neither queued nor running: the job already ended, so nothing is left to stop.
    return running.count ? 'stopping' : 'stopped';
  }

  private async callView(c: CallRow): Promise<AiCallView> {
    const images =
      (c.images as { label?: string; mediaType?: string; bytes?: number; key?: string | null }[]) ??
      [];
    return {
      id: c.id,
      task: c.task,
      kind: c.kind === 'image' ? 'image' : 'structured',
      provider: c.provider,
      model: c.model,
      attempt: c.attempt,
      status: c.status as AiCallView['status'],
      system: c.system,
      prompt: c.prompt,
      images: await Promise.all(
        images.map(async (img, i) => ({
          label: img.label ?? `Picture ${i + 1}`,
          mediaType: img.mediaType ?? 'image/png',
          bytes: img.bytes ?? 0,
          url:
            img.key && img.key.startsWith(`org/${c.organizationId}/`)
              ? await this.link(img.key)
              : null,
        })),
      ),
      response: c.response ?? null,
      error: c.errorMessage ? { kind: c.errorKind, message: c.errorMessage } : null,
      timeoutMs: c.timeoutMs,
      inputTokens: c.inputTokens,
      outputTokens: c.outputTokens,
      startedAt: c.startedAt.toISOString(),
      endedAt: c.endedAt?.toISOString() ?? null,
    };
  }

  private async link(key: string): Promise<string | null> {
    try {
      return await this.storage.presignGet(this.config.storage.buckets.derived, key, {
        expiresInSeconds: LINK_SECONDS,
        contentType: 'image/jpeg',
      });
    } catch {
      return null;
    }
  }
}
