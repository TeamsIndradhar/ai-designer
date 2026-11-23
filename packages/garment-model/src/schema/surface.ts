import { z } from 'zod';

/**
 * Colours, prints and fabrics of a garment (ADR-079): what the garment looks like, separate from its
 * cut. Kept in the pattern spec per garment of a set — a base for the whole garment and overrides
 * per part (a white collar on a blue shirt, striped sleeves). Used by the garment flat, the tech
 * pack (text + the reference drawing for the AI images) and the "on a model" looks. A fabric or
 * print picture is an uploaded asset referenced by id (the design pins it like a source image).
 */

export const PrintKinds = [
  'solid',
  'stripes',
  'checks',
  'dots',
  'floral',
  'geometric',
  'animal',
  'camouflage',
  'custom',
] as const;
export type PrintKind = (typeof PrintKinds)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a #RRGGBB colour');

export const printSchema = z.object({
  kind: z.enum(PrintKinds),
  /** Second and third colours of the print (the base colour is the ground). */
  colors: z.array(hex).max(3).default([]),
  /** Repeat size (mm): stripe width, check size, dot spacing, motif size. */
  scaleMm: z.number().min(2).max(400).default(20),
  direction: z.enum(['vertical', 'horizontal', 'diagonal']).default('vertical'),
});
export type Print = z.infer<typeof printSchema>;

export const partSurfaceSchema = z.object({
  /** Ground colour. */
  color: hex.nullable().default(null),
  /** "Navy", "Pantone 19-4024 TCX" — what the colour is called. */
  colorName: z.string().trim().max(60).nullable().default(null),
  print: printSchema.nullable().default(null),
  /** Uploaded fabric / print picture (asset id). */
  fabricAssetId: z.string().trim().min(1).max(80).nullable().default(null),
  /** "Cotton poplin 120 gsm". */
  fabricName: z.string().trim().max(120).nullable().default(null),
  /** The design material this surface is made of (R5). */
  materialId: z.string().max(40).nullable().optional(),
});
export type PartSurface = z.infer<typeof partSurfaceSchema>;
export type PartSurfaceInput = z.input<typeof partSurfaceSchema>;

export const garmentSurfaceSchema = z.object({
  /** The whole garment. */
  base: partSurfaceSchema.nullable().default(null),
  /** Per part (`collar`, `sleeve`, `cuff`, `front`, `back`, `pocket`, …), over the base. */
  parts: z.record(z.string().regex(/^[a-z]{2,20}$/), partSurfaceSchema).default({}),
});
export type GarmentSurface = z.infer<typeof garmentSurfaceSchema>;

/** The surface of one part: its own, else the garment's, else nothing. */
export function surfaceOf(
  surfaces: Record<string, GarmentSurface> | undefined,
  garment: string,
  part: string | null,
): PartSurface | null {
  const g = surfaces?.[garment];
  if (!g) return null;
  return (part ? g.parts[part] : undefined) ?? g.base ?? null;
}

/** Asset ids the surfaces use (fabric / print pictures). */
export function surfaceAssetIds(surfaces: Record<string, GarmentSurface> | undefined): string[] {
  const ids = new Set<string>();
  for (const g of Object.values(surfaces ?? {}))
    for (const s of [g.base, ...Object.values(g.parts)])
      if (s?.fabricAssetId) ids.add(s.fabricAssetId);
  return [...ids];
}
