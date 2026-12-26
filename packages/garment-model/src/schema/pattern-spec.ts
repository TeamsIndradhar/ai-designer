import { z } from 'zod';

import { layersSchema } from './layers.js';
import { ornamentsSchema } from './ornaments.js';
import { recipeSchema } from './recipe.js';
import { garmentSurfaceSchema } from './surface.js';

/**
 * Pattern-first designs (ADR-058): the AI reads the style from a sketch; the pattern engine
 * (`@ai-designer/pattern-model` `draftPattern`) drafts the pieces from body measurements + style.
 * This spec is the editable input of that drafting — change a measurement or a style option and
 * the pieces are redrafted. All lengths are millimetres.
 */

/**
 * Garment families the engine drafts (ADR-061): dress (incl. kids' frocks), top (blouse, shirt,
 * T-shirt), skirt, trousers (incl. shorts), jumpsuit (incl. rompers: bodice + trousers joined at
 * the waist), jacket (shirt-jacket, blazer, hoodie, bomber, sweatshirt), dungarees (bib + straps).
 */
export const PatternFamilies = [
  'dress',
  'top',
  'skirt',
  'trousers',
  'jumpsuit',
  'jacket',
  'dungarees',
] as const;
export type PatternFamily = (typeof PatternFamilies)[number];

export const PatternAudiences = ['women', 'men', 'girls', 'boys'] as const;
export type PatternAudience = (typeof PatternAudiences)[number];

/** Body measurements the drafting uses (circumferences are full, lengths are on the body). */
export const BodyMeasurementKeys = [
  'height',
  'bust',
  'waist',
  'hip',
  'neck',
  'shoulder',
  'across_back',
  'back_length',
  'front_length',
  'bust_depth',
  'bust_span',
  'armhole_depth',
  'arm_length',
  'upper_arm',
  'wrist',
  'waist_to_hip',
  'waist_to_knee',
  'waist_to_floor',
  'crotch_depth',
  'thigh',
  'knee',
  'ankle',
] as const;
export type BodyMeasurementKey = (typeof BodyMeasurementKeys)[number];

export const bodyMeasurementsSchema = z.partialRecord(
  z.enum(BodyMeasurementKeys),
  z.number().finite().min(1).max(3000),
);
export type BodyMeasurements = Partial<Record<BodyMeasurementKey, number>>;

export const FitOptions = ['fitted', 'regular', 'relaxed', 'oversized'] as const;
/**
 * Necklines and top lines. G3 (ADR-105): `sweetheart` and `strapless` cut the bodice straight
 * across below the arms (strapless unless `straps`); `off_shoulder` runs across the upper arms;
 * `halter` ties at the neck with a low back; `high_neck` adds a stand-up band; `plunge` is a V to
 * near the waist; `keyhole` a round neck with a slit at centre front.
 */
