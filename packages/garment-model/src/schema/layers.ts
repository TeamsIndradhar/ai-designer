import { z } from 'zod';

/**
 * Layers (G6, ADR-112): pieces worn over or under the garment's shell, each with its own fabric and
 * attachment — an underskirt (tulle / net / lining tiers in the waist seam), an overskirt (gathered
 * or circular, closed or open at the front, over the skirt) or a cape (a half or full circle from
 * the neckline, open at the front or back). Drafted from the shell's own waist, length and
 * neckline, so they fit every skirt shape and size.
 */
export const LayerFabrics = ['self', 'sheer', 'tulle', 'net', 'lining', 'contrast'] as const;
export type LayerFabric = (typeof LayerFabrics)[number];

const id = z.string().regex(/^[a-z][a-z0-9_]{0,15}$/);

export const layerSchema = z.discriminatedUnion('kind', [
  z.object({
    id,
    kind: z.literal('underskirt'),
    fabric: z.enum(LayerFabrics).default('tulle'),
    /** Gathered tiers, each fuller than the one above. */
    tiers: z.number().int().min(1).max(3).default(2),
    /** Fabric width ÷ waist of the top tier. */
    fullness: z.number().min(1.2).max(4).default(2.5),
    /** Finished length (mm from the waist); null = a little shorter than the skirt. */
    lengthMm: z.number().min(100).max(1600).nullable().default(null),
  }),
  z.object({
    id,
    kind: z.literal('overskirt'),
    fabric: z.enum(LayerFabrics).default('sheer'),
    shape: z.enum(['gathered', 'half_circle', 'circle']).default('gathered'),
    /** Open at centre front (shows the skirt below) or closed. */
    open: z.enum(['none', 'front']).default('none'),
    gather: z.number().min(1.2).max(4).default(2),
    /** Finished length (mm from the waist); null = as long as the skirt. */
    lengthMm: z.number().min(100).max(2500).nullable().default(null),
  }),
  z.object({
    id,
    kind: z.literal('cape'),
    fabric: z.enum(LayerFabrics).default('sheer'),
    fullness: z.enum(['half_circle', 'circle']).default('circle'),
    open: z.enum(['front', 'back']).default('front'),
    length: z.enum(['shoulder', 'elbow', 'waist', 'hip', 'knee', 'floor']).default('hip'),
    /** Finished length at centre back (mm from the neckline); null = from `length`. */
    lengthMm: z.number().min(80).max(2200).nullable().default(null),
  }),
  /**
   * G6 part 2: ruching — a drape piece cut from the base piece (bodice front, front, skirt front)
   * lengthened (gathered into the side seams and centre front) or widened (gathered at the top and
   * bottom) by `gather`, sewn over the base (the foundation). Always to be checked on a toile.
   */
  z.object({
    id,
    kind: z.literal('drape'),
    fabric: z.enum(LayerFabrics).default('self'),
    piece: z.string().trim().min(1).max(60),
    direction: z.enum(['side_seams', 'top_bottom']).default('side_seams'),
    gather: z.number().min(1.2).max(3).default(1.8),
  }),
]);
export type Layer = z.infer<typeof layerSchema>;
export type LayerInput = z.input<typeof layerSchema>;

export const layersSchema = z
  .array(layerSchema)
  .max(3)
  .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'layer ids must be unique')
  .refine((l) => new Set(l.map((x) => x.kind)).size === l.length, 'one layer of each kind');
