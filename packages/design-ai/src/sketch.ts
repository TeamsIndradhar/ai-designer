import type { AiImageInput, AiProvider, AiUsage } from '@ai-designer/ai';
import {
  BackPocketOptions,
  BackStyleOptions,
  BodiceSeamOptions,
  BreastedOptions,
  HemLineOptions,
  ShoulderSideOptions,
  SleeveCutOptions,
  SlitOptions,
  StrapOptions,
  TrainOptions,
  WaistPositionOptions,
  ClosureOptions,
  CollarOptions,
  CuffOptions,
  FitOptions,
  HemShapeOptions,
  JacketTypeOptions,
  LapelOptions,
  LegShapeOptions,
  LengthOptions,
  NecklineOptions,
  type PatternAudience,
  type PatternFamily,
  type PatternSpec,
  patternSpecSchema,
  type PatternStyleInput,
  type RecipeStep,
  recipeStepSchema,
  PlacketOptions,
  PleatOptions,
  PocketOptions,
  RuffleOptions,
  SkirtShapeOptions,
  SleeveLengthOptions,
  SleeveStyleOptions,
  TopTypeOptions,
  WaistbandTypeOptions,
} from '@ai-designer/garment-model';
import {
  DEFAULT_SIZE,
  defaultStyle,
  indianDefaults,
  jacketDefaults,
  kidsSizeForAge,
  measurementsFor,
  sizesFor,
} from '@ai-designer/pattern-model';
import { z } from 'zod';

/**
 * Component 1 (ADR-058, two passes since ADR-061): read a garment sketch the way a pattern maker
 * would. **Pass 1 — classify**: who wears it (male/female, adult/child, age), which body sections it
 * covers, and every separate garment drawn (a shirt and shorts are two garments of one set), each
 * with its type. **Pass 2 — checklist**: for each garment, the questions that matter for its type
 * (shorts: waistband, belt loops, fly, front/back pockets, pleats, turn-ups…) answered from the
 * allowed values the pattern engine drafts. The model never draws geometry: `draftPattern` drafts
 * every piece from a size chart, so dimensions are exact and editable.
 */

// ── tolerant parsing helpers ─────────────────────────────────────────────────

const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

const lenient = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.string(), z.null()])
    .transform((s) => (s === null ? null : slug(s)))
    .transform((s) =>
      s !== null && (values as readonly string[]).includes(s) ? (s as T[number]) : null,
    )
    .catch(null)
    .default(null);

const bool = z
  .union([z.boolean(), z.string(), z.null()])
  .transform((v) =>
    typeof v === 'string'
      ? /^(yes|true|y)$/i.test(v.trim())
        ? true
        : /^(no|false|n|none)$/i.test(v.trim())
          ? false
          : null
      : v,
  )
  .catch(null)
  .default(null);
const count = (max: number) =>
  z.coerce.number().int().min(0).max(max).nullable().catch(null).default(null);
const ratio = z.coerce.number().min(0.05).max(10).nullable().catch(null).default(null);

/** Garment types the classifier may name (mapped to a family + starting style below). */
export const SKETCH_GARMENT_TYPES = [
  'shirt',
  't_shirt',
  'polo',
  'blouse',
  'top',
  'tank_top',
  'hoodie',
  'sweatshirt',
  'jacket',
  'shirt_jacket',
  'blazer',
  'bomber',
  'coat',
  'waistcoat',
  'overcoat',
  'dress',
  'frock',
  'gown',
  'jumpsuit',
  'romper',
  'dungarees',
  'shortalls',
  'skirt',
  'trousers',
  'jeans',
  'chinos',
  'joggers',
  'leggings',
  'shorts',
  'harem_pants',
  // G4 (ADR-107): Indian garments.
  'kurta',
  'anarkali',
  'choli',
  'lehenga',
  // G4 part 2 (ADR-108): Indian bottoms and men's jackets; dupatta and saree are textiles (taken
  // out of the garments into `textiles`).
  'churidar',
  'salwar',
  'palazzo',
  'sharara',
  'gharara',
  'dhoti',
  'sherwani',
  'bandhgala',
  'nehru_jacket',
  'dupatta',
  'saree',
] as const;
export type SketchGarmentType = (typeof SKETCH_GARMENT_TYPES)[number];

const ALIASES: Record<string, SketchGarmentType> = {
  pants: 'trousers',
  pant: 'trousers',
  half_pant: 'shorts',
  half_pants: 'shorts',
  bermuda: 'shorts',
  bermudas: 'shorts',
  tee: 't_shirt',
  tshirt: 't_shirt',
  overalls: 'dungarees',
  playsuit: 'romper',
  frock_dress: 'frock',
  sweatpants: 'joggers',
  track_pants: 'joggers',
  cardigan: 'jacket',
  vest: 'tank_top',
  camisole: 'tank_top',
  tunic: 'top',
  // G4 (ADR-107): Indian garment words.
  kurti: 'kurta',
  kameez: 'kurta',
  kurta_top: 'kurta',
  anarkali_kurta: 'anarkali',
  anarkali_suit: 'anarkali',
  anarkali_gown: 'anarkali',
  blouse_choli: 'choli',
  saree_blouse: 'choli',
  sari_blouse: 'choli',
  ghagra: 'lehenga',
  ghagra_skirt: 'lehenga',
  chaniya: 'lehenga',
  lehenga_skirt: 'lehenga',
  lehnga: 'lehenga',
  // G4 part 2.
  achkan: 'sherwani',
  jodhpuri: 'bandhgala',
  jodhpuri_suit: 'bandhgala',
  bandh_gala: 'bandhgala',
  nehru: 'nehru_jacket',
  modi_jacket: 'nehru_jacket',
  shalwar: 'salwar',
  patiala: 'salwar',
  patiala_salwar: 'salwar',
  churidar_pyjama: 'churidar',
  churidaar: 'churidar',
  palazzo_pants: 'palazzo',
  palazzos: 'palazzo',
  dhoti_pants: 'dhoti',
  chunni: 'dupatta',
  chunri: 'dupatta',
  odhni: 'dupatta',
  stole: 'dupatta',
  sari: 'saree',
  // G7 (ADR-104): men's tailoring words.
  gilet: 'waistcoat',
  vest_coat: 'waistcoat',
  suit_vest: 'waistcoat',
  topcoat: 'overcoat',
  greatcoat: 'overcoat',
  peacoat: 'overcoat',
  pea_coat: 'overcoat',
  trench_coat: 'overcoat',
  trench: 'overcoat',
  suit_jacket: 'blazer',
  sport_coat: 'blazer',
  tuxedo: 'blazer',
  dinner_jacket: 'blazer',
  harem: 'harem_pants',
  harem_trousers: 'harem_pants',
  afghani_pants: 'harem_pants',
};

const garmentType = z
  .string()
  .transform(slug)
  .transform((s): SketchGarmentType =>
    (SKETCH_GARMENT_TYPES as readonly string[]).includes(s)
      ? (s as SketchGarmentType)
      : (ALIASES[s] ??
        (/waistcoat|gilet/.test(s)
          ? 'waistcoat'
          : /overcoat|topcoat|trench|pea_?coat|greatcoat/.test(s)
            ? 'overcoat'
            : /sherwani|achkan/.test(s)
              ? 'sherwani'
              : /bandh|jodhpuri/.test(s)
                ? 'bandhgala'
                : /nehru|modi/.test(s)
                  ? 'nehru_jacket'
                  : /dupatta|chunni|odhni/.test(s)
                    ? 'dupatta'
                    : /^sar(ee|i)/.test(s)
                      ? 'saree'
                      : /churid/.test(s)
                        ? 'churidar'
                        : /s(h)?alwar|patiala/.test(s)
                          ? 'salwar'
                          : /sharara/.test(s)
                            ? 'sharara'
                            : /gharara/.test(s)
                              ? 'gharara'
                              : /dhoti/.test(s)
                                ? 'dhoti'
                                : /palazzo/.test(s)
                                  ? 'palazzo'
                                  : /anarkali/.test(s)
                                    ? 'anarkali'
                                    : /lehen?ga|ghagra/.test(s)
                                      ? 'lehenga'
                                      : /choli/.test(s)
                                        ? 'choli'
                                        : /kurt/.test(s)
                                          ? 'kurta'
                                          : /harem/.test(s)
                                            ? 'harem_pants'
                                            : /short/.test(s)
                                              ? 'shorts'
                                              : /jean/.test(s)
                                                ? 'jeans'
                                                : /trouser|pant/.test(s)
                                                  ? 'trousers'
                                                  : /skirt/.test(s)
                                                    ? 'skirt'
                                                    : /dress|gown/.test(s)
                                                      ? 'dress'
                                                      : /hood/.test(s)
                                                        ? 'hoodie'
                                                        : /jacket|coat/.test(s)
                                                          ? 'jacket'
                                                          : /shirt/.test(s)
                                                            ? 'shirt'
                                                            : 'top')),
  )
  .catch('top');

// ── pass 1: classification ───────────────────────────────────────────────────

