import type {
  createEditorMessageRequestSchema,
  EditorMessage,
  editorMessageHistoryRequestSchema,
  updateEditorMessageRequestSchema,
} from '@ai-designer/contracts';
import type { Prisma } from '@ai-designer/db';
import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { AppError } from '../../platform/errors/app-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { DesignsService } from '../designs/designs.service.js';

type Row = Prisma.EditorMessageGetPayload<object>;
const KEEP = 300;

/**
 * Editor messages (owner request R3). Owns `editor_messages`: the editor's questions, warnings and
 * notes per design, with what was answered. Undo/redo of the change behind a message withdraws or
 * reopens it (`history`). Access follows the design.
 */
@Injectable()
export class EditorMessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly designs: DesignsService,
  ) {}

  async list(ctx: AuthzContext, designId: string): Promise<{ items: EditorMessage[] }> {
    await this.designs.get(ctx, designId);
    const rows = await this.prisma.editorMessage.findMany({
      where: { organizationId: ctx.organizationId, designId },
      orderBy: { createdAt: 'desc' },
      take: KEEP,
    });
    // The designer's own notes are never dropped by a long list of messages (ADR-129).
    const notes =
      rows.length < KEEP
        ? []
        : await this.prisma.editorMessage.findMany({
            where: {
              organizationId: ctx.organizationId,
              designId,
              topic: 'reference_note',
              state: 'open',
              id: { notIn: rows.map((r) => r.id) },
            },
            orderBy: { createdAt: 'desc' },
          });
    return { items: [...rows, ...notes].map(view) };
  }

  async create(
    ctx: AuthzContext,
    designId: string,
    body: z.output<typeof createEditorMessageRequestSchema>,
  ): Promise<EditorMessage> {
    await this.designs.get(ctx, designId);
    const existing = await this.prisma.editorMessage.findFirst({
      where: { id: body.id, organizationId: ctx.organizationId, designId },
    });
    if (existing) return view(existing);
    const row = await this.prisma.$transaction(async (tx) => {
      if (body.replaces?.pieceIds.length) {
        const open = await tx.editorMessage.findMany({
          where: {
            organizationId: ctx.organizationId,
            designId,
            topic: body.replaces.topic,
            state: 'open',
          },
          select: { id: true, pieceIds: true },
        });
        const ids = open
          .filter((m) =>
            ((m.pieceIds as string[] | null) ?? []).some((p) =>
              body.replaces!.pieceIds.includes(p),
            ),
          )
          .map((m) => m.id);
        if (ids.length)
          await tx.editorMessage.updateMany({
            where: { id: { in: ids } },
            data: { state: 'withdrawn', answer: 'Replaced by a newer message' },
          });
      }
      return tx.editorMessage.create({
        data: {
          id: body.id,
          organizationId: ctx.organizationId,
          designId,
          kind: body.kind,
          topic: body.topic,
          text: body.text,
          pieceIds: body.pieceIds,
          cause: body.cause,
          state: 'open',
          ...(body.payload !== undefined
            ? { payload: JSON.parse(JSON.stringify(body.payload)) as Prisma.InputJsonValue }
            : {}),
          createdBy: ctx.userId,
        },
      });
    });
    return view(row);
  }

  async update(
    ctx: AuthzContext,
    designId: string,
    messageId: string,
    body: z.output<typeof updateEditorMessageRequestSchema>,
  ): Promise<EditorMessage> {
    await this.designs.get(ctx, designId);
    const row = await this.prisma.editorMessage.findFirst({
      where: { id: messageId, organizationId: ctx.organizationId, designId },
    });
    if (!row) throw AppError.notFound('Message');
    const answered = body.state === 'answered';
    const updated = await this.prisma.editorMessage.update({
      where: { id: row.id },
      data: {
        state: body.state,
        ...(body.answer !== undefined ? { answer: body.answer } : {}),
        ...(body.answerCause !== undefined ? { answerCause: body.answerCause } : {}),
        ...(answered ? { answeredBy: ctx.userId, answeredAt: new Date() } : {}),
      },
    });
    return view(updated);
  }

  /**
   * Undo: messages raised by these changes are withdrawn; questions answered by them open again.
   * Redo: the reverse.
   */
  async history(
    ctx: AuthzContext,
    designId: string,
    body: z.output<typeof editorMessageHistoryRequestSchema>,
  ): Promise<{ items: EditorMessage[] }> {
    await this.designs.get(ctx, designId);
    const where = { organizationId: ctx.organizationId, designId };
    await this.prisma.$transaction(async (tx) => {
      if (body.direction === 'undo') {
        await tx.editorMessage.updateMany({
          where: { ...where, cause: { in: body.causes }, state: { in: ['open', 'dismissed'] } },
          data: { state: 'withdrawn' },
        });
        await tx.editorMessage.updateMany({
          where: { ...where, answerCause: { in: body.causes }, state: 'answered' },
          data: { state: 'open' },
        });
      } else {
        await tx.editorMessage.updateMany({
          where: {
            ...where,
            cause: { in: body.causes },
            state: 'withdrawn',
            OR: [{ answer: null }, { answer: { not: 'Replaced by a newer message' } }],
          },
          data: { state: 'open' },
        });
        await tx.editorMessage.updateMany({
          where: { ...where, answerCause: { in: body.causes }, state: 'open' },
          data: { state: 'answered' },
        });
      }
    });
    return this.list(ctx, designId);
  }
}

function view(r: Row): EditorMessage {
  return {
    id: r.id,
    designId: r.designId,
    kind: r.kind as EditorMessage['kind'],
    topic: r.topic,
    text: r.text,
    pieceIds: (r.pieceIds as string[] | null) ?? [],
    cause: r.cause,
    state: r.state as EditorMessage['state'],
    answer: r.answer,
    answerCause: r.answerCause,
    answeredBy: r.answeredBy,
    answeredAt: r.answeredAt?.toISOString() ?? null,
    payload: r.payload ?? null,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
