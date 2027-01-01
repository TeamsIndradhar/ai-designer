import { z } from 'zod';

import { pointSchema } from './pattern.js';

/**
 * Trims on the pattern (ADR-083): lace, piping, binding, braid, ribbon, ruffles, fringe… attached
 * along a seam of a piece (it follows the seam when the piece changes) or along a line the designer
 * drew. A trim is a material of the garment: it shows on the pattern, the garment flat, the look and
 * the tech pack (bill of materials with its length). Coordinates are mm, local to the piece.
 */

export const TrimGroups = ['lace', 'piping', 'braid', 'ruffle'] as const;
export type TrimGroup = (typeof TrimGroups)[number];

/** How a trim is drawn (pattern-model `trimDecor`). */
export type TrimStyle =
  | 'lace'
  | 'lace_insert'
  | 'scallop'
  | 'picot'
  | 'piping'
  | 'binding'
  | 'tape'
  | 'braid'
  | 'ric_rac'
  | 'ribbon'
  | 'grosgrain'
  | 'velvet'
  | 'ruffle'
  | 'fringe'
  | 'tassel'
  | 'pompom'
  | 'sequin';

/**
 * Where it sits on a seam: `out` hangs beyond the edge (lace edging, fringe), `on` straddles it
 * (piping, binding), `in` is sewn onto the fabric next to it (braid, ribbon, insert).
 */
export type TrimSide = 'out' | 'on' | 'in';

/**
 * A trim that can be cut from the garment fabric instead of bought (ADR-084): the strip it is cut
 * from, for a finished width W and finished length L — width = W × widthFactor + extraMm, length =
 * L × lengthFactor; bias strips are cut at 45°.
 */
export interface TrimStrip {
  widthFactor: number;
  extraMm: number;
  lengthFactor: number;
  grain: 'bias' | 'straight';
  /** Cut from fabric unless the designer says it is bought. */
  selfByDefault: boolean;
}

export interface TrimInfo {
  label: string;
  group: TrimGroup;
  style: TrimStyle;
  side: TrimSide;
  widthMm: number;
  color: string;
  /** What the tech pack says about it. */
  note: string;
  /** Can be cut from the garment fabric (ADR-084). */
  strip?: TrimStrip;
}

export const TRIM_CATALOG = {
  lace_edging: {
    label: 'Lace edging',
    group: 'lace',
    style: 'lace',
    side: 'out',
    widthMm: 30,
    color: '#f5f0e6',
    note: 'Lace edging, sewn under the finished edge',
  },
  lace_insert: {
    label: 'Lace insert',
    group: 'lace',
    style: 'lace_insert',
    side: 'in',
    widthMm: 25,
    color: '#f5f0e6',
    note: 'Lace insertion, fabric cut away behind it',
  },
  scalloped_edge: {
    label: 'Scalloped lace edge',
    group: 'lace',
    style: 'scallop',
    side: 'out',
    widthMm: 15,
    color: '#f5f0e6',
    note: 'Scalloped lace edge',
  },
  picot: {
    label: 'Picot edge',
    group: 'lace',
    style: 'picot',
    side: 'out',
    widthMm: 4,
    color: '#f5f0e6',
    note: 'Picot edging',
  },
  piping: {
    label: 'Piping',
    group: 'piping',
    style: 'piping',
    side: 'on',
    widthMm: 3,
    color: '#1f2937',
    note: 'Corded piping, sewn into the seam',
    // Self-covered cord: the bias strip goes round the cord plus two seam allowances.
    strip: { widthFactor: 3.2, extraMm: 20, lengthFactor: 1, grain: 'bias', selfByDefault: false },
  },
  bias_binding: {
    label: 'Bias binding',
    group: 'piping',
    style: 'binding',
    side: 'on',
    widthMm: 10,
    color: '#1d4ed8',
    note: 'Bias binding, folded over the raw edge',
    // Double-fold binding: four times the finished width.
    strip: { widthFactor: 4, extraMm: 0, lengthFactor: 1, grain: 'bias', selfByDefault: false },
  },
  contrast_tape: {
    label: 'Contrast tape',
    group: 'piping',
    style: 'tape',
    side: 'in',
    widthMm: 15,
    color: '#dc2626',
    note: 'Woven tape, edge-stitched both sides',
  },
  braid: {
    label: 'Braid',
    group: 'braid',
    style: 'braid',
    side: 'in',
    widthMm: 12,
    color: '#b45309',
    note: 'Braid, stitched down the middle',
  },
  ric_rac: {
    label: 'Ric-rac',
    group: 'braid',
    style: 'ric_rac',
    side: 'in',
    widthMm: 8,
    color: '#db2777',
    note: 'Ric-rac, stitched down the middle',
  },
  ribbon: {
    label: 'Satin ribbon',
    group: 'braid',
    style: 'ribbon',
    side: 'in',
    widthMm: 12,
    color: '#be185d',
    note: 'Satin ribbon, edge-stitched both sides',
  },
  grosgrain: {
    label: 'Grosgrain ribbon',
    group: 'braid',
    style: 'grosgrain',
    side: 'in',
    widthMm: 15,
    color: '#111827',
    note: 'Grosgrain ribbon, edge-stitched both sides',
  },
  velvet_ribbon: {
    label: 'Velvet ribbon',
    group: 'braid',
    style: 'velvet',
    side: 'in',
    widthMm: 10,
    color: '#7f1d1d',
    note: 'Velvet ribbon, edge-stitched both sides',
  },
  ruffle: {
    label: 'Gathered ruffle',
    group: 'ruffle',
    style: 'ruffle',
    side: 'out',
    widthMm: 50,
    color: '#ffffff',
    note: 'Gathered ruffle; cut the strip about 2× the finished length',
    // Narrow hem (10 mm) + seam allowance (10 mm), gathered 2 : 1.
    strip: { widthFactor: 1, extraMm: 20, lengthFactor: 2, grain: 'straight', selfByDefault: true },
  },
  fringe: {
    label: 'Fringe',
    group: 'ruffle',
    style: 'fringe',
    side: 'out',
    widthMm: 60,
    color: '#a16207',
    note: 'Fringe on a header tape',
  },
  tassels: {
    label: 'Tassel trim',
    group: 'ruffle',
    style: 'tassel',
    side: 'out',
    widthMm: 40,
    color: '#7c3aed',
    note: 'Tassels on a header tape',
  },
  pom_pom: {
    label: 'Pom-pom trim',
    group: 'ruffle',
    style: 'pompom',
    side: 'out',
    widthMm: 15,
    color: '#f97316',
    note: 'Pom-poms on a header tape',
  },
  sequin_band: {
    label: 'Sequin / bead band',
    group: 'ruffle',
    style: 'sequin',
    side: 'in',
    widthMm: 10,
    color: '#d4af37',
    note: 'Sequin or bead band, hand-tacked',
  },
} as const satisfies Record<string, TrimInfo>;

