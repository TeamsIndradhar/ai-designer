import { z } from 'zod';

import { pageQuerySchema, pageSchema } from '../pagination.js';

/**
 * Pattern library (ADR-078): saved garments and parts — the pattern pieces themselves, not
 * pictures — kept privately or shared with the organization, found again by search and facets, and
 * put back into designs. Every AI-generated pattern is saved here automatically (`source:
 * 'generated'`), so it can be reused instead of generated again.
 */

export const PatternLibraryKinds = ['garment', 'part'] as const;
export const PatternLibraryScopes = ['organization', 'private'] as const;
export const PatternLibrarySources = ['generated', 'saved'] as const;
export const PatternLibraryParts = [
  'collar',
  'sleeve',
  'cuff',
  'front',
  'back',
  'yoke',
  'skirt',
  'legs',
  'waistband',
  'pocket',
  'hood',
  'placket',
] as const;

const outlineSchema = z.object({
  name: z.string().max(120),
  points: z.array(z.object({ x: z.number(), y: z.number() })).max(64),
});

export const patternLibraryItemSchema = z.object({
  id: z.uuid(),
  displayId: z.string(),
  kind: z.enum(PatternLibraryKinds),
  scope: z.enum(PatternLibraryScopes),
  /** The caller saved it (private items are only ever the caller's). */
  mine: z.boolean(),
  name: z.string(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  family: z.string(),
  audience: z.string(),
  partId: z.enum(PatternLibraryParts).nullable(),
  /** `collar:mandarin`, `sleeve:long`, `part:collar`, … */
  facets: z.array(z.string()),
  source: z.enum(PatternLibrarySources),
  sourceDesignId: z.uuid().nullable(),
  usageCount: z.number().int(),
  lastUsedAt: z.string().nullable(),
  preview: z.array(outlineSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PatternLibraryItem = z.infer<typeof patternLibraryItemSchema>;

export const patternLibraryPayloadSchema = z.object({
  /** Single-garment pattern spec (validated with the garment model). */
  patternSpec: z.record(z.string(), z.unknown()),
  /** Pattern pieces (validated with the garment model). */
  patternPieces: z.array(z.record(z.string(), z.unknown())).min(1).max(120),
});

export const patternLibraryItemDetailSchema = patternLibraryItemSchema.extend({
  payload: patternLibraryPayloadSchema,
});
export type PatternLibraryItemDetail = z.infer<typeof patternLibraryItemDetailSchema>;

export const savePatternLibraryItemSchema = z.object({
  kind: z.enum(PatternLibraryKinds),
  name: z.string().trim().min(1, { message: 'Enter a name' }).max(120),
  description: z.string().trim().max(500).nullish(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  scope: z.enum(PatternLibraryScopes).default('private'),
  partId: z.enum(PatternLibraryParts).nullish(),
  sourceDesignId: z.uuid().nullish(),
  payload: patternLibraryPayloadSchema,
});
export type SavePatternLibraryItem = z.input<typeof savePatternLibraryItemSchema>;

export const updatePatternLibraryItemSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).nullish(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

export const patternLibraryListQuerySchema = pageQuerySchema.extend({
  /** Words searched in names, tags and style names. */
  q: z.string().trim().max(120).optional(),
  kind: z.enum(PatternLibraryKinds).optional(),
  family: z.string().max(40).optional(),
  audience: z.string().max(20).optional(),
  partId: z.enum(PatternLibraryParts).optional(),
  /** Facets every item must have, comma separated (`collar:mandarin,sleeve:long`). */
  facets: z.string().max(400).optional(),
  scope: z.enum(['all', 'mine', 'organization']).default('all'),
  source: z.enum(PatternLibrarySources).optional(),
  sort: z.enum(['recent', 'popular', 'name']).default('recent'),
});
export type PatternLibraryListQuery = z.input<typeof patternLibraryListQuerySchema>;
export const patternLibraryPageSchema = pageSchema(patternLibraryItemSchema);

export const patternLibraryItemParamsSchema = z.object({ orgId: z.uuid(), itemId: z.uuid() });

export const similarPatternsRequestSchema = z.object({
  patternSpec: z.record(z.string(), z.unknown()),
  /** Garment of the spec to compare (a set's garment key). */
  garment: z.string().max(40).default('main'),
  kind: z.enum(PatternLibraryKinds).default('garment'),
  limit: z.number().int().min(1).max(20).default(5),
});
export const similarPatternsResponseSchema = z.object({
  items: z.array(
    z.object({ item: patternLibraryItemSchema, score: z.number(), matched: z.array(z.string()) }),
  ),
});
