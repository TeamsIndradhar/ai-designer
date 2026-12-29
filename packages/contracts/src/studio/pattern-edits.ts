import { z } from 'zod';

import { isoDateTimeSchema } from '../common.js';

import { aiProviderNameSchema, studioJobStatusSchema } from './schemas.js';

/**
 * "Apply changes" (ADR-082): the designer's sketch markups go to the AI, which proposes changed
 * pieces; the editor previews the proposal and the designer accepts or discards it.
 */

export const createPatternEditRequestSchema = z
  .object({
    /** The marks to apply (from the working copy). Empty for a plain-words request (U5). */
    markupIds: z
      .array(z.string().regex(/^mk_[a-z0-9]{6,24}$/))
      .max(50)
      .default([]),
    /** Words for all marks ("make it look like a mandarin collar"), or the request itself (U5). */
    note: z.string().trim().max(2000).default(''),
    /**
     * Owner request U5 (ADR-118): the selected pieces the request is about; empty = the whole
     * garment. Only used without marks.
     */
    pieceIds: z
      .array(z.string().regex(/^pat_[a-z0-9]{8,32}$/))
      .max(30)
      .default([]),
    /**
     * A message in a conversation (ADR-131): the AI knows what was said before and may answer in
     * words, propose a pattern change or draw a picture. Made by the client for a new conversation.
     */
    conversationId: z.uuid().optional(),
    provider: aiProviderNameSchema.optional(),
  })
  .refine((b) => !b.conversationId || (b.markupIds.length === 0 && b.note.length > 0), {
    message: 'A message needs words',
    path: ['note'],
  })
  .refine((b) => b.markupIds.length > 0 || b.note.length > 0, {
    message: 'Describe the change or draw marks on the pattern',
    path: ['note'],
  });
export type CreatePatternEditRequest = z.input<typeof createPatternEditRequestSchema>;

const pt = z.object({ x: z.number(), y: z.number() });
export const patternEditProposalSchema = z.object({
  summary: z.string(),
  pieces: z.array(
    z.object({
      pieceId: z.string(),
      name: z.string(),
      path: z.array(
        z.object({
          x: z.number(),
          y: z.number(),
          in: pt.nullable(),
          out: pt.nullable(),
          smooth: z.boolean(),
          seg: z.string(),
        }),
      ),
      why: z.string(),
      areaChangeMm2: z.number(),
    }),
  ),
  warnings: z.array(z.string()),
  markupIds: z.array(z.string()),
  /** U5: style option changes (applied by redrafting). */
  styleChanges: z
    .array(
      z.object({
        garment: z.string(),
        key: z.string(),
        value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
        label: z.string(),
      }),
    )
    .default([]),
});

/** What the AI answered to a message, apart from a pattern change (ADR-131). */
export const conversationAnswerSchema = z.object({
  text: z.string(),
  /** Pieces the answer is about; the message links to them. */
  pieceIds: z.array(z.string()).default([]),
  /** Pictures it drew: stored with the project's sources. */
  pictures: z
    .array(z.object({ assetId: z.uuid(), title: z.string() }))
    .max(4)
    .default([]),
  /** Why a picture that was asked for is missing. */
  pictureError: z.string().nullable().default(null),
});
export type ConversationAnswer = z.infer<typeof conversationAnswerSchema>;

export const patternEditSchema = z.object({
  id: z.uuid(),
  displayId: z.string(),
  designId: z.uuid(),
  /** Working-copy version the marks were read from. */
  baseVersion: z.number().int(),
  status: studioJobStatusSchema,
  stage: z.string().nullable(),
  provider: aiProviderNameSchema,
  note: z.string(),
  markupIds: z.array(z.string()),
  /** U5: the pieces a plain-words request is about (empty = the whole garment or marks). */
  pieceIds: z.array(z.string()).default([]),
  /** The conversation the message belongs to (ADR-131), and the AI's answer to it. */
  conversationId: z.uuid().nullable().default(null),
  answer: conversationAnswerSchema.nullable().default(null),
  proposal: patternEditProposalSchema.nullable(),
  /** applied · discarded once the designer decided. */
  decision: z.enum(['applied', 'discarded']).nullable(),
  error: z.object({ message: z.string(), kind: z.string().nullable() }).nullable(),
  createdBy: z.uuid().nullable(),
  createdAt: isoDateTimeSchema,
  completedAt: isoDateTimeSchema.nullable(),
});
export type PatternEdit = z.infer<typeof patternEditSchema>;
export type PatternEditProposalView = z.infer<typeof patternEditProposalSchema>;

/** Without a conversation: the requests made with marks or before conversations. */
export const patternEditListQuerySchema = z.object({ conversationId: z.uuid().optional() });

/** One conversation with the AI about a design, as listed in its history (ADR-131). */
export const conversationSummarySchema = z.object({
  id: z.uuid(),
  /** Its first message. */
  title: z.string(),
  messages: z.number().int(),
  /** The pictures drawn in it, newest first. */
  pictures: z.array(z.object({ assetId: z.uuid(), title: z.string() })),
  lastMessageAt: isoDateTimeSchema,
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;
export const conversationListResponseSchema = z.object({
  items: z.array(conversationSummarySchema),
});

export const patternEditListResponseSchema = z.object({ items: z.array(patternEditSchema) });
export const patternEditParamsSchema = z.object({ orgId: z.uuid(), editId: z.uuid() });
export const decidePatternEditRequestSchema = z.object({
  decision: z.enum(['applied', 'discarded']),
});