export const NecklineOptions = [
  'round',
  'crew',
  'v_neck',
  'scoop',
  'square',
  'boat',
  'sweetheart',
  'strapless',
  'off_shoulder',
  'halter',
  'high_neck',
  'plunge',
  'keyhole',
  // G3 part 2: one_shoulder = whole front and back cut diagonally from one shoulder to under the
  // other arm (`shoulderSide`); cowl = deep scoop with a bias drape sewn into it.
  'one_shoulder',
  'cowl',
  // G4 (ADR-107), kurtas: round_slit = round neck with a faced slit at centre front; v_placket = a
  // shallow V that runs into a buttoned half placket.
  'round_slit',
  'v_placket',
] as const;
export const CollarOptions = ['none', 'peter_pan', 'shirt', 'mandarin', 'camp', 'notched'] as const;
export const SleeveLengthOptions = [
  'none',
  'cap',
  'short',
  'elbow',
  'three_quarter',
  'long',
] as const;
/** `two_piece` (G7): tailored top + under sleeve (blazers, overcoats). */
export const SleeveStyleOptions = [
  'fitted',
  'straight',
  'puff',
  'bishop',
  'flared',
  'two_piece',
  // G3: flutter = short circular frill; bell = wide from the elbow; cape = a draped panel from the
  // shoulder (no underarm seam).
  'flutter',
  'bell',
  'cape',
] as const;
export const CuffOptions = ['none', 'band', 'shirt'] as const;
export const ClosureOptions = [
  'none',
  'back_zip',
  'side_zip',
  'front_buttons',
  'fly_zip',
  'front_zip',
  'side_buttons',
  // G3 part 2: lace-up back (corsets): eyelets either side of centre back + a modesty panel.
  'lacing',
  // G4 (ADR-107): cholis — edge-to-edge opening at centre front or back, hooks and eyes.
  'front_hooks',
  'back_hooks',
] as const;
export const SkirtShapeOptions = [
  'straight',
  'pencil',
  'a_line',
  'flared',
  'gathered',
  'half_circle',
  'circle',
  'tiered',
  'pleated',
  // G3: six gores, fitted then flaring — from the hip (gored, ball gown) or lower (trumpet,
  // mermaid).
  'gored',
  'trumpet',
  'mermaid',
  'ball_gown',
  // G4 (ADR-107): kali skirt — `kalis` identical flared panels (lehenga, anarkali), the hem as wide
  // as `hemWidthMm` (the ghera).
  'kali',
] as const;
export const LengthOptions = [
  'crop',
  'hip',
  'tunic',
  'mini',
  'above_knee',
  'knee',
  'midi',
  'ankle',
  'floor',
  'shorts',
  'cropped',
  'full',
] as const;
/**
 * G4 (ADR-107): `kurta` = a long tunic drafted like a dress without a waist seam (straight / A-line /
 * flared from `skirt`), or with a waist seam and kali panels (anarkali, `skirt: 'kali'`); `choli` =
 * a short fitted blouse ending under the bust.
 */
export const TopTypeOptions = ['blouse', 'shirt', 'tshirt', 'kurta', 'choli'] as const;
/** `harem` (G7): dropped crotch, full leg gathered into an ankle band; `extra_wide`: palazzo-wide. */
export const LegShapeOptions = [
  'straight',
  'slim',
  'wide',
  'tapered',
  'harem',
  'extra_wide',
  // G4 part 2 (ADR-108): churidar = slim, bias, extra length ruched at the ankle; salwar = very
  // full, low crotch, gathered into a wide ankle band; sharara = flaring hugely from the knee;
  // gharara = cut at the knee, a gathered flare joined there; dhoti = deep crotch, pleated front,
  // tapering to the ankle. (Palazzo = extra_wide.)
  'churidar',
  'salwar',
  'sharara',
  'gharara',
  'dhoti',
] as const;
/** Tops/jackets: chest (patch) or kangaroo; bottoms and dresses: front/side pockets. */
/** `welt` (G7): jet/welt hip pockets on tailored jackets, waistcoats and coats. */
export const PocketOptions = [
  'none',
  'patch',
  'side_seam',
  'slant',
  'scoop',
  'kangaroo',
  'welt',
] as const;
export const BackPocketOptions = ['none', 'patch', 'welt'] as const;
export const WaistbandTypeOptions = ['fitted', 'elastic', 'drawstring', 'elastic_back'] as const;
export const PleatOptions = ['none', 'single', 'double'] as const;
export const PlacketOptions = ['grown_on', 'separate', 'hidden'] as const;
/** `pointed` (G7): waistcoat points — the front hem drops to a point at centre front. */
export const HemShapeOptions = ['auto', 'straight', 'curved', 'pointed'] as const;
export const JacketTypeOptions = [
  'shirt_jacket',
  'blazer',
  'hoodie',
  'bomber',
  'sweatshirt',
  'waistcoat',
  'overcoat',
  // G4 part 2 (ADR-108): sherwani / achkan = long coat below the knee, mandarin collar, side slits;
  // bandhgala = hip-length closed-neck jacket; nehru = sleeveless, mandarin collar (a waistcoat).
  'sherwani',
  'bandhgala',
  'nehru',
] as const;
/** Lapel shape of a lapel collar (`collar: 'notched'`, G7). */
export const LapelOptions = ['notched', 'peak', 'shawl'] as const;
export const BreastedOptions = ['single', 'double'] as const;
/** G3: straps for strapless / sweetheart top lines. */
export const StrapOptions = ['none', 'spaghetti', 'wide'] as const;
/** G3: where a dress bodice meets the skirt. `basque` = a V dipping at centre front. */
export const WaistPositionOptions = ['natural', 'empire', 'dropped', 'basque'] as const;
export const HemLineOptions = ['level', 'high_low'] as const;
export const TrainOptions = ['none', 'sweep', 'court', 'chapel'] as const;
export const SlitOptions = ['none', 'side', 'front', 'back'] as const;
/**
 * G3 part 2: how the bodice is shaped — darts, princess seams from the shoulder or the armhole,
 * or a corset (princess panels front and back, boning in every seam, lined).
 */
