import { z } from 'zod';

import { recipeAnchorSchema } from './recipe.js';

/**
 * Sculptural trims (G6 part 2, ADR-113): a bow, a rosette, a fabric flower or loose petals sewn on
 * a piece at an anchored point (the anchors of the style recipes). Drafted as an approximate set of
 * pieces with a placement mark; always to be checked on a toile (status needs_review).
 */
export const OrnamentKinds = ['bow', 'rosette', 'flower', 'petals'] as const;
export type OrnamentKind = (typeof OrnamentKinds)[number];

export const ornamentSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,15}$/),
  kind: z.enum(OrnamentKinds),
  /** Drafting template of the piece it is sewn on, e.g. `bodice_front`, `back`. */
  piece: z.string().trim().min(1).max(60),
  at: recipeAnchorSchema,
  /** Finished width (mm). */
  sizeMm: z.number().min(30).max(800).default(150),
  /** Petals of a flower / loose petals. */
  count: z.number().int().min(3).max(24).default(6),
  fabric: z.enum(['self', 'sheer', 'contrast']).default('self'),
});
export type Ornament = z.infer<typeof ornamentSchema>;
export type OrnamentInput = z.input<typeof ornamentSchema>;

export const ornamentsSchema = z
  .array(ornamentSchema)
  .max(8)
  .refine((o) => new Set(o.map((x) => x.id)).size === o.length, 'ornament ids must be unique');
