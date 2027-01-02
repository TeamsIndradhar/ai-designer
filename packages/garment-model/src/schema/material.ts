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
  /** What is put on with the Markings tools has a class (ADR-134, `ACCESSORY_CLASSES` or own). */
  accessory: z.string().trim().min(1).max(40).optional(),
  /** Pictures (uploaded asset ids); the first one is shown and sent to the AI. */
  assetIds: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  color: hex.nullable().default(null),
  colorName: z.string().trim().max(60).nullable().default(null),
  supplier: z.string().trim().max(120).nullable().default(null),
  article: z.string().trim().max(80).nullable().default(null),
  /** Price per unit (metre for fabric and trims, piece otherwise). */
  price: z.number().min(0).max(1_000_000).nullable().default(null),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .default(null),
  /** Fabrics: "100% cotton". */
  composition: z.string().trim().max(120).nullable().default(null),
  /** Fabrics: usable width (cm). */
  widthCm: z.number().min(10).max(400).nullable().default(null),
  /** Buttons: diameter (mm); zips: length (cm) — free text keeps it simple. */
  size: z.string().trim().max(40).nullable().default(null),
  note: z.string().trim().max(300).nullable().default(null),
  /**
   * Parts the material goes on (`main:front`, `main:sleeve`…, ADR-125); absent = the whole garment.
   * Fabrics are put on parts through the part surfaces instead.
   */
  parts: z.array(z.string().max(60)).max(40).optional(),
  /**
   * How many (or how many metres) one garment needs, typed by the designer (ADR-128). Absent: the
   * sum of `partQuantities`, else what the pattern says (button marks, zips).
   */
  quantity: z.number().min(0).max(100_000).nullable().optional(),
  /** Per part of `parts`: 6 on the front, 2 on the sleeves. */
  partQuantities: z.record(z.string().max(60), z.number().min(0).max(100_000)).optional(),
});
export type Material = z.infer<typeof materialSchema>;
export type MaterialInput = z.input<typeof materialSchema>;

export const materialsSchema = z
  .array(materialSchema)
  .max(100)
  .refine((m) => new Set(m.map((x) => x.id)).size === m.length, 'material ids must be unique');

export const LookModels = ['female', 'male', 'girl', 'boy'] as const;
export type LookModel = (typeof LookModels)[number];

/**
 * The design's configuration (R5; Configuration tab, owner request S5): what the look preview and
 * the tech pack use — the model, the closures (material ids) and the zip's length, other
 * specifications in words, and how many garments of each size are produced (the tech pack's
 * costing; its extra sizes are the sizes with a quantity).
 */
const cost = z.number().min(0).max(10_000_000).nullable().optional();

/** What a reference of the production order shows: the whole garment, or one kind of material. */
export const ReferenceKinds = ['garment', ...MaterialTypes] as const;
export type ReferenceKind = (typeof ReferenceKinds)[number];

/**
 * A reference that came with the production order (ADR-133): "we want something like this". It is
 * never a material: nothing is counted, priced, bought or printed from it. The material chosen for
 * it later is only remembered (`materialId`), so both can be shown side by side.
 */
export const orderReferenceSchema = z.object({
  id: z.string().regex(/^ref_[a-z0-9]{6,24}$/),
  kind: z.enum(ReferenceKinds),
  name: z.string().trim().max(120).default(''),
  note: z.string().trim().max(500).nullable().default(null),
  /** Pictures (uploaded asset ids). */
  assetIds: z.array(z.string().trim().min(1).max(80)).max(6).default([]),
  /** The material chosen from it. */
  materialId: z.string().max(40).nullable().optional(),
});
export type OrderReference = z.infer<typeof orderReferenceSchema>;

/**
 * The production order (ADR-126): what the factory needs besides the quantities per size
 * (`production`). Costs are per garment, in the design's currency; percentages are added on top.
 */
export const productionOrderSchema = z.object({
  orderNo: z.string().trim().max(60).nullable().optional(),
  buyer: z.string().trim().max(120).nullable().optional(),
  factory: z.string().trim().max(120).nullable().optional(),
  /** `YYYY-MM-DD`. */
  orderDate: z.iso.date().nullable().optional(),
  deliveryDate: z.iso.date().nullable().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .optional(),
  cutting: cost,
  stitching: cost,
  finishing: cost,
  packing: cost,
  other: cost,
  /** More costs per garment with their own names: embroidery, printing, transport… (ADR-128). */
  extra: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        amount: z.number().min(0).max(10_000_000),
      }),
    )
    .max(20)
    .optional(),
  /** Extra material bought for cutting loss and defects. */
  wastagePct: z.number().min(0).max(100).nullable().optional(),
  overheadPct: z.number().min(0).max(1000).nullable().optional(),
  marginPct: z.number().min(0).max(1000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  /** What the customer sent along to show what they want (ADR-133). */
  references: z.array(orderReferenceSchema).max(40).optional(),
});
export type ProductionOrder = z.infer<typeof productionOrderSchema>;

/** The currency used when none is set (owner request, 2026-12-22). */
export const DEFAULT_CURRENCY = 'INR';

/** The verified column's name when the designer gave it none (ADR-131). */
export const DEFAULT_VERIFIED_NAME = 'Verified by master';