export const BodiceSeamOptions = [
  'darts',
  'princess_shoulder',
  'princess_armhole',
  'corset',
] as const;
/** G3 part 2: how the sleeve joins — set-in, raglan (seam from neck to underarm), kimono (cut in one). */
export const SleeveCutOptions = ['set_in', 'raglan', 'kimono'] as const;
export const ShoulderSideOptions = ['left', 'right'] as const;
export const RuffleOptions = ['hem', 'neckline', 'sleeve'] as const;
/** G4: choli backs — standard, a deep U back, or open with ties (dori) at the back. */
export const BackStyleOptions = ['standard', 'deep', 'tie_back'] as const;

export const patternStyleSchema = z.object({
  fit: z.enum(FitOptions).default('regular'),
  /** top only: blouse (woven, darts optional) · shirt (collar, yoke, cuffs) · tshirt (knit). */
  topType: z.enum(TopTypeOptions).default('blouse'),
  neckline: z.enum(NecklineOptions).default('round'),
  /** Override the neckline depth / width (front, from the neck point); null = style default. */
  neckDepthMm: z.number().min(0).max(600).nullable().default(null),
  neckWidthMm: z.number().min(20).max(300).nullable().default(null),
  collar: z.enum(CollarOptions).default('none'),
  sleeve: z.enum(SleeveLengthOptions).default('short'),
  sleeveStyle: z.enum(SleeveStyleOptions).default('straight'),
  /** Finished sleeve length from the shoulder point; null = from the sleeve length option. */
  sleeveLengthMm: z.number().min(20).max(1200).nullable().default(null),
  cuff: z.enum(CuffOptions).default('none'),
  closure: z.enum(ClosureOptions).default('none'),
  /** dress only: bodice and skirt joined at the waist (false = one-piece shift/sheath). */
  waistSeam: z.boolean().default(true),
  skirt: z.enum(SkirtShapeOptions).default('a_line'),
  length: z.enum(LengthOptions).default('knee'),
  /** Finished length (tops: from the neck point · skirts/dress skirts: from the waist · trousers:
   * outseam from the waist); null = from the length option. */
  lengthMm: z.number().min(50).max(2000).nullable().default(null),
  darts: z.boolean().default(true),
  pockets: z.enum(PocketOptions).default('none'),
  yoke: z.boolean().default(false),
  leg: z.enum(LegShapeOptions).default('straight'),
  waistband: z.boolean().default(true),
  /** Bottoms: waistband construction (`waistband` false = faced waist, no band). */
  waistbandType: z.enum(WaistbandTypeOptions).default('fitted'),
  /** Bottoms: number of belt loops (0 = none). */
  beltLoops: z.number().int().min(0).max(10).default(0),
  /** Chest pockets on tops/jackets (1 or 2) when `pockets` is patch. */
  pocketCount: z.number().int().min(1).max(2).default(1),
  /** Bottoms: back pockets and how many (1 or 2). */
  backPockets: z.enum(BackPocketOptions).default('none'),
  backPocketCount: z.number().int().min(1).max(2).default(2),
  /** Trousers/shorts: cargo pockets on the outseam. */
  cargoPockets: z.boolean().default(false),
  /** Trousers: front pleats at the waist. */
  pleats: z.enum(PleatOptions).default('none'),
  /** Trousers: turned-up hem (turn-ups). */
  turnUps: z.boolean().default(false),
  /** Button fronts: grown-on facing, separate button placket, or hidden (fly) placket. */
  placket: z.enum(PlacketOptions).default('grown_on'),
  /** Tops/jackets: straight or curved (shirt-tail) hem; auto = curved for shirts. */
  hemShape: z.enum(HemShapeOptions).default('auto'),
  /** Shirts: box pleat at the centre back (under the yoke). */
  backPleat: z.boolean().default(false),
  /** Jackets: which kind (sets defaults for ease, collar and finishes). */
  jacketType: z.enum(JacketTypeOptions).default('shirt_jacket'),
  hood: z.boolean().default(false),
  lining: z.boolean().default(false),
  /** Knit rib bands at the hem and cuffs (hoodies, sweatshirts, bombers). */
  ribbing: z.boolean().default(false),
  /** Tiered skirts: number of tiers. */
  tiers: z.number().int().min(2).max(5).default(3),
  ruffles: z.array(z.enum(RuffleOptions)).max(3).default([]),
  /** Tops: a flared peplum below the waist. */
  peplum: z.boolean().default(false),
  /** Dresses, skirts and tops: a wrap front that ties. */
  wrap: z.boolean().default(false),
  /** Gathered skirts and puff sleeves: fabric width ÷ finished width. */
  gatherRatio: z.number().min(1).max(4).default(1.8),
  buttons: z.number().int().min(0).max(20).nullable().default(null),
  // G7 (ADR-104). Optional so specs saved before them keep their content hash; absent = the first
  // option (notched, single-breasted, no back belt, no side adjusters).
  /** Lapel collars (`collar: 'notched'`): notched, peak or shawl lapel. */
  lapel: z.enum(LapelOptions).optional(),
  /** Button fronts on jackets, waistcoats and coats: single- or double-breasted. */
  breasted: z.enum(BreastedOptions).optional(),
  /** Waistcoats: adjustable belt across the back waist. */
  backBelt: z.boolean().optional(),
  /** Tailored trousers: side adjusters (tab + buckle) at the waistband instead of belt loops. */
  sideAdjusters: z.boolean().optional(),
  // G3 (ADR-105), optional like G7: absent = none / natural / level.
  /** Strapless and sweetheart top lines: none, spaghetti or wide straps. */
  straps: z.enum(StrapOptions).optional(),
  /** Dresses with a waist seam: natural, empire (under the bust), dropped (hip) or basque (V). */
  waistPosition: z.enum(WaistPositionOptions).optional(),
  /** Skirts and dresses: level hem or high-low (short front, long back). */
  hemLine: z.enum(HemLineOptions).optional(),
  /** Skirts and dresses: a train at the back (sweep 30 cm, court 60 cm, chapel 110 cm). */
  train: z.enum(TrainOptions).optional(),
  /** Skirts and dresses: a slit at the side, front or back, and how high it opens above the hem. */
  slit: z.enum(SlitOptions).optional(),
  slitHeightMm: z.number().min(50).max(1200).nullable().optional(),
  // G3 part 2 (ADR-106), optional: absent = darts, set-in, left.
  /** Bodice shaping: darts, princess seams (shoulder / armhole) or a boned corset. */
  bodiceSeams: z.enum(BodiceSeamOptions).optional(),
  /** Sleeve construction: set-in, raglan or kimono. */
  sleeveCut: z.enum(SleeveCutOptions).optional(),
  /** One-shoulder top line: the wearer's shoulder that is covered. */
  shoulderSide: z.enum(ShoulderSideOptions).optional(),
  // G4 part 1 (ADR-107), optional: absent = 12 kalis, ghera from the length, no can-can,
  // standard back, no cups.
  /** Kali skirts: number of panels (even, 4–48). */
  kalis: z.number().int().min(4).max(48).multipleOf(2).optional(),
  /** Kali skirts: finished hem circumference (the ghera), mm; null = from the length. */
  hemWidthMm: z.number().min(600).max(20000).nullable().optional(),
  /** Lehengas and anarkalis: a can-can (net) underskirt sewn into the waist. */
  canCan: z.boolean().optional(),
  /** Cholis: standard back, deep U back, or open back with ties. */
  backStyle: z.enum(BackStyleOptions).optional(),
  /** Cholis: sewn-in bust cups (padding). */
  cups: z.boolean().optional(),
  /** G6 (ADR-112): layers over / under the shell — underskirt, overskirt, cape (optional). */
  layers: layersSchema.optional(),
  /** G6 part 2 (ADR-113): bows, rosettes, flowers, petals sewn on the garment (optional). */
  ornaments: ornamentsSchema.optional(),
  /** G5 (ADR-109): style recipe — ordered steps applied to the drafted pieces (optional). */
  recipe: recipeSchema.optional(),
});
export type PatternStyle = z.infer<typeof patternStyleSchema>;
export type PatternStyleInput = z.input<typeof patternStyleSchema>;

