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
  garmentSpec,
  garmentsOf,
  HemShapeOptions,
  JacketTypeOptions,
  LapelOptions,
  LegShapeOptions,
  LengthOptions,
  NecklineOptions,
  type PatternSpec,
  patternSpecSchema,
  PlacketOptions,
  PleatOptions,
  PocketOptions,
  SkirtShapeOptions,
  SleeveLengthOptions,
  SleeveStyleOptions,
  TopTypeOptions,
  WaistbandTypeOptions,
} from '@ai-designer/garment-model';

import { draftPattern } from './draft-pattern.js';

/**
 * The part library (ADR-073): a garment is made of a known set of parts — collar, sleeves, cuffs,
 * front, back, pockets, waistband, legs… — and each part comes in a known set of styles. The
 * editor recognises the part under the cursor from the piece's drafting template and offers its
 * styles; picking one redrafts the garment with it (no AI). Previews are drafted outlines.
 */

export type PartId =
  | 'collar'
  | 'sleeve'
  | 'cuff'
  | 'front'
  | 'back'
  | 'yoke'
  | 'skirt'
  | 'legs'
  | 'waistband'
  | 'pocket'
  | 'hood'
  | 'placket';

export interface PartInfo {
  id: PartId;
  /** "Collar" */
  title: string;
  /** Garment key in the spec (`main` or a set garment). */
  garment: string;
  /** Style settings of this part, in the order offered. */
  keys: string[];
}

export const PART_TITLES: Record<PartId, string> = {
  collar: 'Collar',
  sleeve: 'Sleeve',
  cuff: 'Cuff',
  front: 'Front',
  back: 'Back',
  yoke: 'Yoke',
  skirt: 'Skirt',
  legs: 'Legs',
  waistband: 'Waistband',
  pocket: 'Pockets',
  hood: 'Hood',
  placket: 'Placket',
};

/** Which part a drafting template belongs to. */
export function partOfTemplate(template: string): { id: PartId; garment: string } | null {
  const garment = template.includes('.') ? template.slice(0, template.indexOf('.')) : 'main';
  const t = template.slice(template.lastIndexOf('.') + 1);
  const id: PartId | null = /^collar/.test(t)
    ? 'collar'
    : /^(sleeve|lining_sleeve)$/.test(t)
      ? 'sleeve'
      : /^(cuff|sleeve_band|rib_cuff)$/.test(t)
        ? 'cuff'
        : /^(front|bodice_front|frock_front|lining_front|facing_front|bib_front)$/.test(t)
          ? 'front'
          : /^(back|bodice_back|frock_back|lining_back|facing_back|bib_back)$/.test(t)
            ? 'back'
            : /^yoke/.test(t)
              ? 'yoke'
              : /^(skirt_|tier_)|^kali$/.test(t)
                ? 'skirt'
                : /^trouser_/.test(t)
                  ? 'legs'
                  : /^(waistband|rib_hem)$/.test(t)
                    ? 'waistband'
                    : /pocket|welt|pocket_bag/.test(t)
                      ? 'pocket'
                      : /^hood/.test(t)
                        ? 'hood'
                        : /placket/.test(t)
                          ? 'placket'
                          : null;
  return id ? { id, garment } : null;
}

