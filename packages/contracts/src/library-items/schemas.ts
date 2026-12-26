import { z } from 'zod';

import { isoDateTimeSchema } from '../common.js';
import { pageQuerySchema, pageSchema } from '../pagination.js';

/**
 * The organization's libraries of uploads (ADR-125): garment photos and sketches used to start
 * designs, fabrics, and other materials (buttons, zips, labels…). An entry names a picture and, for
 * fabrics and materials, keeps its details; using one copies it into the design, so changing or
 * deleting an entry never changes a design.
 */
export const LibraryItemKinds = ['garment_photo', 'sketch', 'fabric', 'material'] as const;
export const libraryItemKindSchema = z.enum(LibraryItemKinds);
export type LibraryItemKind = z.infer<typeof libraryItemKindSchema>;

const nameSchema = z.string().trim().min(1, { message: 'Enter a name' }).max(120);
/** A material's details (`materialSchema` of `@ai-designer/garment-model`, checked by the API). */
const dataSchema = z.record(z.string(), z.unknown());

export const libraryItemSchema = z.object({
  id: z.uuid(),
  kind: libraryItemKindSchema,
  name: z.string(),
  assetId: z.uuid().nullable(),
  data: dataSchema,
  createdBy: z.uuid().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type LibraryItem = z.infer<typeof libraryItemSchema>;

export const libraryItemListQuerySchema = pageQuerySchema.extend({
  /** One kind, or several separated by commas. */
  kinds: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(libraryItemKindSchema).min(1))
    .optional(),
  q: z.string().trim().max(120).optional(),
});
export const libraryItemListResponseSchema = pageSchema(libraryItemSchema);

export const createLibraryItemRequestSchema = z
  .object({
    kind: libraryItemKindSchema,
    name: nameSchema,
    assetId: z.uuid().optional(),
    data: dataSchema.optional(),
  })
  .refine((b) => b.assetId || b.kind === 'fabric' || b.kind === 'material', {
    path: ['assetId'],
    message: 'Add a picture',
  });
export type CreateLibraryItemRequest = z.input<typeof createLibraryItemRequestSchema>;

export const updateLibraryItemRequestSchema = z.object({
  name: nameSchema.optional(),
  /** Photos and sketches can be moved between the two. */
  kind: libraryItemKindSchema.optional(),
  data: dataSchema.optional(),
});
export type UpdateLibraryItemRequest = z.input<typeof updateLibraryItemRequestSchema>;

export const libraryItemParamsSchema = z.object({ orgId: z.uuid(), itemId: z.uuid() });
