import { z } from 'zod';

import { isoDateTimeSchema } from '../common.js';

import { aiProviderNameSchema, studioJobStatusSchema } from './schemas.js';

/**
 * "Apply changes" (ADR-082): the designer's sketch markups go to the AI, which proposes changed
 * pieces; the editor previews the proposal and the designer accepts or discards it.
 */

export const createPatternEditRequestSchema = z.object({
  /** The marks to apply (from the working copy). */
  markupIds: z
    .array(z.string().regex(/^mk_[a-z0-9]{6,24}$/))
    .min(1)
    .max(50),
  /** Words for all marks ("make it look like a mandarin collar"). */
  note: z.string().trim().max(2000).default(''),
  provider: aiProviderNameSchema.optional(),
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
});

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

export const patternEditListResponseSchema = z.object({ items: z.array(patternEditSchema) });
export const patternEditParamsSchema = z.object({ orgId: z.uuid(), editId: z.uuid() });
export const decidePatternEditRequestSchema = z.object({
  decision: z.enum(['applied', 'discarded']),
});