export type TrimKind = keyof typeof TRIM_CATALOG;
export const TrimKinds = Object.keys(TRIM_CATALOG) as [TrimKind, ...TrimKind[]];
export const TRIM_GROUP_LABELS: Record<TrimGroup, string> = {
  lace: 'Lace & edging',
  piping: 'Piping & binding',
  braid: 'Braid & ribbon',
  ruffle: 'Ruffle, fringe & pom-pom',
};

export const trimInfo = (kind: TrimKind): TrimInfo => TRIM_CATALOG[kind];

export const TrimSources = ['bought', 'self'] as const;
export type TrimSource = (typeof TrimSources)[number];

const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .default('INR');

/**
 * A trim as a library entry (ADR-084, artifact `definition.trim`) and as bought on a design: what
 * it is, who sells it and what it costs. Prices are estimates for costing, never invoices.
 */
export const trimSpecSchema = z.object({
  kind: z.enum(Object.keys(TRIM_CATALOG) as [TrimKind, ...TrimKind[]]),
  widthMm: z.number().min(1).max(200),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  supplier: z.string().trim().max(120).default(''),
  article: z.string().trim().max(120).default(''),
  /** Price per metre (estimate), or null when unknown. */
  pricePerMetre: z.number().min(0).max(100_000).nullable().default(null),
  currency,
});
export type TrimSpec = z.infer<typeof trimSpecSchema>;
export type TrimSpecInput = z.input<typeof trimSpecSchema>;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const trimSchema = z.object({
  id: z.string().regex(/^tr_[a-z0-9]{6,24}$/),
  kind: z.enum(TrimKinds),
  pieceId: z.string().min(1).max(80),
  /**
   * The seam it runs along (the whole seam, following the piece when it changes), or null for a
   * trim along `points` (a line the designer drew).
   */
  edge: z.string().min(1).max(40).nullable().default(null),
  /** The line (piece mm); for a seam trim, the seam when it was attached. */
  points: z.array(pointSchema).min(2).max(1500),
  closed: z.boolean().default(false),
  /** A seam trim moved into the piece: this far from the seam (mm), along it (ADR-133). */
  offsetMm: z.number().min(0).max(1000).optional(),
  /** Finished width (mm). */
  widthMm: z.number().min(1).max(200),
  color: hex,
  /** Supplier, article or a description ("ivory cotton Cluny lace"). */
  name: z.string().trim().max(120).default(''),
  /**
   * Bought, or cut from the garment fabric (ADR-084; only kinds with a `strip`). Absent = the
   * kind's default.
   */
  source: z.enum(TrimSources).optional(),
  /** The library entry it came from (artifact revision, ADR-084). */
  artifactRevisionId: z.uuid().nullable().optional(),
  supplier: z.string().trim().max(120).optional(),
  article: z.string().trim().max(120).optional(),
  pricePerMetre: z.number().min(0).max(100_000).nullable().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  /** The design's material it is made of (ADR-133): then the material's metres and price count. */
  materialId: z.string().max(40).optional(),
  createdAt: z.string().max(40).optional(),
});
export type Trim = z.infer<typeof trimSchema>;
export type TrimInput = z.input<typeof trimSchema>;

export const trimsSchema = z
  .array(trimSchema)
  .max(200)
  .refine((t) => new Set(t.map((x) => x.id)).size === t.length, 'trim ids must be unique');

/** Bought or cut from fabric: the trim's own choice, else its kind's default. */
export function trimSource(t: Pick<Trim, 'kind' | 'source'>): TrimSource {
  const strip: TrimStrip | undefined = (TRIM_CATALOG[t.kind] as TrimInfo).strip;
  if (!strip) return 'bought';
  return t.source ?? (strip.selfByDefault ? 'self' : 'bought');
}

/** A new trim id (`tr_…`). */
export function newTrimId(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 12; i++)
    s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)];
  return `tr_${s}`;
}
