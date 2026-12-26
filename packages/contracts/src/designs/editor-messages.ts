import { z } from 'zod';

/**
 * Editor messages (owner request R3): the questions, warnings and notes of the editor, shown in its
 * Messages panel (not over the canvas) and kept with the design. A message records the change that
 * raised it (`cause`) and, once answered, the answer and the change that applied it
 * (`answerCause`), so undo can withdraw or reopen it.
 */

export const EditorMessageKinds = ['question', 'warning', 'info', 'error', 'ai'] as const;
export const EditorMessageStates = ['open', 'answered', 'dismissed', 'withdrawn'] as const;

const causeSchema = z.string().trim().min(1).max(80);

export const editorMessageSchema = z.object({
  id: z.uuid(),
  designId: z.uuid(),
  kind: z.enum(EditorMessageKinds),
  topic: z.string(),
  text: z.string(),
  pieceIds: z.array(z.string()),
  cause: z.string().nullable(),
  state: z.enum(EditorMessageStates),
  answer: z.string().nullable(),
  answerCause: z.string().nullable(),
  answeredBy: z.string().nullable(),
  answeredAt: z.string().nullable(),
  payload: z.unknown().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EditorMessage = z.infer<typeof editorMessageSchema>;

export const editorMessageListResponseSchema = z.object({ items: z.array(editorMessageSchema) });

export const createEditorMessageRequestSchema = z.object({
  /** Client-made id, so a retried request never makes two messages. */
  id: z.uuid(),
  kind: z.enum(EditorMessageKinds),
  topic: z.string().trim().min(1).max(40),
  text: z.string().trim().min(1).max(2000),
  pieceIds: z.array(z.string().max(80)).max(50).default([]),
  cause: causeSchema.nullable().default(null),
  payload: z.unknown().optional(),
  /** Open messages of this topic about any of these pieces are replaced (withdrawn). */
  replaces: z
    .object({ topic: z.string().max(40), pieceIds: z.array(z.string().max(80)).max(50) })
    .optional(),
});
export type CreateEditorMessageRequest = z.input<typeof createEditorMessageRequestSchema>;

export const updateEditorMessageRequestSchema = z.object({
  state: z.enum(EditorMessageStates),
  answer: z.string().trim().max(300).nullable().optional(),
  answerCause: causeSchema.nullable().optional(),
});
export type UpdateEditorMessageRequest = z.input<typeof updateEditorMessageRequestSchema>;

/** Undo / redo of editor changes: their messages are withdrawn / reopened (and answers undone). */
export const editorMessageHistoryRequestSchema = z.object({
  direction: z.enum(['undo', 'redo']),
  causes: z.array(causeSchema).min(1).max(200),
});

export const editorMessageParamsSchema = z.object({
  orgId: z.uuid(),
  designId: z.uuid(),
  messageId: z.uuid(),
});