/** The style settings each part offers, by garment family. */
const KEYS: Record<PartId, (family: string) => string[]> = {
  collar: (f) => (f === 'jacket' ? ['collar', 'lapel', 'jacketType'] : ['collar']),
  sleeve: () => ['sleeve', 'sleeveStyle', 'sleeveCut', 'cuff'],
  cuff: () => ['cuff', 'sleeve'],
  front: (f) =>
    f === 'trousers' || f === 'skirt'
      ? ['pockets']
      : f === 'jacket'
        ? [
            'jacketType',
            'collar',
            'lapel',
            'closure',
            'breasted',
            'pockets',
            'hemShape',
            'slit',
            'fit',
          ]
        : f === 'top'
          ? [
              'topType',
              'neckline',
              'collar',
              'closure',
              'fit',
              'hemShape',
              'darts',
              'cups',
              'pockets',
            ]
          : [
              'neckline',
              'shoulderSide',
              'straps',
              'collar',
              'closure',
              'fit',
              'bodiceSeams',
              'darts',
              'pockets',
              'waistPosition',
            ],
  back: (f) =>
    f === 'top'
      ? ['yoke', 'backPleat', 'backStyle', 'hemShape', 'fit']
      : f === 'jacket'
        ? ['hood', 'backBelt', 'fit']
        : ['closure', 'backStyle', 'fit'],
  yoke: () => ['yoke', 'backPleat'],
  skirt: () => ['skirt', 'kalis', 'canCan', 'length', 'hemLine', 'train', 'slit', 'pockets'],
  legs: () => ['leg', 'length', 'fit', 'pockets', 'backPockets', 'pleats', 'turnUps'],
  waistband: () => ['waistbandType', 'beltLoops', 'sideAdjusters'],
  pocket: (f) => (f === 'trousers' || f === 'dungarees' ? ['pockets', 'backPockets'] : ['pockets']),
  hood: () => ['hood'],
  placket: () => ['placket', 'closure'],
};

/** Style settings that draw another part's pieces. */
const KEY_PART: Record<string, PartId> = {
  collar: 'collar',
  cuff: 'cuff',
  hood: 'hood',
  yoke: 'yoke',
  pockets: 'pocket',
  backPockets: 'pocket',
  placket: 'placket',
  skirt: 'skirt',
};

const OPTIONS: Record<string, readonly (string | boolean | number)[]> = {
  collar: CollarOptions,
  jacketType: JacketTypeOptions,
  sleeve: SleeveLengthOptions,
  sleeveStyle: SleeveStyleOptions,
  cuff: CuffOptions,
  topType: TopTypeOptions,
  neckline: NecklineOptions,
  closure: ClosureOptions,
  fit: FitOptions,
  hemShape: HemShapeOptions,
  darts: [true, false],
  pockets: PocketOptions,
  yoke: [true, false],
  backPleat: [true, false],
  hood: [true, false],
  skirt: SkirtShapeOptions,
  length: LengthOptions,
  leg: LegShapeOptions,
  backPockets: BackPocketOptions,
  pleats: PleatOptions,
  turnUps: [true, false],
  waistbandType: WaistbandTypeOptions,
  beltLoops: [0, 5, 7],
  placket: PlacketOptions,
  lapel: LapelOptions,
  breasted: BreastedOptions,
  backBelt: [true, false],
  sideAdjusters: [true, false],
  straps: StrapOptions,
  waistPosition: WaistPositionOptions,
  hemLine: HemLineOptions,
  train: TrainOptions,
  slit: SlitOptions,
  bodiceSeams: BodiceSeamOptions,
  sleeveCut: SleeveCutOptions,
  shoulderSide: ShoulderSideOptions,
  kalis: [8, 12, 16, 24],
  canCan: [true, false],
  backStyle: BackStyleOptions,
  cups: [true, false],
};

export const KEY_LABELS: Record<string, string> = {
  collar: 'Collar',
  jacketType: 'Jacket type',
  sleeve: 'Length',
  sleeveStyle: 'Style',
  cuff: 'Cuff',
  topType: 'Type',
  neckline: 'Neckline',
  closure: 'Opening',
  fit: 'Fit',
  hemShape: 'Hem',
  darts: 'Darts',
  pockets: 'Pockets',
  yoke: 'Yoke',
  backPleat: 'Back pleat',
  hood: 'Hood',
  skirt: 'Shape',
  length: 'Length',
  leg: 'Leg shape',
  backPockets: 'Back pockets',
  pleats: 'Pleats',
  turnUps: 'Turn-ups',
  waistbandType: 'Type',
  beltLoops: 'Belt loops',
  placket: 'Placket',
  lapel: 'Lapel',
  breasted: 'Fastening',
  backBelt: 'Back belt',
  sideAdjusters: 'Side adjusters',
  straps: 'Straps',
  waistPosition: 'Waist',
  hemLine: 'Hem line',
  train: 'Train',
  slit: 'Slit',
  bodiceSeams: 'Shaping',
  sleeveCut: 'Sleeve cut',
  shoulderSide: 'Shoulder',
  kalis: 'Kalis',
  canCan: 'Can-can',
  backStyle: 'Back',
  cups: 'Bust cups',
};