/**
 * Quantities checked by a person (ADR-131). The system works out what one garment needs from the
 * patterns; a master who knows better enters the real amount here. The patterns and the
 * measurements never change; the bill of materials, the order, the costing and the tech pack use the
 * verified amount wherever there is one. Rows are keyed as the bill of materials keys them (a material
 * id, `role:lining`, `trim:…`).
 */
export const verifiedBomSchema = z.object({
  /** The column's name, chosen by the designer. */
  columnName: z.string().trim().max(40).nullable().optional(),
  verifiedBy: z.string().trim().max(80).nullable().optional(),
  rows: z
    .record(
      z.string().max(300),
      z.object({
        /** Size → amount for one garment; sizes left out follow the ones entered. */
        perSize: z.record(z.string().max(20), z.number().min(0).max(100_000)).default({}),
        /** Quality or any remark. */
        note: z.string().trim().max(200).nullable().optional(),
      }),
    )
    .default({}),
});
export type VerifiedBom = z.infer<typeof verifiedBomSchema>;

/** How the materials are shared out over purchase orders (ADR-133). */
export const PurchaseSplits = ['all', 'type', 'supplier', 'own'] as const;
export type PurchaseSplit = (typeof PurchaseSplits)[number];

const line = (max: number) => z.string().trim().max(max).nullable().optional();
const pct = z.number().min(0).max(100).nullable().optional();

/** What one purchase order says besides its lines. */
export const purchaseHeadSchema = z.object({
  number: line(60),
  /** `YYYY-MM-DD`. */
  date: z.iso.date().nullable().optional(),
  requiredBy: z.iso.date().nullable().optional(),
  /** Who buys it. */
  buyer: line(120),
  supplier: line(120),
  supplierContact: line(120),
  supplierPhone: line(60),
  supplierEmail: line(160),
  supplierAddress: line(500),
  supplierTaxId: line(60),
  paymentTerms: line(200),
  deliveryTerms: line(200),
  discountPct: pct,
  taxPct: pct,
  freight: cost,
  notes: line(1000),
});
export type PurchaseHead = z.infer<typeof purchaseHeadSchema>;

/**
 * Purchase orders (ADR-133): what to buy, from whom, by whom. The lines come from the bill of
 * materials; only what a person changed is kept. Rows are keyed as the bill of materials keys them.
 */
export const purchaseSchema = z.object({
  split: z.enum(PurchaseSplits).default('all'),
  /** The same on every order. */
  billTo: line(500),
  shipTo: line(500),
  taxId: line(60),
  /** Order (group) key → its head. */
  heads: z.record(z.string().max(160), purchaseHeadSchema).default({}),
  lines: z
    .record(
      z.string().max(300),
      z.object({
        qty: z.number().min(0).max(100_000_000).nullable().optional(),
        rate: z.number().min(0).max(1_000_000).nullable().optional(),
        /** Not bought (already in stock). */
        skip: z.boolean().optional(),
        /** The order it goes on when the split is the person's own. */
        group: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .default({}),
});
export type Purchase = z.infer<typeof purchaseSchema>;

export const materialChoiceSchema = z.object({
  model: z.enum(LookModels).nullable().default(null),
  buttons: z.string().max(40).nullable().default(null),
  zip: z.string().max(40).nullable().default(null),
  zipLengthCm: z.number().min(1).max(250).nullable().default(null),
  notes: z.string().trim().max(1000).nullable().default(null),
  /** Size label → garments to produce. */
  production: z.record(z.string().max(20), z.number().int().min(0).max(10_000_000)).default({}),
  /** Labels, thread, interfacing, trims… used in this garment (ids); absent / null = all of them. */
  extras: z.array(z.string().max(40)).max(100).nullable().optional(),
  /** Preview look: on a model or a line sketch, and the views to draw. */
  lookStyle: z.enum(['model', 'sketch']).nullable().optional(),
  lookViews: z.array(z.string().max(20)).max(8).nullable().optional(),
  /** AI provider for the look and the garment details (null = the organization default). */
  provider: z.string().max(20).nullable().optional(),
  /** Tech pack: the sizes besides the base (null = the sizes with a production quantity). */
  techpackSizes: z.array(z.string().max(20)).max(30).nullable().optional(),
  cover: z.enum(['look', 'flat']).nullable().optional(),
  cuttingLayout: z.boolean().nullable().optional(),
  /** The production order (ADR-126). */
  order: productionOrderSchema.nullable().optional(),
  /** Quantities verified by a person (ADR-131). */
  bom: verifiedBomSchema.nullable().optional(),
  /** Purchase orders (ADR-133). */
  purchase: purchaseSchema.nullable().optional(),
});
export type MaterialChoice = z.infer<typeof materialChoiceSchema>;

/** A new material id (`mtl_…`). */
export function newMaterialId(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 12; i++)
    s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)];
  return `mtl_${s}`;
}

/** A new order reference id (`ref_…`). */
export const newReferenceId = (random: () => number = Math.random): string =>
  newMaterialId(random).replace('mtl_', 'ref_');

/** Asset ids of the pictures that came with the production order. */
export const referenceAssetIds = (choice: MaterialChoice | null | undefined): string[] => [
  ...new Set((choice?.order?.references ?? []).flatMap((r) => r.assetIds)),
];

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
