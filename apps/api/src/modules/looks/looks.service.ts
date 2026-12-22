import {
  type AiActivity,
  type createLookRequestSchema,
  DisplayIdPrefixes,
  JobKinds,
  type Look,
  lookViewImageSchema,
  type LookViewImage,
} from '@ai-designer/contracts';
import { newId, nextDisplayId, type Prisma } from '@ai-designer/db';
import { designGarments } from '@ai-designer/pattern-model';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';

import { AuditService } from '../../platform/audit/audit.service.js';
import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { ResourceResolverRegistry } from '../../platform/authz/resource-resolvers.js';
import { AppError } from '../../platform/errors/app-error.js';
import { JobSubjectRegistry } from '../../platform/jobs/job-subjects.js';
import { JobService } from '../../platform/jobs/job.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AiActivityService } from '../ai/ai-activity.service.js';
import { AiUsageService } from '../ai/ai-usage.service.js';
import { AssetReferenceRegistry } from '../assets/reference-registry.js';
import { DesignsService } from '../designs/designs.service.js';
import { RevisionService } from '../designs/revision.service.js';

type LookRow = Prisma.DesignLookGetPayload<{
  include: { revision: { select: { revisionNumber: true; displayId: true } } };
}>;

const revisionLabel = (n: number) => `R${String(n).padStart(3, '0')}`;

/**
 * Look previews (ADR-064). A look always shows the patterns of one immutable revision — it is the
 * record of "this is how those patterns look" — so the designer can go back to the patterns of any
 * earlier look by restoring its revision. The worker draws the chosen views (`look.generate`): on a
 * model, the whole outfit per view; as a line sketch, each garment of a set separately. The
 * design itself is never changed.
 */