const VALUE_LABELS: Record<string, string> = {
  none: 'None',
  peter_pan: 'Peter Pan',
  shirt: 'Shirt',
  mandarin: 'Mandarin',
  camp: 'Camp (revere)',
  notched: 'Notched lapel',
  peak: 'Peak lapel',
  shawl: 'Shawl collar',
  single: 'Single-breasted',
  double: 'Double-breasted',
  waistcoat: 'Waistcoat',
  overcoat: 'Overcoat',
  two_piece: 'Two-piece (tailored)',
  harem: 'Harem',
  extra_wide: 'Extra wide',
  welt: 'Welt',
  pointed: 'Pointed (waistcoat)',
  sweetheart: 'Sweetheart',
  strapless: 'Strapless',
  off_shoulder: 'Off-shoulder',
  halter: 'Halter',
  high_neck: 'High neck',
  plunge: 'Plunge',
  keyhole: 'Keyhole',
  spaghetti: 'Spaghetti',
  wide: 'Wide',
  natural: 'Natural',
  empire: 'Empire',
  dropped: 'Dropped',
  basque: 'Basque (V)',
  level: 'Level',
  high_low: 'High-low',
  sweep: 'Sweep train',
  court: 'Court train',
  chapel: 'Chapel train',
  side: 'Side',
  front: 'Front',
  back: 'Back',
  gored: 'Gored (6 panels)',
  trumpet: 'Trumpet',
  mermaid: 'Mermaid',
  ball_gown: 'Ball gown',
  flutter: 'Flutter',
  bell: 'Bell',
  cape: 'Cape',
  one_shoulder: 'One-shoulder',
  cowl: 'Cowl',
  lacing: 'Lace-up back',
  darts: 'Darts',
  princess_shoulder: 'Princess (shoulder)',
  princess_armhole: 'Princess (armhole)',
  corset: 'Corset (boned)',
  set_in: 'Set-in',
  raglan: 'Raglan',
  kimono: 'Kimono',
  left: 'Left',
  right: 'Right',
  shirt_jacket: 'Shirt jacket',
  v_neck: 'V-neck',
  back_zip: 'Back zip',
  side_zip: 'Side zip',
  front_buttons: 'Front buttons',
  fly_zip: 'Fly zip',
  front_zip: 'Front zip',
  side_buttons: 'Side buttons',
  three_quarter: '¾',
  a_line: 'A-line',
  half_circle: 'Half circle',
  above_knee: 'Above knee',
  side_seam: 'In the side seam',
  elastic_back: 'Elastic back',
  grown_on: 'Grown-on',
  tshirt: 'T-shirt',
  kurta: 'Kurta',
  choli: 'Choli',
  kali: 'Kalis',
  round_slit: 'Round with slit',
  v_placket: 'V with placket',
  front_hooks: 'Front hooks',
  back_hooks: 'Back hooks',
  standard: 'Standard',
  deep: 'Deep U back',
  tie_back: 'Tie back (dori)',
  churidar: 'Churidar',
  salwar: 'Salwar',
  sharara: 'Sharara',
  gharara: 'Gharara',
  dhoti: 'Dhoti',
  sherwani: 'Sherwani',
  bandhgala: 'Bandhgala',
  nehru: 'Nehru jacket',
};

export const optionLabel = (key: string, v: string | boolean | number): string => {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return v === 0 ? 'None' : String(v);
  if (key === 'cuff' && v === 'shirt') return 'Shirt cuff';
  if (key === 'collar' && v === 'shirt') return 'Shirt collar';
  return VALUE_LABELS[v] ?? v.charAt(0).toUpperCase() + v.slice(1).replaceAll('_', ' ');
};