/**
 * The garment the designer named (`frock`, `gown`, `jeans`…, ADR-124), more exact than the drafting
 * family; the list is `GARMENT_TYPES` in `@ai-designer/pattern-model`. Optional: older specs lack it.
 */
export const garmentTypeKeySchema = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/);

/** Another garment of a co-ord set (shirt + shorts…): same wearer and measurements, own style. */
export const setGarmentSchema = z.object({
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,23}$/)
    .refine((k) => k !== 'main', 'reserved'),
  family: z.enum(PatternFamilies),
  garmentType: garmentTypeKeySchema.optional(),
  style: patternStyleSchema.default(patternStyleSchema.parse({})),
});
export type SetGarment = z.infer<typeof setGarmentSchema>;

/**
 * G4 part 2 (ADR-108): textiles worn with a garment but not cut from a pattern — a dupatta (stole)
 * or a saree: bought or woven to size, listed in the bill of materials.
 */
export const TextileKinds = ['dupatta', 'saree'] as const;
export const TextileFinishes = ['none', 'rolled', 'tassels', 'lace', 'fringe'] as const;
export const textileItemSchema = z.object({
  kind: z.enum(TextileKinds),
  /** Finished length and width (mm); null = the usual size for the kind and wearer. */
  lengthMm: z.number().min(300).max(9000).nullable().default(null),
  widthMm: z.number().min(200).max(1600).nullable().default(null),
  /** A woven or sewn-on border along both long edges (mm wide; 0 = none). */
  borderMm: z.number().min(0).max(400).default(0),
  /** How the ends (and edges) are finished. */
  finish: z.enum(TextileFinishes).default('rolled'),
});
export type TextileItem = z.infer<typeof textileItemSchema>;

