import {
  type PatternAudience,
  type PatternFamily,
  type PatternSpec,
  type PatternStyle,
  patternStyleSchema,
  type PatternStyleInput,
} from '@ai-designer/garment-model';

import { defaultStyle, indianDefaults, jacketDefaults } from './resolve.js';

/**
 * The garments a designer names (ADR-124): shirt, T-shirt, dress, frock, gown, jeans… Each is drafted
 * by one of the engine's families with its own starting style. The same list is used by the AI
 * reading and by the garment drop-downs; the chosen one is kept in the spec (`garmentType`).
 */
export const GARMENT_TYPES = [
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
export type GarmentType = (typeof GARMENT_TYPES)[number];

/** The drafting family of a garment type. */
export function garmentFamily(type: GarmentType): PatternFamily {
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

/** The starting style of a garment type, over its family defaults. */
export function garmentPreset(type: GarmentType, kids: boolean): PatternStyleInput {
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

/** What the drop-downs show, grouped. (Dupatta and saree are textiles, not drafted garments.) */
export const GARMENT_TYPE_GROUPS: readonly {
  label: string;
  types: readonly { type: GarmentType; label: string }[];
}[] = [
  {
    label: 'Dresses',
    types: [
      { type: 'dress', label: 'Dress' },
      { type: 'frock', label: 'Frock' },
      { type: 'gown', label: 'Gown' },
    ],
  },
  {
    label: 'Tops',
    types: [
      { type: 'top', label: 'Top' },
      { type: 'shirt', label: 'Shirt' },
      { type: 't_shirt', label: 'T-shirt' },
      { type: 'polo', label: 'Polo shirt' },
      { type: 'blouse', label: 'Blouse' },
      { type: 'tank_top', label: 'Tank top' },
    ],
  },
  { label: 'Skirts', types: [{ type: 'skirt', label: 'Skirt' }] },
  {
    label: 'Trousers and shorts',
    types: [
      { type: 'trousers', label: 'Trousers' },
      { type: 'jeans', label: 'Jeans' },
      { type: 'chinos', label: 'Chinos' },
      { type: 'joggers', label: 'Joggers' },
      { type: 'leggings', label: 'Leggings' },
      { type: 'shorts', label: 'Shorts' },
      { type: 'harem_pants', label: 'Harem pants' },
      { type: 'palazzo', label: 'Palazzo' },
    ],
  },
  {
    label: 'One-piece',
    types: [
      { type: 'jumpsuit', label: 'Jumpsuit' },
      { type: 'romper', label: 'Romper' },
      { type: 'dungarees', label: 'Dungarees' },
      { type: 'shortalls', label: 'Shortalls' },
    ],
  },
  {
    label: 'Jackets and outerwear',
    types: [
      { type: 'jacket', label: 'Jacket' },
      { type: 'shirt_jacket', label: 'Shirt jacket' },
      { type: 'blazer', label: 'Blazer' },
      { type: 'waistcoat', label: 'Waistcoat' },
      { type: 'hoodie', label: 'Hoodie' },
      { type: 'sweatshirt', label: 'Sweatshirt' },
      { type: 'bomber', label: 'Bomber jacket' },
      { type: 'coat', label: 'Coat' },
      { type: 'overcoat', label: 'Overcoat' },
    ],
  },
  {
    label: 'Indian wear',
    types: [
      { type: 'kurta', label: 'Kurta' },
      { type: 'anarkali', label: 'Anarkali' },
      { type: 'choli', label: 'Choli' },
      { type: 'lehenga', label: 'Lehenga' },
      { type: 'salwar', label: 'Salwar' },
      { type: 'churidar', label: 'Churidar' },
      { type: 'sharara', label: 'Sharara' },
      { type: 'gharara', label: 'Gharara' },
      { type: 'dhoti', label: 'Dhoti pants' },
      { type: 'sherwani', label: 'Sherwani' },
      { type: 'bandhgala', label: 'Bandhgala' },
      { type: 'nehru_jacket', label: 'Nehru jacket' },
    ],
  },
];

export const GARMENT_TYPE_LABEL: Readonly<Partial<Record<GarmentType, string>>> =
  Object.fromEntries(GARMENT_TYPE_GROUPS.flatMap((g) => g.types.map((t) => [t.type, t.label])));

const isGarmentType = (t: unknown): t is GarmentType =>
  typeof t === 'string' && Object.hasOwn(GARMENT_TYPE_LABEL, t);

const SHORT = ['shorts', 'mini', 'above_knee', 'knee'];
/** Legs that make trousers another garment. */
const NAMED_LEGS: Partial<Record<PatternStyle['leg'], GarmentType>> = {
  harem: 'harem_pants',
  extra_wide: 'palazzo',
  churidar: 'churidar',
  salwar: 'salwar',
  sharara: 'sharara',
  gharara: 'gharara',
  dhoti: 'dhoti',
};

/** The garment a style is, from its options alone (specs without a stored type). */
function detect(family: PatternFamily, s: PatternStyle, audience: PatternAudience): GarmentType {
  const short = SHORT.includes(s.length);
  switch (family) {
    case 'top':
      if (s.topType === 'kurta') return s.skirt === 'kali' ? 'anarkali' : 'kurta';
      if (s.topType === 'tshirt') return s.collar === 'shirt' ? 'polo' : 't_shirt';
      return s.topType;
    case 'jacket':
      return s.jacketType === 'nehru' ? 'nehru_jacket' : s.jacketType;
    case 'trousers':
      return NAMED_LEGS[s.leg] ?? (short ? 'shorts' : 'trousers');
    case 'jumpsuit':
      return short ? 'romper' : 'jumpsuit';
    case 'dungarees':
      return short ? 'shortalls' : 'dungarees';
    case 'skirt':
      return s.skirt === 'kali' ? 'lehenga' : 'skirt';
    case 'dress':
      return audience === 'girls' && s.yoke ? 'frock' : 'dress';
  }
}

/** Types that only differ by name or finish from the detected one; the stored choice tells them apart. */
const SAME_CUT: readonly (readonly GarmentType[])[] = [
  ['blouse', 'top', 'tank_top'],
  ['shirt_jacket', 'jacket'],
  ['overcoat', 'coat'],
  ['dress', 'frock', 'gown'],
  ['trousers', 'jeans', 'chinos', 'joggers', 'leggings'],
];

type Typed = Pick<PatternSpec, 'family' | 'style' | 'audience'> & {
  garmentType?: string | undefined;
};

/** Which garment a spec is: the one chosen, while its style still is that garment. */
export function garmentTypeOf(spec: Typed): GarmentType {
  const found = detect(spec.family, spec.style, spec.audience);
  const kept = spec.garmentType;
  if (!isGarmentType(kept) || kept === found) return found;
  return SAME_CUT.some((g) => g.includes(kept) && g.includes(found)) ? kept : found;
}

/**
 * The spec as another garment: the family's defaults and the type's own style. Within a family the
 * other options stay as they were (neckline, sleeves…), except what the previous type had set.
 */
export function withGarmentType<T extends Typed>(spec: T, type: GarmentType): T {
  const family = garmentFamily(type);
  const kids = spec.audience === 'girls' || spec.audience === 'boys';
  const base = patternStyleSchema.parse(defaultStyle(family, spec.audience));
  const preset = garmentPreset(type, kids);
  let start: PatternStyleInput;
  if (family === spec.family) {
    const undo = Object.fromEntries(
      Object.keys(garmentPreset(garmentTypeOf(spec), kids)).map((k) => [
        k,
        base[k as keyof PatternStyle],
      ]),
    );
    start = { ...spec.style, ...undo };
  } else {
    const { layers: _l, ornaments: _o, recipe: _r, ...style } = spec.style;
    start = {
      ...style,
      ...base,
      // Carried over where the new garment has them.
      ...(family === 'skirt' || family === 'trousers'
        ? {}
        : { neckline: style.neckline, sleeve: style.sleeve }),
      ...defaultStyle(family, spec.audience),
      fit: style.fit,
    };
  }
  return {
    ...spec,
    family,
    garmentType: type,
    style: patternStyleSchema.parse({ ...start, ...preset, lengthMm: null, sleeveLengthMm: null }),
  };
}