export interface PartStyleGroup {
  key: string;
  label: string;
  current: string | boolean | number;
  options: { value: string | boolean | number; label: string }[];
}

/** The part a piece belongs to, with the style settings it offers. */
export function partInfo(spec: PatternSpec, template: string | null | undefined): PartInfo | null {
  if (!template) return null;
  const p = partOfTemplate(template);
  if (!p) return null;
  const parsed = patternSpecSchema.parse(spec);
  if (!garmentsOf(parsed).some((g) => g.key === p.garment)) return null;
  const gs = garmentSpec(parsed, p.garment);
  return {
    id: p.id,
    title: PART_TITLES[p.id],
    garment: p.garment,
    keys: KEYS[p.id](gs.family).filter((k) => k in OPTIONS),
  };
}

/** The styles a part offers now (current value of each setting). */
export function partStyles(spec: PatternSpec, part: PartInfo): PartStyleGroup[] {
  const gs = garmentSpec(patternSpecSchema.parse(spec), part.garment);
  const style = gs.style as Record<string, unknown>;
  return part.keys.map((key) => ({
    key,
    label: KEY_LABELS[key] ?? key,
    current: style[key] as string | boolean | number,
    options: OPTIONS[key]!.map((value) => ({ value, label: optionLabel(key, value) })),
  }));
}

/** The spec with one style setting of one garment changed. */
export function withPartStyle(
  spec: PatternSpec,
  garment: string,
  key: string,
  value: string | boolean | number,
): PatternSpec {
  const s = patternSpecSchema.parse(spec);
  if (garment === 'main')
    return patternSpecSchema.parse({ ...s, style: { ...s.style, [key]: value } });
  return patternSpecSchema.parse({
    ...s,
    garments: s.garments.map((g) =>
      g.key === garment ? { ...g, style: { ...g.style, [key]: value } } : g,
    ),
  });
}

/**
 * Drafted outlines of a part with a style setting changed (thumbnails and previews). Returns the
 * pieces of the same part, by template.
 */
export function partPreview(
  spec: PatternSpec,
  part: PartInfo,
  key: string,
  value: string | boolean | number,
): { template: string; name: string; outline: { x: number; y: number }[] }[] {
  let draft;
  try {
    draft = draftPattern(withPartStyle(spec, part.garment, key, value));
  } catch {
    return [];
  }
  const out: { template: string; name: string; outline: { x: number; y: number }[] }[] = [];
  for (const pt of draft.parts)
    for (const pc of pt.pieces) {
      const info = partOfTemplate(pc.template);
      // A setting that belongs to another part (the sleeve's cuff, the front's collar) shows it too.
      const also = KEY_PART[key];
      if (info && (info.id === part.id || info.id === also) && info.garment === part.garment)
        out.push({ template: pc.template, name: pc.name, outline: pc.outline });
    }
  return out;
}

// ── the library: every part a garment offers, and what a style changes elsewhere ─────────────

/** Parts each garment family offers in the library, in the order shown. */
const PARTS_BY_FAMILY: Record<string, PartId[]> = {
  top: ['collar', 'front', 'back', 'yoke', 'sleeve', 'cuff', 'pocket', 'placket'],
  dress: ['collar', 'front', 'back', 'sleeve', 'cuff', 'skirt', 'pocket'],
  jacket: ['collar', 'front', 'back', 'sleeve', 'cuff', 'pocket', 'hood'],
  skirt: ['skirt', 'waistband', 'pocket'],
  trousers: ['legs', 'waistband', 'pocket'],
  jumpsuit: ['collar', 'front', 'back', 'sleeve', 'legs', 'pocket'],
  dungarees: ['legs', 'waistband', 'pocket'],
};

/** A part of one garment of the spec, whether or not it is drafted now (a collar can be added). */
export function partFor(spec: PatternSpec, garment: string, id: PartId): PartInfo {
  const gs = garmentSpec(patternSpecSchema.parse(spec), garment);
  return {
    id,
    title: PART_TITLES[id],
    garment,
    keys: KEYS[id](gs.family).filter((k) => k in OPTIONS),
  };
}

