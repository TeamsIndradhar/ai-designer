import { z } from 'zod';

/**
 * Materials of a design (owner request R5, ADR-097): the fabrics, buttons, zips, labels, threads,
 * interfacings and trims it is made of — one place for the look preview, the bill of materials and
 * the cutting layout per fabric. A fabric chosen for a part is also written into the part's surface
 * (`materialId`, picture, name, colour), which the flats and looks already use.
 */

export const MaterialTypes = [
  'fabric',
  'button',
  'zip',
  'label',
  'thread',
  'interfacing',
  'trim',
  'other',
] as const;
export type MaterialType = (typeof MaterialTypes)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a #RRGGBB colour');

export const materialSchema = z.object({
  id: z.string().regex(/^mtl_[a-z0-9]{6,24}$/),
  type: z.enum(MaterialTypes),
  name: z.string().trim().min(1).max(120),
  /** Pictures (uploaded asset ids); the first one is shown and sent to the AI. */
  assetIds: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  color: hex.nullable().default(null),
  colorName: z.string().trim().max(60).nullable().default(null),
  supplier: z.string().trim().max(120).nullable().default(null),
  article: z.string().trim().max(80).nullable().default(null),
  /** Price per unit (metre for fabric and trims, piece otherwise). */
  price: z.number().min(0).max(1_000_000).nullable().default(null),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable().default(null),
  /** Fabrics: "100% cotton". */
  composition: z.string().trim().max(120).nullable().default(null),
  /** Fabrics: usable width (cm). */
  widthCm: z.number().min(10).max(400).nullable().default(null),
  /** Buttons: diameter (mm); zips: length (cm) — free text keeps it simple. */
  size: z.string().trim().max(40).nullable().default(null),
  note: z.string().trim().max(300).nullable().default(null),
});
export type Material = z.infer<typeof materialSchema>;
export type MaterialInput = z.input<typeof materialSchema>;

export const materialsSchema = z
  .array(materialSchema)
  .max(100)
  .refine((m) => new Set(m.map((x) => x.id)).size === m.length, 'material ids must be unique');

export const LookModels = ['female', 'male', 'girl', 'boy'] as const;
export type LookModel = (typeof LookModels)[number];

/** What the look preview (and the tech pack) uses: the model and the closures. */
export const materialChoiceSchema = z.object({
  model: z.enum(LookModels).nullable().default(null),
  buttons: z.string().max(40).nullable().default(null),
  zip: z.string().max(40).nullable().default(null),
});
export type MaterialChoice = z.infer<typeof materialChoiceSchema>;

/** A new material id (`mtl_…`). */
export function newMaterialId(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 12; i++)
    s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)];
  return `mtl_${s}`;
}

/** The model a design's audience suggests (women → female, men → male, girls / boys → child). */
export function modelForAudience(audience: string | null | undefined): LookModel {
  if (audience === 'men') return 'male';
  if (audience === 'girls') return 'girl';
  if (audience === 'boys') return 'boy';
  return 'female';
}

/** Asset ids the materials use (their pictures). */
export const materialAssetIds = (materials: readonly Material[] | undefined): string[] => [
  ...new Set((materials ?? []).flatMap((m) => m.assetIds)),
];