/** How the wearer is drawn (G2, ADR-103). */
export const SKETCH_FIGURES = [
  'realistic',
  'croquis',
  'dress_form',
  'flat',
  'stylised',
  'photo',
] as const;
export type SketchFigure = (typeof SKETCH_FIGURES)[number];

export const FIGURE_LABEL: Record<SketchFigure, string> = {
  realistic: 'Realistic figure',
  croquis: 'Fashion croquis',
  dress_form: 'Dress form',
  flat: 'Flat drawing',
  stylised: 'Stylised figure',
  photo: 'Photo',
};

/** Figures whose proportions tell the wearer's age. */
const AGE_FROM_PROPORTIONS: readonly SketchFigure[] = ['realistic', 'photo'];

export const sketchClassificationSchema = z.object({
  gender: z
    .string()
    .transform(slug)
    .transform((s): 'male' | 'female' | 'unisex' =>
      /^(m|male|man|men|boy|boys)$/.test(s) ||
      (/\bm[ae]n\b|male|boy/.test(s) && !/female|woman|women/.test(s))
        ? 'male'
        : /female|wom|girl|lady|ladies/.test(s)
          ? 'female'
          : 'unisex',
    )
    .catch('unisex'),
  ageGroup: z
    .string()
    .transform(slug)
    .transform((s): 'adult' | 'child' =>
      /child|kid|boy|girl|toddler|baby|teen|junior/.test(s) ? 'child' : 'adult',
    )
    .catch('adult'),
  /** Children: estimated age in years from the proportions / style (null if unclear). */
  ageYears: z.coerce.number().min(0).max(18).nullable().catch(null).default(null),
  /** Body sections the drawing covers. */
  sections: z
    .array(z.string().transform(slug))
    .catch([])
    .default([])
    .transform(
      (a) =>
        a.filter((x) => ['upper', 'lower', 'full'].includes(x)) as ('upper' | 'lower' | 'full')[],
    ),
  garments: z
    .array(
      z.object({
        type: garmentType,
        section: z
          .string()
          .transform(slug)
          .transform((s): 'upper' | 'lower' | 'full' =>
            s === 'lower' || s === 'full' ? s : 'upper',
          )
          .catch('upper'),
        label: z.string().trim().min(1).max(120).catch('Garment'),
        confidence: z.coerce.number().min(0).max(1).catch(0.6).default(0.6),
      }),
    )
    .min(1)
    .max(4)
    .catch([{ type: 'dress', section: 'full', label: 'Garment', confidence: 0.3 }]),
  /** Short name of the whole outfit ("Boys' shirt and shorts set"). */
  label: z.string().trim().min(1).max(160).catch('Garment'),
  /** Views shown (front, back, side). */
  views: z.array(z.string().max(20)).max(6).catch([]).default([]),
  confidence: z.coerce.number().min(0).max(1).catch(0.6).default(0.6),
  description: z.string().max(1500).catch('').default(''),
  /**
   * G2 (ADR-103): how the wearer is drawn. Age comes from head-to-body ratio only for `realistic`
   * figures and photos. Missing in analyses stored before G2 → `realistic` (the old behaviour).
   */
  figure: z
    .string()
    .transform(slug)
    .transform((s): SketchFigure =>
      (SKETCH_FIGURES as readonly string[]).includes(s)
        ? (s as SketchFigure)
        : /croqui|fashion/.test(s)
          ? 'croquis'
          : /form|mannequin|headless|stand/.test(s)
            ? 'dress_form'
            : /flat|technical/.test(s)
              ? 'flat'
              : /chibi|anime|cartoon|styli[sz]/.test(s)
                ? 'stylised'
                : /photo/.test(s)
                  ? 'photo'
                  : 'realistic',
    )
    .catch('realistic')
    .default('realistic'),
  /**
   * G2: separate designs in the image (a design sheet or a product collage). Empty or one entry =
   * a single design. `box` is in 0–1 of the image (x, y = top left), null when unclear.
   */
  designs: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120).catch('Design'),
        box: z
          .object({
            x: z.coerce.number().min(0).max(1),
            y: z.coerce.number().min(0).max(1),
            w: z.coerce.number().min(0.02).max(1),
            h: z.coerce.number().min(0.02).max(1),
          })
          .nullable()
          .catch(null)
          .default(null),
      }),
    )
    .max(30)
    .catch([])
    .default([]),
  /** G2: text written on the image (callouts, handwritten notes), as read. */
  textNotes: z.array(z.string().trim().min(1).max(200)).max(12).catch([]).default([]),
});
export type SketchClassification = z.infer<typeof sketchClassificationSchema>;

export type SketchDesign = SketchClassification['designs'][number];

export const SKETCH_CLASSIFY_SYSTEM = [
  'You are a senior pattern maker classifying a fashion sketch before drafting patterns.',
  'Decide step by step: (1) who wears it — male or female, adult or child (estimate the age from',
  'head-to-body proportions, garment style and cut); (2) which body sections are drawn — upper',
  '(shoulders to waist/hip), lower (waist down) or full (one garment covering both, like a dress,',
  'jumpsuit or dungarees); (3) every SEPARATE garment drawn. A shirt drawn above a pair of shorts is',
  'two garments (a set), not a dress. A dress is one continuous garment from the shoulders down.',
  'Never invent garments that are not drawn. Accessories are never garments: ignore bags, shoes,',
  'jewellery, hats, belts sold separately, phones, perfume and other props.',
  'Designer inputs vary: fashion croquis with long legs, headless dress forms, flat technical',
  'drawings, stylised (chibi/anime) figures with big heads, photos, and design sheets that show',
  'several different designs side by side. Back views and close-up callouts of the same design are',
  'extra views of it, not other designs or garments.',
].join(' ');