@Injectable()
export class LooksService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jobs: JobService,
    private readonly resolvers: ResourceResolverRegistry,
    private readonly assetReferences: AssetReferenceRegistry,
    private readonly designs: DesignsService,
    private readonly revisions: RevisionService,
    private readonly ai: AiUsageService,
    private readonly activityOf: AiActivityService,
    private readonly jobSubjects: JobSubjectRegistry,
  ) {}

  onModuleInit(): void {
    this.jobSubjects.register('design_look', {
      resourceType: 'look',
      stop: (ctx, id) => this.stop(ctx, id),
    });
    this.resolvers.register('look', {
      label: 'Look preview',
      organizationOf: async (id) =>
        (
          await this.prisma.designLook.findFirst({
            where: { id },
            select: { organizationId: true },
          })
        )?.organizationId ?? null,
      governedBy: async (id) => {
        const row = await this.prisma.designLook.findFirst({
          where: { id },
          select: { designId: true },
        });
        return row ? { type: 'design', id: row.designId } : null;
      },
    });
    this.assetReferences.register('look previews', async (asset) => {
      const row = await this.prisma.designLook.findFirst({
        where: {
          organizationId: asset.organizationId,
          views: { array_contains: [{ assetId: asset.id }] },
        },
        select: { displayId: true },
      });
      return row ? `view of ${row.displayId}` : null;
    });
  }

  async create(
    ctx: AuthzContext,
    designId: string,
    body: z.output<typeof createLookRequestSchema>,
  ): Promise<Look> {
    const design = await this.designs.get(ctx, designId);
    const revisionId = body.revisionId ?? design.headRevisionId;
    if (!revisionId)
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Commit the patterns before previewing the look',
      );
    const { row: revision, state } = await this.revisions.loadVerified(
      this.prisma,
      ctx.organizationId,
      revisionId,
      designId,
    );
    if (!state.patternPieces?.length)
      throw new AppError('INVALID_STATE_TRANSITION', 'This revision has no pattern pieces to draw');
    // One drawing per view on a model; per view and garment as a line sketch (shirt and shorts of a
    // set are drawn separately).
    const garments =
      body.style === 'sketch' && state.patternSpec
        ? designGarments(state.patternSpec)
        : [{ key: null, name: null }];
    const entries = garments.flatMap((g) =>
      body.views.map((view) => ({
        view,
        garment: g.key,
        garmentName: g.name,
        assetId: null,
        note: null,
      })),
    );
    const provider = await this.ai.preflight(ctx, body.provider, entries.length, [
      'image_generation',
    ]);
    const id = await this.prisma.$transaction(async (tx) => {
      const id = newId();
      await tx.designLook.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          designId,
          revisionId: revision.id,
          displayId: await nextDisplayId(tx, ctx.organizationId, DisplayIdPrefixes.look),
          status: 'queued',
          stage: 'Waiting for the image model',
          provider,
          style: body.style,
          note: body.note || null,
          // The chosen views, not drawn yet; the worker draws exactly these.
          views: entries,
          createdBy: ctx.userId,
        },
      });
      const job = await this.jobs.create(
        {
          kind: JobKinds.lookGenerate,
          payload: { lookId: id },
          maxAttempts: 2,
          subject: { type: 'design_look', id },
          designId,
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'look.requested',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'look',
          resourceId: id,
          metadata: {
            designId,
            revisionId: revision.id,
            provider,
            style: body.style,
            views: body.views,
          },
        },
        tx,
      );
      await tx.designLook.update({ where: { id }, data: { jobId: job.id } });
      return id;
    });
    return this.get(ctx, id);
  }

  async list(ctx: AuthzContext, designId: string): Promise<{ items: Look[] }> {
    await this.designs.get(ctx, designId);
    const rows = await this.prisma.designLook.findMany({
      where: { organizationId: ctx.organizationId, designId },
      include: { revision: { select: { revisionNumber: true, displayId: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items: rows.map((r) => this.view(r)) };
  }

  /** Progress, Stop state and every AI call of the run (ADR-088). */
  async activity(ctx: AuthzContext, lookId: string): Promise<AiActivity> {
    const row = await this.aiRunRow(ctx, lookId);
    return this.activityOf.activity(ctx.organizationId, { type: 'design_look', id: row.id }, row);
  }

  /** Stop (ADR-088): a waiting run ends at once, a running one within seconds. */
  async stop(ctx: AuthzContext, lookId: string): Promise<Look> {
    const row = await this.aiRunRow(ctx, lookId);
    if (row.status !== 'queued' && row.status !== 'running')
      throw new AppError('INVALID_STATE_TRANSITION', 'The AI is not working on this');
    const result = await this.activityOf.stop(ctx.organizationId, row.jobId);
    await this.prisma.$transaction(async (tx) => {
      if (result === 'stopped')
        await tx.designLook.updateMany({
          where: { id: row.id, status: { in: ['queued', 'running'] } },
          data: {
            status: 'cancelled',
            stage: null,
            error: { message: 'Stopped by the designer', kind: 'cancelled' },
            completedAt: new Date(),
          },
        });
      else await tx.designLook.update({ where: { id: row.id }, data: { stage: 'Stopping…' } });
      await this.audit.record(
        {
          eventType: 'look.stopped',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'look',
          resourceId: row.id,
          metadata: { designId: row.designId, was: row.status },
        },
        tx,
      );
    });
    return this.get(ctx, lookId);
  }

  /**
   * The look the tech pack uses (R5/R7): the one chosen for it, else the newest finished one — its
   * first drawn view (front first). Null when the design has no finished look.
   */
  async techPackLook(
    ctx: AuthzContext,
    designId: string,
  ): Promise<{ id: string; displayId: string; assetId: string } | null> {
    const rows = await this.prisma.designLook.findMany({
      where: { organizationId: ctx.organizationId, designId, status: 'succeeded' },
      orderBy: [{ usedInTechPack: 'desc' }, { createdAt: 'desc' }],
      take: 20,
    });
    for (const r of rows) {
      const views = (r.views as LookViewImage[] | null) ?? [];
      const front =
        views.find((v) => v.view === 'front' && v.assetId) ?? views.find((v) => v.assetId);
      if (front?.assetId) return { id: r.id, displayId: r.displayId, assetId: front.assetId };
    }
    return null;
  }

  /** Use a finished look in the tech pack (R5, ADR-097); the design's other looks stop being used. */
  async useInTechPack(ctx: AuthzContext, lookId: string): Promise<Look> {
    const row = await this.aiRunRow(ctx, lookId);
    if (row.status !== 'succeeded')
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Only a finished look can be used in the tech pack',
      );
    await this.prisma.$transaction([
      this.prisma.designLook.updateMany({
        where: { organizationId: ctx.organizationId, designId: row.designId, usedInTechPack: true },
        data: { usedInTechPack: false },
      }),
      this.prisma.designLook.update({ where: { id: row.id }, data: { usedInTechPack: true } }),
    ]);
    return this.get(ctx, lookId);
  }

  private async aiRunRow(ctx: AuthzContext, id: string) {
    const row = await this.prisma.designLook.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw AppError.notFound('Look preview');
    return row;
  }

  async get(ctx: AuthzContext, lookId: string): Promise<Look> {
    const row = await this.prisma.designLook.findFirst({
      where: { id: lookId, organizationId: ctx.organizationId },
      include: { revision: { select: { revisionNumber: true, displayId: true } } },
    });
    if (!row) throw AppError.notFound('Look preview');
    return this.view(row);
  }

  private view(row: LookRow): Look {
    const error = row.error as { message?: string; kind?: string } | null;
    const stored = (row.views as LookViewImage[] | null) ?? [];
    return {
      id: row.id,
      displayId: row.displayId,
      designId: row.designId,
      revisionId: row.revisionId,
      revisionLabel: revisionLabel(row.revision.revisionNumber),
      revisionDisplayId: row.revision.displayId,
      status: row.status as Look['status'],
      stage: row.stage,
      provider: row.provider as Look['provider'],
      // Looks made before the two styles: 'realistic' was a dress form → shown as a model look.
      style: row.style === 'sketch' ? 'sketch' : 'model',
      note: row.note,
      // Exactly the drawings asked for (garment by garment, then view), as stored.
      views: stored.map((v) => lookViewImageSchema.parse(v)),
      usedInTechPack: row.usedInTechPack,
      error: error
        ? { message: error.message ?? 'Generation failed', kind: error.kind ?? null }
        : null,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    };
  }
}
