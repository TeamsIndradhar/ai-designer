import {
  type AiActivity,
  type ConversationSummary,
  conversationAnswerSchema,
  type createPatternEditRequestSchema,
  DisplayIdPrefixes,
  JobKinds,
  type PatternEdit,
  patternEditProposalSchema,
} from '@ai-designer/contracts';
import { newId, nextDisplayId, type Prisma } from '@ai-designer/db';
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
import { WorkingCopyService } from '../designs/working-copy.service.js';

type Row = Prisma.PatternEditGetPayload<object>;

/**
 * "Apply changes" (ADR-082): the designer's sketch markups (in the working copy) go to the AI with
 * the pieces they are on; the worker (`pattern.edit`) stores a proposal of changed pieces. The
 * design is never changed here — the editor applies an accepted proposal as ordinary design
 * operations (undoable), and records the decision.
 */
@Injectable()
export class PatternEditsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jobs: JobService,
    private readonly resolvers: ResourceResolverRegistry,
    private readonly designs: DesignsService,
    private readonly workingCopies: WorkingCopyService,
    private readonly ai: AiUsageService,
    private readonly activityOf: AiActivityService,
    private readonly jobSubjects: JobSubjectRegistry,
    private readonly assetReferences: AssetReferenceRegistry,
  ) {}

  onModuleInit(): void {
    this.assetReferences.register('AI conversations', async (asset) => {
      const row = await this.prisma.patternEdit.findFirst({
        where: {
          organizationId: asset.organizationId,
          answer: { path: ['pictures'], array_contains: [{ assetId: asset.id }] },
        },
        select: { displayId: true },
      });
      return row ? `shown in the AI conversation (${row.displayId})` : null;
    });
    this.jobSubjects.register('pattern_edit', {
      resourceType: 'pattern_edit',
      stop: (ctx, id) => this.stop(ctx, id),
    });
    this.resolvers.register('pattern_edit', {
      label: 'Pattern change',
      organizationOf: async (id) =>
        (
          await this.prisma.patternEdit.findFirst({
            where: { id },
            select: { organizationId: true },
          })
        )?.organizationId ?? null,
      governedBy: async (id) => {
        const row = await this.prisma.patternEdit.findFirst({
          where: { id },
          select: { designId: true },
        });
        return row ? { type: 'design', id: row.designId } : null;
      },
    });
  }

  async create(
    ctx: AuthzContext,
    designId: string,
    body: z.output<typeof createPatternEditRequestSchema>,
  ): Promise<PatternEdit> {
    await this.designs.get(ctx, designId);
    const { state, version } = await this.workingCopies.currentSnapshot(
      ctx.organizationId,
      designId,
    );
    if (!state.patternPieces?.length)
      throw new AppError('INVALID_STATE_TRANSITION', 'This design has no pattern pieces to change');
    const marks = (state.markups ?? []).filter((m) => body.markupIds.includes(m.id));
    if (marks.length !== new Set(body.markupIds).size)
      throw new AppError('VALIDATION_FAILED', 'Some marks are not in the design (save first)', {
        issues: [{ path: 'markupIds', message: 'Unknown mark', code: 'unknown_markup' }],
      });
    if (marks.length && !marks.some((m) => m.pieceId))
      throw new AppError('VALIDATION_FAILED', 'Draw the marks on a piece', {
        issues: [{ path: 'markupIds', message: 'No mark is on a piece', code: 'no_piece' }],
      });
    // U5 (ADR-118): a plain-words request names its pieces (or none = the whole garment).
    const pieceIds = marks.length ? [] : [...new Set(body.pieceIds)];
    const known = new Set(state.patternPieces.map((p) => p.pieceId));
    if (pieceIds.some((id) => !known.has(id)))
      throw new AppError(
        'VALIDATION_FAILED',
        'Some selected pieces are not in the design (save first)',
        {
          issues: [{ path: 'pieceIds', message: 'Unknown piece', code: 'unknown_piece' }],
        },
      );
    if (body.conversationId) {
      // One answer at a time, so each one knows the one before.
      const busy = await this.prisma.patternEdit.findFirst({
        where: {
          organizationId: ctx.organizationId,
          designId,
          conversationId: body.conversationId,
          status: { in: ['queued', 'running'] },
        },
        select: { id: true },
      });
      if (busy)
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'The AI is still answering your last message',
        );
    }
    // A message may be answered with a picture: a second call (ADR-131).
    const provider = await this.ai.preflight(ctx, body.provider, body.conversationId ? 2 : 1, [
      'pattern_interpretation',
    ]);
    const id = await this.prisma.$transaction(async (tx) => {
      const id = newId();
      await tx.patternEdit.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          designId,
          displayId: await nextDisplayId(tx, ctx.organizationId, DisplayIdPrefixes.patternEdit),
          baseVersion: version,
          status: 'queued',
          stage: 'Waiting for the AI',
          provider,
          note: body.note,
          markups: JSON.parse(JSON.stringify(marks)) as Prisma.InputJsonValue,
          pieceIds,
          conversationId: body.conversationId ?? null,
          createdBy: ctx.userId,
        },
      });
      const job = await this.jobs.create(
        {
          kind: JobKinds.patternEdit,
          payload: { editId: id },
          maxAttempts: 2,
          subject: { type: 'pattern_edit', id },
          designId,
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'pattern_edit.requested',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'pattern_edit',
          resourceId: id,
          metadata: {
            designId,
            provider,
            marks: marks.length,
            pieces: pieceIds.length,
            prompt: !marks.length,
            conversation: body.conversationId ?? null,
            baseVersion: version,
          },
        },
        tx,
      );
      await tx.patternEdit.update({ where: { id }, data: { jobId: job.id } });
      return id;
    });
    return this.get(ctx, id);
  }

  /** The messages of one conversation, or the requests outside any (both newest first). */
  async list(
    ctx: AuthzContext,
    designId: string,
    conversationId?: string,
  ): Promise<{ items: PatternEdit[] }> {
    await this.designs.get(ctx, designId);
    const rows = await this.prisma.patternEdit.findMany({
      where: {
        organizationId: ctx.organizationId,
        designId,
        conversationId: conversationId ?? null,
      },
      orderBy: { createdAt: 'desc' },
      take: conversationId ? 200 : 50,
    });
    return { items: rows.map((r) => this.view(r)) };
  }

  /** The design's conversations with the AI, the one written in last first (ADR-131). */
  async conversations(
    ctx: AuthzContext,
    designId: string,
  ): Promise<{ items: ConversationSummary[] }> {
    await this.designs.get(ctx, designId);
    const rows = await this.prisma.patternEdit.findMany({
      where: {
        organizationId: ctx.organizationId,
        designId,
        conversationId: { not: null },
      },
      select: { conversationId: true, note: true, createdAt: true, answer: true },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const byId = new Map<string, ConversationSummary>();
    for (const r of rows) {
      const id = r.conversationId!;
      const answer = r.answer ? conversationAnswerSchema.safeParse(r.answer) : null;
      const pictures = answer?.success ? answer.data.pictures : [];
      const c = byId.get(id);
      if (c) {
        // Rows come newest first: the last one seen is the first message.
        c.title = r.note.slice(0, 120);
        c.messages += 1;
        c.pictures.push(...pictures);
      } else
        byId.set(id, {
          id,
          title: r.note.slice(0, 120),
          messages: 1,
          pictures,
          lastMessageAt: r.createdAt.toISOString(),
        });
    }
    return { items: [...byId.values()] };
  }

  async get(ctx: AuthzContext, editId: string): Promise<PatternEdit> {
    return this.view(await this.find(ctx, editId));
  }

  /** Progress, Stop state and every AI call of the run (ADR-088). */
  async activity(ctx: AuthzContext, editId: string): Promise<AiActivity> {
    const row = await this.find(ctx, editId);
    return this.activityOf.activity(ctx.organizationId, { type: 'pattern_edit', id: row.id }, row);
  }

  /** Stop (ADR-088): a waiting run ends at once, a running one within seconds. */
  async stop(ctx: AuthzContext, editId: string): Promise<PatternEdit> {
    const row = await this.find(ctx, editId);
    if (row.status !== 'queued' && row.status !== 'running')
      throw new AppError('INVALID_STATE_TRANSITION', 'The AI is not working on this change');
    const result = await this.activityOf.stop(ctx.organizationId, row.jobId);
    await this.prisma.$transaction(async (tx) => {
      if (result === 'stopped')
        await tx.patternEdit.updateMany({
          where: { id: row.id, status: { in: ['queued', 'running'] } },
          data: {
            status: 'cancelled',
            stage: null,
            error: { message: 'Stopped by the designer', kind: 'cancelled' },
            completedAt: new Date(),
          },
        });
      else await tx.patternEdit.update({ where: { id: row.id }, data: { stage: 'Stopping…' } });
      await this.audit.record(
        {
          eventType: 'pattern_edit.stopped',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'pattern_edit',
          resourceId: row.id,
          metadata: { designId: row.designId, was: row.status },
        },
        tx,
      );
    });
    return this.get(ctx, editId);
  }

  /** The designer accepted (the editor applied the changes) or discarded the proposal. */
  async decide(
    ctx: AuthzContext,
    editId: string,
    decision: 'applied' | 'discarded',
  ): Promise<PatternEdit> {
    const row = await this.find(ctx, editId);
    // A failed or stopped run can be dismissed; only a finished proposal can be applied.
    const ended = row.status === 'failed' || row.status === 'cancelled';
    if (row.status !== 'succeeded' && !(ended && decision === 'discarded'))
      throw new AppError('INVALID_STATE_TRANSITION', 'The proposal is not ready');
    if (decision === 'applied' && !row.proposal)
      throw new AppError('INVALID_STATE_TRANSITION', 'This answer has no change to apply');
    if (row.decision)
      throw new AppError('INVALID_STATE_TRANSITION', `The proposal was already ${row.decision}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.patternEdit.update({ where: { id: row.id }, data: { decision } });
      await this.audit.record(
        {
          eventType: `pattern_edit.${decision}`,
          action: 'design.edit',
          outcome: 'success',
          resourceType: 'pattern_edit',
          resourceId: row.id,
          metadata: { designId: row.designId },
        },
        tx,
      );
    });
    return this.get(ctx, editId);
  }

  private async find(ctx: AuthzContext, id: string): Promise<Row> {
    const row = await this.prisma.patternEdit.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw AppError.notFound('Pattern change');
    return row;
  }

  private view(row: Row): PatternEdit {
    const error = row.error as { message?: string; kind?: string } | null;
    const answer = row.answer ? conversationAnswerSchema.safeParse(row.answer) : null;
    const proposal = row.proposal ? patternEditProposalSchema.safeParse(row.proposal) : null;
    return {
      id: row.id,
      displayId: row.displayId,
      designId: row.designId,
      baseVersion: row.baseVersion,
      status: row.status as PatternEdit['status'],
      stage: row.stage,
      provider: row.provider as PatternEdit['provider'],
      note: row.note,
      markupIds: ((row.markups as { id: string }[] | null) ?? []).map((m) => m.id),
      pieceIds: row.pieceIds ?? [],
      conversationId: row.conversationId,
      answer: answer?.success ? answer.data : null,
      proposal: proposal?.success ? proposal.data : null,
      decision: (row.decision as PatternEdit['decision']) ?? null,
      error: error
        ? {
            message: error.message ?? 'The AI could not change the pattern',
            kind: error.kind ?? null,
          }
        : null,
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    };
  }
}