/**
 * Size standards (ADR-067). `intl` = letter sizes (XS–3XL) and ages for kids; `uk`, `us`, `eu` =
 * the national size labels; `custom` = an organization size chart, copied into the spec so a
 * revision never changes when the chart is edited later.
 */
/** `in` (G4, ADR-107): Indian sizes — women by bust in inches (28–44), men by chest (36–48),
 * children by age; provisional until the owner names the body survey to take them from. */
export const SizeSystems = ['intl', 'uk', 'us', 'eu', 'custom', 'in'] as const;
export const sizeSystemSchema = z.enum(SizeSystems);
export type SizeSystem = z.infer<typeof sizeSystemSchema>;

export const customSizeChartSchema = z.object({
  /** Id of the organization chart it was copied from. */
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  audience: z.enum(PatternAudiences),
  /** A dress form (one dummy, one size, ADR-080); absent = a size chart. */
  kind: z.enum(['chart', 'dress_form']).optional(),
  sizes: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(20),
        /** Body measurements of the size (mm); missing ones follow the standard body chart. */
        body: bodyMeasurementsSchema.default({}),
      }),
    )
    .min(1)
    .max(40)
    .refine((s) => new Set(s.map((x) => x.label)).size === s.length, 'size labels must be unique'),
});
export type CustomSizeChart = z.infer<typeof customSizeChartSchema>;