export function classifyPrompt(input: {
  garmentHint?: string | null;
  audience?: string | null;
  notes?: string | null;
  /** G2: the image was cropped to one design of a design sheet. */
  design?: string | null;
}): string {
  return [
    'Classify the sketch(es). Images after the first may show other views of the same outfit.',
    input.design
      ? `The image is cut from a design sheet: read only the design "${input.design}" — ignore parts of neighbouring designs at the edges, and return no designs list.`
      : '',
    input.garmentHint ? `The user says it is: ${input.garmentHint}.` : '',
    input.audience ? `It is for: ${input.audience}.` : '',
    input.notes ? `User notes: ${input.notes}` : '',
    '',
    'Return:',
    `- figure: how the wearer is drawn, one of ${SKETCH_FIGURES.join(', ')} (croquis = fashion figure with elongated legs; dress_form = mannequin or headless body; flat = garment drawn flat without a body; stylised = chibi, anime or cartoon proportions);`,
    '- gender: male | female | unisex;  ageGroup: adult | child;  ageYears (children only, else null).',
    '  Judge age from head-to-body proportions ONLY for a realistic figure or a photo; for croquis,',
    '  dress forms, flats and stylised figures answer adult unless the garment itself is clearly for a child;',
    '- designs: when the image shows two or more DIFFERENT designs (a design sheet, line-up or product collage),',
    '  one entry per design, left to right then top to bottom, each { label, box: { x, y, w, h } } with the box',
    '  in fractions 0–1 of the image (x, y = top-left corner); otherwise an empty list. When there are several',
    '  designs, the garments below describe only the first design;',
    '- textNotes: any text written on the image (callouts, handwritten notes, fabric names), word for word; else [];',
    '- sections: the body sections drawn, from upper | lower | full;',
    `- garments: one entry per separate garment, each { type, section, label, confidence }, type one of: ${SKETCH_GARMENT_TYPES.join(', ')};`,
    '  section: upper (tops, shirts, jackets), lower (trousers, shorts, skirts), full (dresses, jumpsuits, rompers, dungarees);',
    '  list the upper garment first. Shorts ending above or at the knee are "shorts" ("half pants");',
    '- label: a short name of the outfit; views: front/back/side shown; confidence 0–1;',
    '- description: two sentences describing what is drawn.',
    '',
    'Cues: a separate waistband line with belt loops below a shirt hem means separate bottoms; a boxy',
    "shirt with a collar and short sleeves on a small figure is a boy's shirt; a frock is a child's",
    'dress with a yoke or gathered skirt. Indian wear: a lehenga choli is two garments (choli =',
    'short fitted blouse, upper; lehenga = full panelled skirt, lower); an anarkali is a long kurta',
    'with a fitted bodice and a very full panelled skirt (upper, worn over bottoms); a kurta is a',
    'tunic (upper); churidar, salwar, palazzo, sharara, gharara and dhoti are bottoms (lower);',
    'sherwani / achkan (long coat), bandhgala (closed-neck jacket) and nehru_jacket (sleeveless)',
    'are upper. A dupatta (stole draped over the shoulders) or a saree (draped over a choli) is a',
    'textile: list it as type dupatta / saree, after the garments.',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export const SKETCH_CLASSIFY_SHAPE = `{
  "gender": "male", "ageGroup": "child", "ageYears": 8, "sections": ["upper", "lower"],
  "garments": [
    { "type": "shirt", "section": "upper", "label": "Short-sleeve shirt", "confidence": 0.9 },
    { "type": "shorts", "section": "lower", "label": "Shorts with belt loops", "confidence": 0.85 }
  ],
  "label": "Boys' shirt and shorts set", "views": ["front"], "confidence": 0.85, "description": "…",
  "figure": "realistic", "designs": [], "textNotes": ["Cotton poplin"]
}`;

// ── pass 2: per-garment checklist ────────────────────────────────────────────

const styleReadingSchema = z
  .object({
    fit: lenient(FitOptions),
    topType: lenient(TopTypeOptions),
    jacketType: lenient(JacketTypeOptions),
    neckline: lenient(NecklineOptions),
    collar: lenient(CollarOptions),
    sleeve: lenient(SleeveLengthOptions),
    sleeveStyle: lenient(SleeveStyleOptions),
    cuff: lenient(CuffOptions),
    closure: lenient(ClosureOptions),
    placket: lenient(PlacketOptions),
    buttons: count(20),
    hemShape: lenient(HemShapeOptions),
    yoke: bool,
    backPleat: bool,
    darts: bool,
    pockets: lenient(PocketOptions),
    pocketCount: count(2),
    waistSeam: bool,
    skirt: lenient(SkirtShapeOptions),
    tiers: count(5),
    length: lenient(LengthOptions),
    leg: lenient(LegShapeOptions),
    waistband: bool,
    waistbandType: lenient(WaistbandTypeOptions),
    beltLoops: count(10),
    backPockets: lenient(BackPocketOptions),
    backPocketCount: count(2),
    cargoPockets: bool,
    pleats: lenient(PleatOptions),
    turnUps: bool,
    hood: bool,
    lining: bool,
    lapel: lenient(LapelOptions),
    breasted: lenient(BreastedOptions),
    backBelt: bool,
    sideAdjusters: bool,
    straps: lenient(StrapOptions),
    waistPosition: lenient(WaistPositionOptions),
    hemLine: lenient(HemLineOptions),
    train: lenient(TrainOptions),
    slit: lenient(SlitOptions),
    bodiceSeams: lenient(BodiceSeamOptions),
    sleeveCut: lenient(SleeveCutOptions),
    shoulderSide: lenient(ShoulderSideOptions),
    kalis: z.coerce
      .number()
      .int()
      .transform((n) => Math.min(48, Math.max(4, n + (n % 2))))
      .nullable()
      .catch(null),
    canCan: bool,
    // G6 (ADR-112): layers, read as simple answers and turned into `layers` (layersFromReading).
    overskirt: lenient(['none', 'gathered', 'half_circle', 'circle'] as const),
    overskirtOpen: bool,
    underskirt: bool,
    cape: lenient(['none', 'half_circle', 'circle'] as const),
    capeOpen: lenient(['front', 'back'] as const),
    capeLength: lenient(['shoulder', 'elbow', 'waist', 'hip', 'knee', 'floor'] as const),
    layerSheer: bool,
    // G6 part 2 (ADR-113): ruching and sculptural trims, turned into a drape layer / ornaments.
    ruching: lenient(['none', 'bodice', 'skirt'] as const),
    ruchingDirection: lenient(['side_seams', 'top_bottom'] as const),
    bow: lenient(['none', 'front_waist', 'back_waist', 'shoulder', 'neckline'] as const),
    flowers: lenient(['none', 'shoulder', 'waist', 'neckline', 'skirt'] as const),
    rosette: lenient(['none', 'shoulder', 'waist', 'neckline'] as const),
    backStyle: lenient(BackStyleOptions),
    cups: bool,
    ribbing: bool,
    peplum: bool,
    wrap: bool,
    ruffles: z
      .array(z.string().transform(slug))
      .catch([])
      .transform(
        (a) =>
          a.filter((x) =>
            (RuffleOptions as readonly string[]).includes(x),
          ) as (typeof RuffleOptions)[number][],
      ),
  })
  .partial()
  .catch({});

/**
 * How a feature outside the options can be made (G2, ADR-103): the style-recipe steps planned in G5
 * (they map to the editor's construction tools, ADR-068/070), a layer (G6), a trim or artwork, or
 * plain hand work.
 */
export const UNSUPPORTED_SUGGESTIONS = [
  'style_line',
  'move_dart',
  'add_fullness',
  'unfold',
  'reshape_hem',
  'reshape_neckline',
  'add_panel',
  'add_extension',
  'add_layer',
  'trim',
  'artwork',
  'by_hand',
] as const;
export type UnsupportedSuggestion = (typeof UNSUPPORTED_SUGGESTIONS)[number];

/** What each suggestion means, for prompts and the review page. */
export const UNSUPPORTED_SUGGESTION_LABEL: Record<UnsupportedSuggestion, string> = {
  style_line: 'Cut a piece along a new style line',
  move_dart: 'Move a dart into a seam or line',
  add_fullness: 'Slash and spread for fullness (gathers, flare, drape)',
  unfold: 'Unfold the piece — left and right differ (asymmetry)',
  reshape_hem: 'Reshape the hem',
  reshape_neckline: 'Reshape the neckline or top edge',
  add_panel: 'Add a panel sewn along a line (ruffle, godet, overlay)',
  add_extension: 'Add an extension (tab, wrap, slit facing)',
  add_layer: 'Add a layer (lining, tulle, overskirt, cape)',
  trim: 'Trim or applied piece (bow, lace, piping)',
  artwork: 'Artwork (print, embroidery) — not a pattern change',
  by_hand: 'Make by hand in the pattern editor',
};

export const unsupportedFeatureSchema = z.object({
  feature: z.string().trim().min(1).max(160),
  where: z.string().trim().max(120).catch('').default(''),
  suggestion: z
    .string()
    .transform(slug)
    .transform((s): UnsupportedSuggestion =>
      (UNSUPPORTED_SUGGESTIONS as readonly string[]).includes(s)
        ? (s as UnsupportedSuggestion)
        : 'by_hand',
    )
    .catch('by_hand')
    .default('by_hand'),
});
export type UnsupportedFeature = z.infer<typeof unsupportedFeatureSchema>;

/** Tolerant list: a plain string is a feature; items that do not parse are dropped. */
const unsupportedList = z
  .array(z.unknown())
  .catch([])
  .default([])
  .transform((items) =>
    items
      .map((i) => unsupportedFeatureSchema.safeParse(typeof i === 'string' ? { feature: i } : i))
      .flatMap((r) => (r.success ? [r.data] : []))
      .slice(0, 20),
  );

export const sketchDetailsSchema = z.object({
  garments: z
    .array(
      z.object({
        index: z.coerce.number().int().min(0).max(5).catch(0),
        style: styleReadingSchema.default({}),
        /** Style keys that are a guess (shown as "check"). */
        unsure: z.array(z.string().max(40)).max(30).catch([]).default([]),
        proportions: z
          .object({
            lengthToShoulder: ratio,
            skirtToBodice: ratio,
            sleeveToShoulder: ratio,
            /** Bottoms: outseam (waist → hem) ÷ hip width. */
            lengthToHip: ratio,
          })
          .partial()
          .catch({})
          .default({}),
        /** Details no option covers — free text (analyses before G2; still accepted). */
        details: z.array(z.string().max(200)).max(20).catch([]).default([]),
        /** G2: features no option covers, with where they are and how to make them. */
        unsupported: unsupportedList,
        /** G5 part 2: recipe steps the AI proposes for those features (validated later). */
        steps: z.array(z.unknown()).max(12).catch([]).default([]),
      }),
    )
    .catch([])
    .default([]),
  uncertain: z.array(z.string().max(200)).max(20).catch([]).default([]),
});
export type SketchDetails = z.infer<typeof sketchDetailsSchema>;

export const SKETCH_DETAILS_SYSTEM = [
  'You are a senior pattern maker. For each garment listed, answer its checklist by looking closely',
  'at the construction lines of the sketch: seams, topstitching, darts, pleats, gathers, plackets,',
  'waistbands, belt loops, pocket openings, zips and buttons. Choose only from the allowed values.',
  'When a detail is not visible (e.g. the back), give the most likely value for that garment type',
  'and list its key in "unsure". Count things you can see (buttons, belt loops) — for belt loops',
  'the front shows about half of them. Never invent measurements. Back views and close-up callouts',
  'in the image are extra views of the same garment: use them. Ignore accessories (bags, shoes,',
  'jewellery, hats, phones, perfume). Anything the checklist cannot express goes in "unsupported",',
  'never silently dropped.',
].join(' ');

const opt = (name: string, values: readonly string[], cue = '') =>
  `  - ${name}: ${values.join(' | ')}${cue ? ` — ${cue}` : ''}`;

const UPPER = [
  opt('fit', FitOptions),
  opt(
    'neckline',
    NecklineOptions,
    'when there is no collar. strapless = straight across under the arms; sweetheart = dips at centre front between two curves over the bust; off_shoulder = across the upper arms, shoulders bare; halter = ties or fastens behind the neck, shoulders and back bare; high_neck = stand-up band to the throat; plunge = V to near the waist; keyhole = round neck with a slit or opening at the front; one_shoulder = covers one shoulder only, diagonal across the chest; cowl = soft draped folds hanging at the front neck',
  ),
  opt(
    'shoulderSide',
    ShoulderSideOptions,
    "one_shoulder only: the wearer's shoulder that is covered (in a front view the wearer's left is on the right of the picture)",
  ),
  opt(
    'bodiceSeams',
    BodiceSeamOptions,
    'darts = darts or no shaping lines; princess_shoulder = curved seams from the shoulder over the bust to the waist; princess_armhole = curved seams from the armhole; corset = many vertical panels, boned, very fitted',
  ),
  opt(
    'sleeveCut',
    SleeveCutOptions,
    'raglan = diagonal seam from the neck to the underarm; kimono = sleeve in one with the body, no armhole seam (dolman / batwing); set_in otherwise',
  ),
  opt(
    'straps',
    StrapOptions,
    'strapless / sweetheart tops: spaghetti = thin cords; wide = 2–4 cm straps',
  ),
  opt(
    'collar',
    CollarOptions,
    'shirt = pointed collar on a stand; mandarin = band only; camp = flat open collar without stand; notched = lapel with a notch (blazers); peter_pan = flat rounded',
  ),
  opt('sleeve', SleeveLengthOptions),
  opt(
    'sleeveStyle',
    SleeveStyleOptions,
    'puff = gathered; flared = widening; bell = fitted to the elbow then very wide; flutter = short loose frill; cape = panel falling from the shoulder, open under the arm; two_piece = tailored jacket or coat sleeve with a seam at the back of the arm; straight otherwise',
  ),
  opt('cuff', CuffOptions, 'shirt = buttoned cuff; band = narrow band; none = hemmed'),
  opt(
    'closure',
    ClosureOptions,
    'buttons down the front = front_buttons; zip down the front = front_zip; lacing = laced up the back (corsets)',
  ),
  opt(
    'placket',
    PlacketOptions,
    'separate = a visible strip with two stitch lines along the buttons; hidden = buttons not visible; grown_on = no visible strip',
  ),
  '  - buttons: count down the front (null if none)',
  opt(
    'hemShape',
    HemShapeOptions,
    'curved = shirt-tail; pointed = waistcoat points dropping to centre front; straight = level hem',
  ),
  '  - yoke (shirts: seam across the upper back / shoulders): true | false; backPleat: true | false',
  opt(
    'pockets',
    PocketOptions,
    'tops: patch = chest pocket, kangaroo = hoodie front pocket; welt = slit pockets with a narrow lip (tailored jackets, waistcoats, coats)',
  ),
  '  - pocketCount: 1 | 2 (chest pockets); darts: true | false',
];
/** G3: hem line, train and slit (dresses and skirts). */
const HEMS = [
  opt('hemLine', HemLineOptions, 'high_low = clearly shorter at the front than at the back'),
  opt(
    'train',
    TrainOptions,
    'fabric trailing on the floor behind: sweep = short, court = about 60 cm, chapel = long',
  ),
  opt('slit', SlitOptions, 'an opening up from the hem'),
];

const BOTTOM = [
  opt('fit', FitOptions),
  opt(
    'length',
    ['shorts', 'above_knee', 'knee', 'cropped', 'full'],
    'shorts = mid-thigh; above_knee = just above the knee (half pants); full = to the ankle',
  ),
  opt(
    'leg',
    LegShapeOptions,
    'harem = very full, low crotch, gathered at the ankle; extra_wide = very wide straight to the floor (palazzo); wide = wide leg; churidar = tight from the knee, ruched folds at the ankle; salwar = very full and baggy, narrow ankle cuff; sharara = flaring hugely from the knee; gharara = fitted to the knee, a gathered flare joined at the knee; dhoti = draped, low crotch, pleats at the front, narrow at the ankle',
  ),
  '  - sideAdjusters: true when there are buckled tabs at the sides of the waistband instead of belt loops',
  '  - waistband: true when a separate band is sewn at the waist (a horizontal strip with its own stitch lines)',
  opt(
    'waistbandType',
    WaistbandTypeOptions,
    'fitted = flat band with a button; elastic = gathered all round; drawstring = cord at the front; elastic_back = flat front, gathered back',
  ),
  '  - beltLoops: number of belt loops (0 if none; count the tabs crossing the band, typical 5–7)',
  opt(
    'closure',
    ['fly_zip', 'side_zip', 'front_buttons', 'none'],
    'fly_zip = J-shaped topstitch line at the front crotch, usually with a button on the band',
  ),
  opt(
    'pockets',
    ['none', 'side_seam', 'slant', 'scoop', 'patch'],
    'front pockets: slant = diagonal opening from waist to side; scoop = curved (jeans); side_seam = hidden in the side seam',
  ),
  opt('backPockets', BackPocketOptions, 'patch = sewn-on; welt = slit with a lip'),
  '  - backPocketCount: 1 | 2; cargoPockets: true | false; turnUps: true | false',
  opt('pleats', PleatOptions, 'folds at the front waist'),
  '  - darts: true | false',
];

/** G6 (ADR-112): layers over and under the garment. */
const LAYERS_SKIRT = [
  '  - overskirt: none | gathered | half_circle | circle — a second skirt worn over the main one (often sheer); overskirtOpen: true when it is open at the centre front showing the skirt below',
  '  - underskirt: true when the skirt is held out by a tulle / net petticoat underneath',
];
const DETAILS_3D = [
  '  - ruching: none | bodice | skirt — fabric gathered in many small folds over a fitted base; ruchingDirection: side_seams (folds running across) | top_bottom (folds running down)',
  '  - bow: none | front_waist | back_waist | shoulder | neckline — a large fabric bow',
  '  - flowers: none | shoulder | waist | neckline | skirt — 3D fabric flowers or petals; rosette: none | shoulder | waist | neckline — a rolled fabric rosette',
];
const LAYERS_UPPER = [
  ...DETAILS_3D,
  '  - cape: none | half_circle | circle — a cape hanging from the neckline over the shoulders (not cape sleeves); capeOpen: front | back; capeLength: shoulder | elbow | waist | hip | knee | floor',
  '  - layerSheer: true when the overskirt / cape is see-through (organza, chiffon, tulle)',
];

/** G4 (ADR-107): kali skirts (lehengas, anarkalis). */
const KALIS = [
  '  - kalis: number of kali panels (vertical seams fanning out from the waist, count across the front and double it; usually 8–24)',
  '  - canCan: true when the skirt stands out stiffly (a net underskirt)',
];

function checklist(type: SketchGarmentType): string[] {
  if (type === 'kurta' || type === 'anarkali')
    return [
      ...UPPER,
      opt(
        'skirt',
        ['straight', 'a_line', 'flared', 'kali'],
        'the kurta below the waist: kali = a fitted bodice on a very full panelled skirt (anarkali); straight = a straight tunic; a_line / flared = widening without a waist seam',
      ),
      ...KALIS,
      opt(
        'waistPosition',
        WaistPositionOptions,
        'kali only: empire = the panels start under the bust; natural = at the waist',
      ),
      opt('length', ['hip', 'tunic', 'above_knee', 'knee', 'midi', 'ankle', 'floor']),
      opt('slit', SlitOptions, 'side = slits up both side seams from the hem'),
      ...LAYERS_UPPER,
      ...LAYERS_SKIRT,
      '  - neckline also: round_slit = round neck with a slit at centre front; v_placket = V or slit with a buttoned strip',
    ];
  if (type === 'choli')
    return [
      ...UPPER,
      opt(
        'backStyle',
        BackStyleOptions,
        'deep = deep U-shaped back neckline; tie_back = open back held by ties (dori, often with tassels)',
      ),
      '  - cups: true when the blouse is padded or has shaped cups',
      '  - closure also: front_hooks = opening down the centre front without buttons; back_hooks = the same at the back',
    ];
  switch (familyOf(type)) {
    case 'top':
      return [
        opt(
          'topType',
          TopTypeOptions,
          'shirt = collar + button front; tshirt = knit, no opening; blouse = other woven tops',
        ),
        ...UPPER,
        opt('length', ['crop', 'hip', 'tunic']),
        ...LAYERS_UPPER,
        '  - peplum: true | false; wrap: true | false',
        opt('ruffles', RuffleOptions, 'list where (empty if none)'),
      ];
    case 'jacket':
      return [
        opt(
          'jacketType',
          JacketTypeOptions,
          'waistcoat = sleeveless, V front with buttons; overcoat = long coat to the knee or below; sherwani = long Indian coat with a mandarin collar, buttons to the neck; bandhgala = hip-length jacket with a mandarin collar buttoned to the neck; nehru = sleeveless with a mandarin collar',
        ),
        ...UPPER,
        '  - hood: true | false; lining: true | false; ribbing (knit bands at hem and cuffs): true | false',
        opt(
          'lapel',
          LapelOptions,
          'with collar notched: notched = V-shaped notch between collar and lapel; peak = lapel points up past the collar; shawl = one smooth rounded collar and lapel, no notch',
        ),
        opt(
          'breasted',
          BreastedOptions,
          'double = wide overlap with two columns of buttons; single = one column',
        ),
        '  - backBelt (waistcoats): true when a strap with a buckle crosses the back waist',
      ];
    case 'dress':
      return [
        ...UPPER,
        '  - waistSeam: true when bodice and skirt are joined at the waist; yoke: true for a frock yoke across the chest with the skirt gathered below it',
        opt(
          'waistPosition',
          WaistPositionOptions,
          'empire = seam just under the bust; dropped = seam at the low hip; basque = waist seam dipping to a V at centre front; natural otherwise',
        ),
        opt(
          'skirt',
          SkirtShapeOptions,
          'gathered = soft folds at the waist; a_line = smooth flare; circle = deep waves; tiered = horizontal tiers; pleated = knife pleats; gored = panels with vertical seams flaring from the hip; trumpet = fitted over the hips, flaring from mid-thigh; mermaid = fitted to the knee, flaring below; ball_gown = very full floor-length skirt (petticoat)',
        ),
        ...HEMS,
        ...LAYERS_SKIRT,
        ...LAYERS_UPPER,
        '  - tiers: number of tiers (tiered only)',
        opt('length', ['mini', 'above_knee', 'knee', 'midi', 'ankle', 'floor']),
        opt('pockets', ['none', 'side_seam', 'patch']),
        '  - wrap: true | false',
        opt('ruffles', RuffleOptions, 'list where (empty if none)'),
      ];
    case 'skirt':
      return [
        opt(
          'skirt',
          SkirtShapeOptions,
          'kali = many vertical panels fanning out from the waist (lehenga)',
        ),
        ...(type === 'lehenga' ? KALIS : []),
        ...HEMS,
        ...LAYERS_SKIRT,
        '  - tiers: number (tiered only)',
        opt('length', ['mini', 'above_knee', 'knee', 'midi', 'ankle', 'floor']),
        '  - waistband: true | false',
        opt('waistbandType', WaistbandTypeOptions),
        '  - beltLoops: count',
        opt('closure', ['side_zip', 'back_zip', 'front_buttons', 'none']),
        opt('pockets', ['none', 'side_seam', 'patch']),
        '  - wrap: true | false',
        opt('ruffles', RuffleOptions, 'list where (empty if none)'),
      ];
    case 'jumpsuit':
      return [...UPPER, ...BOTTOM.filter((l) => !/waistband/.test(l))];
    case 'dungarees':
      return [
        opt('length', ['shorts', 'above_knee', 'knee', 'cropped', 'full']),
        opt('leg', LegShapeOptions),
        opt('pockets', ['none', 'patch', 'side_seam'], 'patch = bib pocket'),
        opt('backPockets', BackPocketOptions),
        '  - waistband: true | false',
      ];
    case 'trousers':
    default:
      return BOTTOM;
  }
}

export function detailsPrompt(c: SketchClassification, design?: string | null): string {
  const who = `${c.gender === 'unisex' ? '' : `${c.gender} `}${c.ageGroup}${c.ageYears ? ` (about ${c.ageYears} years)` : ''}`;
  const parts = c.garments.map((g, i) =>
    [
      `Garment ${i} — ${g.type} (${g.section}): "${g.label}". Checklist:`,
      ...checklist(g.type),
    ].join('\n'),
  );
  return [
    `The sketch shows an outfit for a ${who}: ${c.label}.`,
    design
      ? `The image is cut from a design sheet: answer only for the design "${design}".`
      : c.designs.length > 1
        ? `The image holds ${c.designs.length} designs: answer only for the first, "${c.designs[0]!.label}".`
        : null,
    c.textNotes.length
      ? `Text written on the image: ${c.textNotes.map((t) => `"${t}"`).join('; ')}.`
      : null,
    'Answer the checklist of every garment below from what the sketch shows.',
    '',
    ...parts,
    '',
    'Return { "garments": [{ "index", "style": { key: value … }, "unsure": [keys], "proportions": { … }, "unsupported": [] }], "uncertain": [] }.',
    'proportions (ratios measured on the drawing, null if unclear): lengthToShoulder (tops/dresses: neck point → hem ÷ shoulder width),',
    'skirtToBodice (dresses), sleeveToShoulder, lengthToHip (bottoms: waist → hem ÷ hip width).',
    'unsupported: every design feature the checklist values cannot express (a sweetheart or one-shoulder top line, corset',
    'boning, an asymmetric hem, a cascade ruffle, a cape, a train, a slit, ruching, bows, embroidery, prints…), each',
    '{ "feature": short name, "where": where on the garment ("left shoulder", "centre front hem"), "suggestion": how to make it }.',
    `suggestion is one of: ${UNSUPPORTED_SUGGESTIONS.map((k) => `${k} (${UNSUPPORTED_SUGGESTION_LABEL[k]})`).join('; ')}.`,
    ...RECIPE_PROMPT,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

/** G5 part 2 (ADR-110): how to propose recipe steps (only these ops, pieces, seams, landmarks). */
const RECIPE_PROMPT = [
  'steps (optional, at most 6 a garment): for an unsupported feature that is a pattern change, propose recipe steps',
  'that make it. Each step: { "op", "piece", … } with op one of:',
  '  style_line { from, to, via?, name } — a seam line cutting the piece (yoke, panel, asymmetric seam);',
  '  move_dart { dart: 0 | "bust", to } — move a dart to a point on a seam;',
  '  add_fullness { seam, amountMm, slashes } — flare or gathers spread into a seam;',
  '  unfold {} — cut the piece whole so left and right can differ (needed before an asymmetric reshape);',
  '  reshape { seam, through: [anchors] } — redraw a hem or neckline through points;',
  '  add_panel { kind: ruffle | cascade | godet, from, to, depthMm, name } — a ruffle or cascade sewn along a line, a godet set into a slit up from the hem;',
  '  join { with, seam, withSeam } — join two pieces along a seam.',
  'Anchors: { "seam": name, "at": 0–1 } (0 = top of a vertical seam, centre-front end of a horizontal one) or',
  '{ "landmark": cf_neck | hps | shoulder_point | underarm | side_waist | cf_waist | side_hip | cf_hem | side_hem | bust_point },',
  'optionally with "offset": { "x", "y" } in mm (y down; front x > 0 is the wearer\'s left after unfold).',
  'Pieces and seams: dress with a waist seam: bodice_front / bodice_back (neck, shoulder, armhole, side, waist, cf / cb),',
  'skirt_front / skirt_back (waist, side, hem, cf / cb); tops, jackets, kurtas and shift dresses: front / back (neck,',
  'shoulder, armhole, side, hem, cf / cb); skirts: skirt_front / skirt_back; trousers: trouser_front / trouser_back',
  '(waist, outseam, inseam, hem); sleeves: sleeve (cap, underarm, hem). Never invent other names; leave steps out when unsure.',
];

export const SKETCH_DETAILS_SHAPE = `{
  "garments": [
    { "index": 0, "style": { "topType": "shirt", "fit": "regular", "collar": "shirt", "sleeve": "short", "cuff": "none", "closure": "front_buttons", "placket": "separate", "buttons": 6, "hemShape": "straight", "pockets": "none", "darts": false }, "unsure": ["yoke"], "proportions": { "lengthToShoulder": 1.9 }, "unsupported": [{ "feature": "Contrast piping on the collar", "where": "collar edge", "suggestion": "trim" }] },
    { "index": 1, "style": { "length": "above_knee", "leg": "straight", "waistband": true, "waistbandType": "fitted", "beltLoops": 6, "closure": "fly_zip", "pockets": "slant", "backPockets": "patch", "backPocketCount": 2, "pleats": "none", "turnUps": false }, "unsure": ["backPockets", "pockets"], "proportions": { "lengthToHip": 1.3 }, "unsupported": [] }
  ],
  "uncertain": ["Back view not shown"]
}`;

// ── result ───────────────────────────────────────────────────────────────────

export interface SketchGarmentReading {
  /** Spec garment key (`main` for the first). */
  key: string;
  type: SketchGarmentType;
  section: 'upper' | 'lower' | 'full';
  family: PatternFamily;
  label: string;
  confidence: number;
  /** Feature names no option covers (kept for older readers; same as `unsupported[].feature`). */
  details: string[];
  /** G2: features no option covers, with where and how (empty in analyses before G2). */
  unsupported: UnsupportedFeature[];
}

/** Display summary of the reading (kept for the review page and design metadata). */
export interface SketchReadingSummary {
  family: PatternFamily | 'other';
  label: string;
  audience: PatternAudience | null;
  confidence: number;
  description: string;
  details: string[];
  uncertain: string[];
  /** G2 (absent before): every unsupported feature, with the garment it belongs to. */
  unsupported?: (UnsupportedFeature & { garment: string })[];
  /** G2: how the wearer is drawn. */
  figure?: SketchFigure;
  /** G2: text read from the image. */
  textNotes?: string[];
  /** G2: the design read, when the image was a design sheet. */
  design?: string | null;
}

/**
 * G2: pass 1 found several designs in one image (a design sheet or collage). Nothing is drafted:
 * the user picks one, the image is cropped to its box and read again (ADR-103).
 */
export interface SketchSheet {
  mode: 'sketch_sheet';
  classification: SketchClassification;
  designs: SketchDesign[];
  provider: string;
  models: { text: string; image: string };
}

/** True when pass 1 found more than one design (G2). */
export function isDesignSheet(c: SketchClassification): boolean {
  return c.designs.length > 1;
}

export interface SketchAnalysis {
  mode: 'sketch';
  reading: SketchReadingSummary;
  classification: SketchClassification;
  garments: SketchGarmentReading[];
  /** The pattern spec proposed from the reading (the user can change it before drafting). */
  spec: PatternSpec;
  /** Options the reading set, per garment key. */
  fromSketch: Record<string, string[]>;
  /** Options read but guessed (check them), per garment key. */
  unsure: Record<string, string[]>;
  notes: string[];
  provider: string;
  models: { text: string; image: string };
}

type SketchInput = {
  images: readonly AiImageInput[];
  garmentHint?: string | null;
  audience?: PatternAudience | null;
  size?: string | null;
  notes?: string | null;
  /** Labels per image (default: sketch, view 2…) — e.g. a photo given for details only. */
  labels?: readonly string[];
  /** G2: the images were cropped to this design of a design sheet. */
  design?: string | null;
};
type SketchDeps = {
  provider: AiProvider;
  recordUsage?(u: AiUsage, outcome: 'succeeded' | 'failed'): Promise<void>;
  progress?(stage: string): Promise<void>;
};

const labelled = (input: SketchInput) =>
  input.images.map((i, n) => ({
    ...i,
    label: input.labels?.[n] ?? (n === 0 ? 'sketch' : `view ${n + 1}`),
  }));

/** Pass 1 alone: who, which garments, how it is drawn, and whether it is a design sheet (G2). */
export async function classifySketch(
  input: SketchInput,
  deps: SketchDeps,
): Promise<SketchClassification> {
  await deps.progress?.('Identifying the garments');
  const c = await deps.provider.generateStructured({
    task: 'sketch_classify',
    system: SKETCH_CLASSIFY_SYSTEM,
    prompt: classifyPrompt({
      garmentHint: input.garmentHint ?? null,
      audience: input.audience ?? null,
      notes: input.notes ?? null,
      design: input.design ?? null,
    }),
    images: labelled(input),
    schema: sketchClassificationSchema,
    shapeHint: SKETCH_CLASSIFY_SHAPE,
    temperature: 0.1,
  });
  await deps.recordUsage?.(c.usage, 'succeeded');
  const out = orderGarments(c.data);
  // A cropped design is one design, whatever the model says about the edges.
  return input.design ? { ...out, designs: [] } : out;
}

/**
 * Both passes. Pass `classification` when pass 1 already ran (`classifySketch`) to skip it. A
 * design sheet read whole describes its first design (the evaluation harness does that); the
 * studio asks the user to pick one first.
 */
export async function readSketch(
  input: SketchInput & { classification?: SketchClassification },
  deps: SketchDeps,
): Promise<SketchAnalysis> {
  const images = labelled(input);
  const classification = input.classification ?? (await classifySketch(input, deps));
  await deps.progress?.('Reading the construction details');
  const d = await deps.provider.generateStructured({
    task: 'sketch_details',
    system: SKETCH_DETAILS_SYSTEM,
    prompt: detailsPrompt(classification, input.design ?? null),
    images,
    schema: sketchDetailsSchema,
    shapeHint: SKETCH_DETAILS_SHAPE,
    temperature: 0.1,
  });
  await deps.recordUsage?.(d.usage, 'succeeded');
  await deps.progress?.('Preparing the patterns');
  const out = specFromSketch(classification, d.data, {
    audience: input.audience ?? null,
    size: input.size ?? null,
  });
  if (input.design) out.reading.design = input.design;
  return {
    mode: 'sketch',
    classification,
    ...out,
    provider: deps.provider.name,
    models: deps.provider.models,
  };
}

/** Upper garments first, then full, then lower (the first becomes the spec's main garment). */
function orderGarments(c: SketchClassification): SketchClassification {
  const rank = { full: 0, upper: 1, lower: 2 } as const;
  const garments = [...c.garments].sort((a, b) => rank[a.section] - rank[b.section]);
  // A full garment with separates is unusual: keep the order the model gave for the rest.
  return { ...c, garments };
}

/** Family and starting style of a garment type. */
export function familyOf(type: SketchGarmentType): PatternFamily {
  switch (type) {
    case 'shirt':
    case 't_shirt':
    case 'polo':
    case 'blouse':
    case 'top':
    case 'tank_top':
    case 'kurta':
    case 'anarkali':
    case 'choli':
      return 'top';
    case 'lehenga':
      return 'skirt';
    case 'sherwani':
    case 'bandhgala':
    case 'nehru_jacket':
      return 'jacket';
    case 'hoodie':
    case 'sweatshirt':
    case 'jacket':
    case 'shirt_jacket':
    case 'blazer':
    case 'bomber':
    case 'coat':
    case 'waistcoat':
    case 'overcoat':
      return 'jacket';
    case 'dress':
    case 'frock':
    case 'gown':
      return 'dress';
    case 'jumpsuit':
    case 'romper':
      return 'jumpsuit';
    case 'dungarees':
    case 'shortalls':
      return 'dungarees';
    case 'skirt':
      return 'skirt';
    default:
      return 'trousers';
  }
}

function presetFor(type: SketchGarmentType, kids: boolean): PatternStyleInput {
  switch (type) {
    case 'shirt':
      return { topType: 'shirt', collar: 'shirt', closure: 'front_buttons', darts: false };
    case 't_shirt':
      return { topType: 'tshirt', neckline: 'crew', closure: 'none', darts: false };
    case 'polo':
      return {
        topType: 'tshirt',
        collar: 'shirt',
        closure: 'front_buttons',
        buttons: 3,
        darts: false,
      };
    case 'tank_top':
      return { topType: 'blouse', sleeve: 'none' };
    case 'kurta':
    case 'anarkali':
    case 'choli':
    case 'lehenga':
    case 'churidar':
    case 'salwar':
    case 'palazzo':
    case 'sharara':
    case 'gharara':
    case 'dhoti':
    case 'sherwani':
    case 'bandhgala':
      return indianDefaults(type);
    case 'nehru_jacket':
      return indianDefaults('nehru');
    case 'hoodie':
    case 'sweatshirt':
    case 'blazer':
    case 'bomber':
    case 'shirt_jacket':
      return jacketDefaults(type);
    case 'jacket':
      return jacketDefaults('shirt_jacket');
    case 'coat':
    case 'overcoat':
      // G7: a coat is drafted as an overcoat (below the knee, two-piece sleeves).
      return { ...jacketDefaults('overcoat'), lengthMm: null };
    case 'waistcoat':
      return jacketDefaults('waistcoat');
    case 'harem_pants':
      return {
        leg: 'harem',
        waistbandType: 'elastic',
        closure: 'none',
        beltLoops: 0,
        pockets: 'side_seam',
      };
    case 'frock':
      return { yoke: true, skirt: 'gathered', darts: false };
    case 'gown':
      return { length: 'floor' };
    case 'romper':
      return { length: 'shorts' };
    case 'shortalls':
      return { length: 'shorts' };
    case 'jeans':
      return {
        pockets: 'scoop',
        backPockets: 'patch',
        beltLoops: 5,
        closure: 'fly_zip',
        waistbandType: 'fitted',
        fit: 'fitted',
      };
    case 'chinos':
      return {
        pockets: 'slant',
        backPockets: 'welt',
        beltLoops: 5,
        closure: 'fly_zip',
        waistbandType: 'fitted',
      };
    case 'joggers':
      return {
        waistbandType: 'drawstring',
        closure: 'none',
        leg: 'tapered',
        pockets: 'side_seam',
        beltLoops: 0,
      };
    case 'leggings':
      return {
        waistbandType: 'elastic',
        closure: 'none',
        leg: 'slim',
        fit: 'fitted',
        pockets: 'none',
        beltLoops: 0,
      };
    case 'shorts':
      return { length: kids ? 'above_knee' : 'shorts' };
    default:
      return {};
  }
}

const KEY_FOR: Record<PatternFamily, string> = {
  top: 'top',
  jacket: 'jacket',
  dress: 'dress',
  skirt: 'skirt',
  trousers: 'bottoms',
  jumpsuit: 'jumpsuit',
  dungarees: 'dungarees',
};

/**
 * Readings → pattern spec: audience and size from who wears it (the user's choice wins), then for
 * each garment the family defaults, the type preset, and every option the checklist answered.
 * Several garments become a co-ord set sharing the body measurements.
 */
export function specFromSketch(
  c: SketchClassification,
  details: SketchDetails,
  input: { audience: PatternAudience | null; size: string | null },
): Omit<SketchAnalysis, 'mode' | 'classification' | 'provider' | 'models'> {
  const notes: string[] = [];
  // G2: only a realistic figure or a photo shows age through proportions. Croquis, dress forms,
  // flats and stylised figures are adult unless the garment type is made only for children.
  const childOnlyType = c.garments.some((g) => g.type === 'frock' || g.type === 'shortalls');
  const ageFromFigure = AGE_FROM_PROPORTIONS.includes(c.figure) || childOnlyType;
  const kidsFromReading = c.ageGroup === 'child' && ageFromFigure;
  if (c.ageGroup === 'child' && !ageFromFigure && !input.audience)
    notes.push(
      `The drawing is a ${FIGURE_LABEL[c.figure].toLowerCase()}, so its proportions do not show the wearer's age — read as adult. Choose girls or boys if it is for children`,
    );
  const readAudience: PatternAudience = kidsFromReading
    ? c.gender === 'female'
      ? 'girls'
      : 'boys'
    : c.gender === 'female'
      ? 'women'
      : c.gender === 'male'
        ? 'men'
        : 'women';
  const audience = input.audience ?? readAudience;
  if (input.audience && input.audience !== readAudience)
    notes.push(`The sketch looks like ${readAudience}; using ${input.audience} as you chose`);
  const kids = audience === 'girls' || audience === 'boys';
  const size =
    input.size && sizesFor(audience).includes(input.size)
      ? input.size
      : kids && c.ageYears && kidsFromReading
        ? kidsSizeForAge(c.ageYears)
        : DEFAULT_SIZE[audience];
  const m = measurementsFor(audience, size);
  const shoulderWidth = (m.shoulder ?? 120) * 2 + (m.neck ?? 360) / 3;

  const used = new Set<string>();
  const fromSketch: Record<string, string[]> = {};
  const unsure: Record<string, string[]> = {};
  const garments: SketchGarmentReading[] = [];
  const specs: { key: string; family: PatternFamily; style: PatternStyleInput }[] = [];
  // G4 part 2 (ADR-108): a dupatta or saree is a textile, not a pattern — listed in the spec's
  // `textiles` (bill of materials). A saree is worn over a choli and a petticoat: both are drafted.
  const isTextile = (t: SketchGarmentType) => t === 'dupatta' || t === 'saree';
  const textiles = c.garments.filter((g) => isTextile(g.type)).map((g) => g.type);
  type Entry = {
    g: SketchClassification['garments'][number];
    i: number;
    style?: PatternStyleInput;
  };
  const list: Entry[] = c.garments.map((g, i) => ({ g, i })).filter((x) => !isTextile(x.g.type));
  if (textiles.includes('saree')) {
    // A blouse worn with a saree is a choli.
    for (const x of list)
      if (x.g.type === 'blouse' || x.g.type === 'top') x.g = { ...x.g, type: 'choli' };
    if (!list.some((x) => familyOf(x.g.type) === 'top'))
      list.unshift({
        g: { type: 'choli', section: 'upper', label: 'Saree blouse', confidence: 0.5 },
        i: -1,
      });
    if (!list.some((x) => familyOf(x.g.type) === 'skirt' || familyOf(x.g.type) === 'trousers'))
      list.push({
        g: { type: 'skirt', section: 'lower', label: 'Saree petticoat', confidence: 0.5 },
        i: -1,
        style: {
          skirt: 'kali',
          kalis: 6,
          length: 'floor',
          waistband: true,
          waistbandType: 'drawstring',
          closure: 'none',
        },
      });
    notes.push(
      'Saree: drafted as the blouse (choli) and a petticoat; the saree is listed as fabric',
    );
  }
  if (!list.length) {
    list.push({ g: { type: 'kurta', section: 'upper', label: 'Kurta', confidence: 0.3 }, i: -1 });
    notes.push('Only a dupatta was read: a kurta is drafted to go with it — check the garment');
  }
  if (textiles.includes('dupatta'))
    notes.push('Dupatta: listed in the bill of materials (bought or woven to size, no pattern)');
  list.splice(4);
  list.forEach(({ g, i, style: extra }, j) => {
    const family = familyOf(g.type);
    const d =
      i < 0 ? undefined : (details.garments.find((x) => x.index === i) ?? details.garments[i]);
    const key =
      j === 0 ? 'main' : uniqueKey(g.type === 'shorts' ? 'shorts' : KEY_FOR[family], used);
    used.add(key);
    const style: Record<string, unknown> = {
      ...defaultStyle(family, audience),
      ...presetFor(g.type, kids),
      ...extra,
    };
    const read: string[] = [];
    for (const [k, v] of Object.entries(d?.style ?? {})) {
      if (v === null || v === undefined || (Array.isArray(v) && !v.length)) continue;
      style[k] = v;
      read.push(k);
    }
    layersFromReading(family, style);
    fixStyle(family, style, notes, g.label);
    // Lengths from the drawn proportions (when no length option was read).
    const p = d?.proportions ?? {};
    if (!read.includes('length')) {
      if ((family === 'top' || family === 'jacket') && p.lengthToShoulder) {
        const L = Math.round(p.lengthToShoulder * shoulderWidth);
        if (L > 150 && L < 1400) {
          style['lengthMm'] = L;
          read.push('lengthMm');
        }
      } else if (family === 'dress' && p.skirtToBodice) {
        const skirt = Math.round(p.skirtToBodice * (20 + (m.back_length ?? 410)));
        if (skirt > 150 && skirt < (m.waist_to_floor ?? 1040)) {
          style['lengthMm'] = skirt;
          read.push('lengthMm');
        }
      } else if (family === 'trousers' && p.lengthToHip) {
        const L = Math.round(p.lengthToHip * ((m.hip ?? 900) / 2));
        if (L > 150 && L < (m.waist_to_floor ?? 1040) + 20) {
          style['lengthMm'] = L;
          read.push('lengthMm');
        }
      }
    }
    if (
      !read.includes('sleeve') &&
      p.sleeveToShoulder &&
      style['sleeve'] &&
      style['sleeve'] !== 'none'
    ) {
      const S = Math.round(p.sleeveToShoulder * shoulderWidth);
      if (S > 60 && S < 900) {
        style['sleeveLengthMm'] = S;
        read.push('sleeveLengthMm');
      }
    }
    fromSketch[key] = read;
    unsure[key] = [...new Set(d?.unsure ?? [])].filter((k) => read.includes(k));
    // G2: structured leftovers; free-text details (older answers) become "by hand" entries.
    const seen = new Set<string>();
    const leftovers: UnsupportedFeature[] = [
      ...(d?.unsupported ?? []),
      ...(d?.details ?? []).map((feature) => ({
        feature,
        where: '',
        suggestion: 'by_hand' as const,
      })),
    ].filter((u) => {
      const k = u.feature.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    garments.push({
      key,
      type: g.type,
      section: g.section,
      family,
      label: g.label,
      confidence: g.confidence,
      details: leftovers.map((u) => u.feature),
      unsupported: leftovers,
    });
    // G5 part 2: recipe steps the AI proposed (validated; always `proposed`, rule 3).
    const steps = aiSteps(d?.steps ?? [], family, style);
    if (steps.length) {
      style['recipe'] = [...((style['recipe'] as RecipeStep[] | undefined) ?? []), ...steps];
      notes.push(
        `${g.label}: ${steps.length} AI-proposed recipe step${steps.length > 1 ? 's' : ''} — check ${steps.length > 1 ? 'them' : 'it'} in Style → Recipe`,
      );
    }
    specs.push({ key, family, style: style as PatternStyleInput });
    if (leftovers.length)
      notes.push(
        `${g.label} — not drafted (add by hand): ${leftovers.map((u) => u.feature).join('; ')}`,
      );
  });
  const [main, ...rest] = specs;
  const spec = patternSpecSchema.parse({
    family: main!.family,
    audience,
    size,
    body: {},
    style: main!.style,
    garments: rest.map((r) => ({ key: r.key, family: r.family, style: r.style })),
    ...(textiles.length ? { textiles: [...new Set(textiles)].map((kind) => ({ kind })) } : {}),
  });
  if (c.confidence < 0.5)
    notes.push('The sketch was hard to read — check the garment types and every option');
  return {
    reading: {
      family: main!.family,
      label: c.label,
      audience: readAudience,
      confidence: c.confidence,
      description: c.description,
      details: garments.flatMap((g) => g.details),
      uncertain: details.uncertain,
      unsupported: garments.flatMap((g) => g.unsupported.map((u) => ({ ...u, garment: g.label }))),
      figure: c.figure,
      textNotes: c.textNotes,
      design: null,
    },
    garments,
    spec,
    fromSketch,
    unsure,
    notes,
  };
}

function uniqueKey(base: string, used: Set<string>): string {
  let k = base;
  for (let i = 2; used.has(k) || k === 'main'; i++) k = `${base}_${i}`;
  return k;
}

/**
 * G6 (ADR-112): the reading's layer answers (overskirt, underskirt, cape…) as `layers`; the answer
 * keys are removed. A cape needs an upper garment; skirt layers a skirt (the drafting engine notes
 * it when a garment has none).
 */
export function layersFromReading(family: PatternFamily, style: Record<string, unknown>) {
  const sheer = style['layerSheer'] === true;
  const layers: Record<string, unknown>[] = [];
  const over = style['overskirt'];
  if (typeof over === 'string' && over !== 'none' && family !== 'trousers')
    layers.push({
      id: 'o',
      kind: 'overskirt',
      shape: over,
      open: style['overskirtOpen'] === true ? 'front' : 'none',
      fabric: sheer ? 'sheer' : 'self',
    });
  if (style['underskirt'] === true && family !== 'trousers' && !style['canCan'])
    layers.push({ id: 'u', kind: 'underskirt', fabric: 'tulle' });
  const cape = style['cape'];
  if (typeof cape === 'string' && cape !== 'none' && family !== 'skirt' && family !== 'trousers')
    layers.push({
      id: 'c',
      kind: 'cape',
      fullness: cape,
      open: style['capeOpen'] === 'back' ? 'back' : 'front',
      ...(typeof style['capeLength'] === 'string' ? { length: style['capeLength'] } : {}),
      fabric: sheer ? 'sheer' : 'self',
    });
  // G6 part 2: ruching as a drape layer, bows / flowers / rosettes as ornaments.
  const pieces = piecesFor(family, style);
  const bodice = pieces.includes('bodice_front')
    ? 'bodice_front'
    : pieces.includes('front')
      ? 'front'
      : null;
  const back = pieces.includes('bodice_back')
    ? 'bodice_back'
    : pieces.includes('back')
      ? 'back'
      : null;
  const skirtP = pieces.includes('skirt_front') ? 'skirt_front' : null;
  const ruching = style['ruching'];
  const drapeOn = ruching === 'bodice' ? bodice : ruching === 'skirt' ? skirtP : null;
  if (drapeOn)
    layers.push({
      id: 'd',
      kind: 'drape',
      piece: drapeOn,
      direction: style['ruchingDirection'] === 'top_bottom' ? 'top_bottom' : 'side_seams',
    });
  const SPOT = {
    front_waist: { piece: bodice, at: { landmark: 'cf_waist' } },
    back_waist: { piece: back, at: { landmark: 'cf_waist' } },
    waist: { piece: bodice, at: { landmark: 'side_waist', offset: { x: -40, y: -20 } } },
    shoulder: { piece: bodice, at: { seam: 'shoulder', at: 0.6, offset: { x: 0, y: 30 } } },
    neckline: { piece: bodice, at: { seam: 'neck', at: 0.6, offset: { x: 10, y: 20 } } },
    skirt: { piece: skirtP, at: { landmark: 'side_hem', offset: { x: -60, y: -150 } } },
  } as const;
  const ornaments: Record<string, unknown>[] = [];
  const addO = (kind: string, where: unknown, sizeMm: number) => {
    const spot = typeof where === 'string' ? SPOT[where as keyof typeof SPOT] : undefined;
    if (spot?.piece)
      ornaments.push({
        id: `${kind[0]}${ornaments.length + 1}`,
        kind,
        piece: spot.piece,
        at: spot.at,
        sizeMm,
      });
  };
  addO('bow', style['bow'], style['bow'] === 'back_waist' ? 250 : 150);
  addO('flower', style['flowers'], 110);
  addO('rosette', style['rosette'], 90);
  for (const k of [
    'overskirt',
    'overskirtOpen',
    'underskirt',
    'cape',
    'capeOpen',
    'capeLength',
    'layerSheer',
    'ruching',
    'ruchingDirection',
    'bow',
    'flowers',
    'rosette',
  ])
    delete style[k];
  if (layers.length) style['layers'] = layers;
  if (ornaments.length) style['ornaments'] = ornaments;
}

/** The drafting templates a garment of this family and style has (what AI steps may name). */
function piecesFor(family: PatternFamily, style: Record<string, unknown>): string[] {
  const waisted =
    (family === 'dress' && style['waistSeam'] !== false && !style['yoke']) ||
    (family === 'top' && style['topType'] === 'kurta' && style['skirt'] === 'kali');
  const sleeve = style['sleeve'] && style['sleeve'] !== 'none' ? ['sleeve'] : [];
  switch (family) {
    case 'skirt':
      return ['skirt_front', 'skirt_back'];
    case 'trousers':
    case 'dungarees':
      return ['trouser_front', 'trouser_back'];
    case 'jumpsuit':
      return ['bodice_front', 'bodice_back', 'trouser_front', 'trouser_back', ...sleeve];
    default:
      return waisted
        ? ['bodice_front', 'bodice_back', 'skirt_front', 'skirt_back', ...sleeve]
        : ['front', 'back', ...sleeve];
  }
}

/** Proposed recipe steps from the reading: valid ones only, numbered `ai1…`, at most 6. */
export function aiSteps(
  raw: readonly unknown[],
  family: PatternFamily,
  style: Record<string, unknown>,
): RecipeStep[] {
  const pieces = piecesFor(family, style);
  const taken = new Set(((style['recipe'] as RecipeStep[] | undefined) ?? []).map((x) => x.id));
  const out: RecipeStep[] = [];
  let n = 0;
  for (const x of raw) {
    if (out.length >= 6) break;
    if (!x || typeof x !== 'object') continue;
    let id = `ai${++n}`;
    while (taken.has(id)) id = `ai${++n}`;
    const r = recipeStepSchema.safeParse({ ...x, id, source: 'ai', status: 'proposed' });
    if (!r.success || !pieces.includes(r.data.piece)) continue;
    if (r.data.op === 'join' && !pieces.includes(r.data.with)) continue;
    taken.add(id);
    out.push(r.data);
  }
  return out;
}

/** Options that do not apply to the family, and combinations the engine needs. */
function fixStyle(
  family: PatternFamily,
  style: Record<string, unknown>,
  notes: string[],
  label: string,
) {
  const bottoms = family === 'trousers' || family === 'skirt';
  if (family !== 'top') delete style['topType'];
  if (family !== 'jacket') delete style['jacketType'];
  // G3: waist positions belong to dresses, hems / trains / slits to dresses and skirts, straps
  // to strapless and sweetheart tops.
  // (G4: a kurta with kalis is an anarkali — it has a waist position too.)
  if (family !== 'dress' && !(family === 'top' && style['topType'] === 'kurta'))
    delete style['waistPosition'];
  if (family !== 'dress' && family !== 'skirt')
    for (const k of ['hemLine', 'train']) delete style[k];
  if (
    family !== 'dress' &&
    family !== 'skirt' &&
    style['topType'] !== 'kurta' &&
    style['jacketType'] !== 'sherwani'
  )
    delete style['slit'];
  // G4: kalis and can-can only on kali skirts; cups and back style only where there is a bodice.
  if (style['skirt'] !== 'kali') for (const k of ['kalis', 'canCan']) delete style[k];
  if (style['kalis'] === null) delete style['kalis'];
  if (bottoms) for (const k of ['backStyle', 'cups']) delete style[k];
  if (!['strapless', 'sweetheart'].includes(String(style['neckline']))) delete style['straps'];
  // G3 part 2: one-shoulder side only with that neckline; shaping and sleeve cut only where there
  // is a bodice.
  if (style['neckline'] !== 'one_shoulder') delete style['shoulderSide'];
  if (bottoms) for (const k of ['bodiceSeams', 'sleeveCut']) delete style[k];
  if (
    ['strapless', 'sweetheart', 'halter', 'one_shoulder'].includes(String(style['neckline'])) &&
    style['sleeve'] &&
    style['sleeve'] !== 'none'
  ) {
    style['sleeve'] = 'none';
    notes.push(`${label}: a ${String(style['neckline'])} top has no set-in sleeves — left off`);
  }
  if (style['sleeve'] === 'none') delete style['sleeveCut'];
  if (bottoms)
    for (const k of [
      'neckline',
      'collar',
      'sleeve',
      'sleeveStyle',
      'cuff',
      'yoke',
      'placket',
      'hemShape',
      'backPleat',
    ])
      delete style[k];
  if (family === 'trousers' || family === 'jumpsuit' || family === 'dungarees') {
    if (style['closure'] === 'back_zip' && family === 'trousers') style['closure'] = 'fly_zip';
  } else if (style['closure'] === 'fly_zip')
    style['closure'] = family === 'skirt' ? 'side_zip' : 'back_zip';
  if (style['collar'] === 'shirt' || style['collar'] === 'camp' || style['collar'] === 'notched') {
    if (
      style['closure'] !== 'front_buttons' &&
      family !== 'skirt' &&
      !(family === 'jacket' && style['closure'] === 'front_zip')
    ) {
      style['closure'] = 'front_buttons';
      notes.push(
        `${label}: a ${String(style['collar'])} collar needs a front opening — front buttons added`,
      );
    }
  }
  // A fitted waistband needs an opening; elastic and drawstring waists pull on.
  if (bottoms && style['waistband'] !== false) {
    const t = style['waistbandType'];
    if ((t === 'fitted' || t === undefined) && (style['closure'] === 'none' || !style['closure']))
      style['waistbandType'] = 'elastic';
  }
  if (typeof style['buttons'] === 'number' && style['buttons'] === 0) style['buttons'] = null;
}

// ── compatibility (analyses stored before ADR-061) ───────────────────────────

/** Normalises a stored analysis result: old single-pass results had arrays, not per-garment maps. */
export function sketchHighlights(result: { fromSketch?: unknown; unsure?: unknown }): {
  fromSketch: Record<string, string[]>;
  unsure: Record<string, string[]>;
} {
  const norm = (v: unknown): Record<string, string[]> =>
    Array.isArray(v)
      ? { main: v as string[] }
      : v && typeof v === 'object'
        ? (v as Record<string, string[]>)
        : {};
  return { fromSketch: norm(result.fromSketch), unsure: norm(result.unsure) };
}