/** The library of one garment: its parts with the style settings each offers. */
export function libraryParts(spec: PatternSpec, garment = 'main'): PartInfo[] {
  const gs = garmentSpec(patternSpecSchema.parse(spec), garment);
  return (PARTS_BY_FAMILY[gs.family] ?? [])
    .map((id) => partFor(spec, garment, id))
    .filter((p) => p.keys.length > 0);
}

/** Pieces a part's current style drafts now (names), for the library list. */
export function partPieces(spec: PatternSpec, part: PartInfo): string[] {
  const draft = draftOf(spec);
  if (!draft) return [];
  const out: string[] = [];
  for (const pt of draft.parts)
    for (const pc of pt.pieces) {
      const info = partOfTemplate(pc.template);
      if (info && info.id === part.id && info.garment === part.garment) out.push(pc.name);
    }
  return out;
}

export interface PartEffect {
  name: string;
  change: 'added' | 'removed' | 'reshaped';
}

const drafts = new Map<string, ReturnType<typeof draftPattern> | null>();
function draftOf(spec: PatternSpec) {
  const key = JSON.stringify(spec);
  if (drafts.has(key)) return drafts.get(key)!;
  let d: ReturnType<typeof draftPattern> | null;
  try {
    d = draftPattern(spec);
  } catch {
    d = null;
  }
  drafts.set(key, d);
  if (drafts.size > 120) drafts.delete(drafts.keys().next().value!);
  return d;
}

/**
 * What else changes when a part takes a style (ADR-077): garment parts depend on each other — a
 * camp collar needs a grown-on facing on the front, a hood replaces a collar, cuffs shorten the
 * sleeve, a separate placket narrows the front. Both drafts are compared piece by piece (other
 * parts only): pieces added, removed, or reshaped by more than 2 mm.
 */
export function partEffects(
  spec: PatternSpec,
  part: PartInfo,
  key: string,
  value: string | boolean | number,
): PartEffect[] | null {
  const a = draftOf(spec);
  const b = draftOf(withPartStyle(spec, part.garment, key, value));
  if (!a || !b) return b ? [] : null;
  const own = (t: string) => {
    const info = partOfTemplate(t);
    return !!info && info.id === part.id && info.garment === part.garment;
  };
  const index = (d: NonNullable<typeof a>) => {
    const m = new Map<string, { name: string; outline: { x: number; y: number }[] }>();
    for (const pt of d.parts)
      for (const pc of pt.pieces) if (!own(pc.template)) m.set(pc.template, pc);
    return m;
  };
  const before = index(a);
  const after = index(b);
  const box = (o: { x: number; y: number }[]) => {
    const xs = o.map((q) => q.x);
    const ys = o.map((q) => q.y);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as const;
  };
  const out: PartEffect[] = [];
  for (const [t, pc] of after) {
    const old = before.get(t);
    if (!old) out.push({ name: pc.name, change: 'added' });
    else {
      const [w0, h0] = box(old.outline);
      const [w1, h1] = box(pc.outline);
      if (Math.abs(w1 - w0) > 2 || Math.abs(h1 - h0) > 2)
        out.push({ name: pc.name, change: 'reshaped' });
    }
  }
  for (const [t, pc] of before) if (!after.has(t)) out.push({ name: pc.name, change: 'removed' });
  return out;
}

/** "Also changes: Front (reshaped), adds Collar stand" for a style option. */
export function effectsLabel(effects: readonly PartEffect[]): string {
  if (!effects.length) return '';
  const by = (c: PartEffect['change']) => effects.filter((e) => e.change === c).map((e) => e.name);
  const parts = [
    by('added').length ? `adds ${by('added').join(', ')}` : '',
    by('removed').length ? `removes ${by('removed').join(', ')}` : '',
    by('reshaped').length ? `reshapes ${by('reshaped').join(', ')}` : '',
  ].filter(Boolean);
  return `Also ${parts.join('; ')}`;
}