/**
 * Loose (ADR-081): fields this build does not know yet are kept, not dropped — a server still
 * running an older build must not silently erase what a newer editor sends (colours were lost so).
 */
export const patternSpecSchema = z.looseObject({
  version: z.literal(1).default(1),
  family: z.enum(PatternFamilies),
  garmentType: garmentTypeKeySchema.optional(),
  audience: z.enum(PatternAudiences),
  /** Size chart entry the measurements started from, e.g. `M`, `UK 12` → `12`, `6y`. */
  size: z.string().trim().min(1).max(20),
  /** The standard `size` belongs to (ADR-067); specs before it are `intl`. */
  sizeSystem: sizeSystemSchema.default('intl'),
  /** The organization size chart, when `sizeSystem` is `custom`. */
  customChart: customSizeChartSchema.optional(),
  body: bodyMeasurementsSchema.default({}),
  style: patternStyleSchema.default(patternStyleSchema.parse({})),
  /** Extra ease added to the body (mm, full circumference); null = from the fit. */
  ease: z
    .object({
      bust: z.number().min(-100).max(600).nullable().default(null),
      waist: z.number().min(-100).max(600).nullable().default(null),
      hip: z.number().min(-100).max(600).nullable().default(null),
    })
    .default({ bust: null, waist: null, hip: null }),
  seamAllowanceMm: z.number().min(0).max(50).default(10),
  hemAllowanceMm: z.number().min(0).max(100).default(30),
  /**
   * Co-ord sets (ADR-061): the other garments drafted with the same body. `family`/`style` above
   * are the first garment (key `main`).
   */
  garments: z
    .array(setGarmentSchema)
    .max(3)
    .default([])
    .refine((g) => new Set(g.map((x) => x.key)).size === g.length, 'garment keys must be unique'),
  /** Colours, prints and fabrics per garment key (`main`, `trousers`, …) (ADR-079). */
  /** (Optional so specs saved before it keep their content hash.) */
  surface: z.record(z.string().max(24), garmentSurfaceSchema).optional(),
  /** G4 part 2: dupattas and sarees worn with the garments (optional, keeps older hashes). */
  textiles: z.array(textileItemSchema).max(3).optional(),
});
export type PatternSpec = z.infer<typeof patternSpecSchema>;
export type PatternSpecInput = z.input<typeof patternSpecSchema>;

/** Every garment of a spec, the first one keyed `main` (one entry unless it is a co-ord set). */
export function garmentsOf(spec: PatternSpec): SetGarment[] {
  return [
    {
      key: 'main',
      family: spec.family,
      ...(spec.garmentType ? { garmentType: spec.garmentType } : {}),
      style: spec.style,
    } as SetGarment,
    ...spec.garments,
  ];
}

/** The spec of one garment of a set (shared wearer, size, body and allowances; no `garments`). */
export function garmentSpec(spec: PatternSpec, key: string): PatternSpec {
  // The garment's own colours become the single garment's `main` surface.
  const own = spec.surface?.[key];
  const { surface: _all, ...rest } = spec;
  const surface = own ? { surface: { main: own } } : {};
  if (key === 'main') return { ...rest, garments: [], ...surface };
  const g = spec.garments.find((x) => x.key === key);
  if (!g) throw new Error(`No garment ${key} in the spec`);
  const { garmentType: _main, ...shared } = rest;
  return {
    ...shared,
    family: g.family,
    ...(g.garmentType ? { garmentType: g.garmentType } : {}),
    style: g.style,
    garments: [],
    ...surface,
  };
}
