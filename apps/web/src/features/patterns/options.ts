import type { PatternFamily, PatternStyle } from '@ai-designer/garment-model';
import { GARMENT_TYPE_GROUPS } from '@ai-designer/pattern-model';

/** Labels and applicability of the pattern style options (ADR-058). */

export type Unit = 'cm' | 'mm' | 'in';

export function fmt(mm: number, unit: Unit): string {
  if (unit === 'mm') return `${Math.round(mm)}`;
  if (unit === 'in') return (mm / 25.4).toFixed(2);
  return (mm / 10).toFixed(1);
}

export function parseLength(text: string, unit: Unit): number | null {
  const v = Number(text.replace(',', '.'));
  if (!Number.isFinite(v) || v <= 0) return null;
  return unit === 'mm' ? v : unit === 'in' ? v * 25.4 : v * 10;
}

export const FAMILY_LABEL: Record<PatternFamily, string> = {
  dress: 'Dress',
  top: 'Top',
  skirt: 'Skirt',
  trousers: 'Trousers',
  jumpsuit: 'Jumpsuit',
  jacket: 'Jacket',
  dungarees: 'Dungarees',
};

/** Every garment type for a drop-down, under its group (ADR-124). */
export const GARMENT_TYPE_OPTIONS = GARMENT_TYPE_GROUPS.flatMap((g) =>
  g.types.map((t) => ({ value: t.type as string, label: t.label, group: g.label })),
);

export const AUDIENCE_LABEL: Record<string, string> = {
  women: 'Women',
  men: 'Men',
  girls: 'Girls',
  boys: 'Boys',
};

type Field = {
  key: keyof PatternStyle;
  label: string;
  options?: Record<string, string>;
  /** boolean: yes/no · count: 0…max · multi: several of `options`. */
  kind?: 'boolean' | 'count' | 'multi';
  min?: number;
  max?: number;
  /** count: step between choices (kalis go in twos); `auto`: offer "Automatic" (absent). */
  step?: number;
  auto?: boolean;
  families: readonly PatternFamily[];
  /** Hide unless this predicate holds (e.g. cuff only with sleeves). */
  when?: (s: PatternStyle, family: PatternFamily) => boolean;
  /** Shown when the option is absent (options added later, e.g. G7 lapel). */
  fallback?: string;
};

const ALL: readonly PatternFamily[] = [
  'dress',
  'top',
  'skirt',
  'trousers',
  'jumpsuit',
  'jacket',
  'dungarees',
];
const UPPER: readonly PatternFamily[] = ['dress', 'top', 'jacket', 'jumpsuit'];
const LEGS: readonly PatternFamily[] = ['trousers', 'jumpsuit', 'dungarees'];
const BOTTOMS: readonly PatternFamily[] = ['trousers', 'skirt', 'jumpsuit', 'dungarees'];

export const STYLE_FIELDS: readonly Field[] = [
  {
    key: 'fit',
    label: 'Fit',
    families: ALL,
    options: { fitted: 'Fitted', regular: 'Regular', relaxed: 'Relaxed', oversized: 'Oversized' },
  },
  {
    key: 'neckline',
    label: 'Neckline',
    families: UPPER,
    options: {
      round: 'Round',
      crew: 'Crew',
      v_neck: 'V-neck',
      scoop: 'Scoop',
      square: 'Square',
      boat: 'Boat',
      sweetheart: 'Sweetheart',
      strapless: 'Strapless',
      off_shoulder: 'Off-shoulder',
      halter: 'Halter',
      high_neck: 'High neck',
      plunge: 'Plunge',
      keyhole: 'Keyhole',
      one_shoulder: 'One-shoulder',
      cowl: 'Cowl',
      round_slit: 'Round with slit (kurta)',
      v_placket: 'V with placket (kurta)',
    },
    when: (s) => !['shirt', 'mandarin', 'camp', 'notched'].includes(s.collar) && !s.hood,
  },
  {
    key: 'shoulderSide',
    label: 'Covered shoulder',
    families: ['dress', 'top', 'jumpsuit'],
    options: { left: 'Left', right: 'Right' },
    fallback: 'left',
    when: (s) => s.neckline === 'one_shoulder',
  },
  {
    key: 'bodiceSeams',
    label: 'Shaping',
    families: ['dress', 'top', 'jacket', 'jumpsuit'],
    options: {
      darts: 'Darts',
      princess_shoulder: 'Princess seams (shoulder)',
      princess_armhole: 'Princess seams (armhole)',
      corset: 'Corset (boned panels)',
    },
    fallback: 'darts',
    when: (s) => !s.yoke,
  },
  {
    key: 'sleeveCut',
    label: 'Sleeve cut',
    families: ['dress', 'top', 'jacket', 'jumpsuit'],
    options: { set_in: 'Set-in', raglan: 'Raglan', kimono: 'Kimono' },
    fallback: 'set_in',
    when: (s) => s.sleeve !== 'none',
  },
  {
    key: 'straps',
    label: 'Straps',
    families: ['dress', 'top', 'jumpsuit'],
    options: { none: 'None', spaghetti: 'Spaghetti', wide: 'Wide' },
    fallback: 'none',
    when: (s) => s.neckline === 'strapless' || s.neckline === 'sweetheart',
  },
  {
    key: 'collar',
    label: 'Collar',
    families: UPPER,
    options: {
      none: 'None',
      peter_pan: 'Peter Pan',
      shirt: 'Shirt collar + stand',
      mandarin: 'Mandarin',
      camp: 'Camp (open, no stand)',
      notched: 'Notched lapel',
    },
    when: (s) => !s.hood,
  },
  {
    key: 'lapel',
    label: 'Lapel',
    families: ['jacket', 'top', 'dress'],
    options: { notched: 'Notched', peak: 'Peak', shawl: 'Shawl' },
    fallback: 'notched',
    when: (s) => s.collar === 'notched',
  },
  {
    key: 'breasted',
    label: 'Fastening',
    families: ['jacket'],
    options: { single: 'Single-breasted', double: 'Double-breasted' },
    fallback: 'single',
    when: (s) => s.closure === 'front_buttons',
  },
  { key: 'hood', label: 'Hood', families: ['jacket', 'top'], kind: 'boolean' },
  {
    key: 'sleeve',
    label: 'Sleeve',
    families: UPPER,
    options: {
      none: 'Sleeveless',
      cap: 'Cap',
      short: 'Short',
      elbow: 'Elbow',
      three_quarter: 'Three-quarter',
      long: 'Long',
    },
  },
  {
    key: 'sleeveStyle',
    label: 'Sleeve style',
    families: UPPER,
    options: {
      fitted: 'Fitted',
      straight: 'Straight',
      puff: 'Puff',
      bishop: 'Bishop',
      flared: 'Flared',
      bell: 'Bell',
      flutter: 'Flutter',
      cape: 'Cape',
      two_piece: 'Two-piece (tailored)',
    },
    when: (s) => s.sleeve !== 'none',
  },
  {
    key: 'cuff',
    label: 'Cuff',
    families: UPPER,
    options: { none: 'None', band: 'Band', shirt: 'Shirt cuff' },
    when: (s) => s.sleeve !== 'none' && s.sleeve !== 'cap',
  },
  {
    key: 'placket',
    label: 'Button placket',
    families: UPPER,
    options: {
      grown_on: 'Grown-on facing',
      separate: 'Separate placket',
      hidden: 'Hidden placket',
    },
    when: (s) => s.closure === 'front_buttons' && s.collar !== 'notched',
  },
  {
    key: 'buttons',
    label: 'Buttons',
    families: UPPER,
    kind: 'count',
    min: 0,
    max: 12,
    when: (s) => s.closure === 'front_buttons',
  },
  {
    key: 'hemShape',
    label: 'Hem',
    families: ['top', 'jacket'],
    options: {
      auto: 'Automatic',
      straight: 'Straight',
      curved: 'Curved (shirt-tail)',
      pointed: 'Pointed (waistcoat)',
    },
  },
  {
    key: 'waistSeam',
    label: 'Waist seam',
    families: ['dress'],
    kind: 'boolean',
    when: (s) => !s.yoke,
  },
  {
    key: 'waistPosition',
    label: 'Waist position',
    families: ['dress', 'top'],
    options: { natural: 'Natural', empire: 'Empire', dropped: 'Dropped', basque: 'Basque (V)' },
    fallback: 'natural',
    when: (s, family) =>
      family === 'top' ? s.topType === 'kurta' && s.skirt === 'kali' : s.waistSeam && !s.yoke,
  },
  {
    key: 'skirt',
    label: 'Skirt shape',
    families: ['dress', 'skirt', 'top'],
    when: (s, family) => family !== 'top' || s.topType === 'kurta',
    options: {
      straight: 'Straight',
      pencil: 'Pencil',
      a_line: 'A-line',
      flared: 'Flared',
      gathered: 'Gathered',
      half_circle: 'Half circle',
      circle: 'Full circle',
      tiered: 'Tiered',
      pleated: 'Knife pleated',
      gored: 'Gored (6 panels)',
      trumpet: 'Trumpet',
      mermaid: 'Mermaid',
      ball_gown: 'Ball gown',
      kali: 'Kalis (lehenga / anarkali)',
    },
  },
  {
    key: 'kalis',
    label: 'Kalis',
    families: ['dress', 'skirt', 'top'],
    kind: 'count',
    min: 4,
    max: 32,
    step: 2,
    auto: true,
    when: (s) => s.skirt === 'kali',
  },
  {
    key: 'canCan',
    label: 'Can-can underskirt',
    families: ['dress', 'skirt', 'top'],
    kind: 'boolean',
    when: (s) => s.skirt === 'kali',
  },
  {
    key: 'backStyle',
    label: 'Back',
    families: ['top', 'dress'],
    options: { standard: 'Standard', deep: 'Deep U back', tie_back: 'Open, tie back (dori)' },
    fallback: 'standard',
    when: (s, family) => family === 'dress' || s.topType === 'choli' || s.topType === 'blouse',
  },
  {
    key: 'cups',
    label: 'Bust cups',
    families: ['top'],
    kind: 'boolean',
    when: (s) => s.topType === 'choli',
  },
  {
    key: 'hemLine',
    label: 'Hem line',
    families: ['dress', 'skirt'],
    options: { level: 'Level', high_low: 'High-low' },
    fallback: 'level',
  },
  {
    key: 'train',
    label: 'Train',
    families: ['dress', 'skirt'],
    options: { none: 'None', sweep: 'Sweep', court: 'Court', chapel: 'Chapel' },
    fallback: 'none',
  },
  {
    key: 'slit',
    label: 'Slit',
    families: ['dress', 'skirt', 'top', 'jacket'],
    options: { none: 'None', side: 'Side', front: 'Front', back: 'Back' },
    fallback: 'none',
    when: (s, family) =>
      family === 'top'
        ? s.topType === 'kurta'
        : family === 'jacket'
          ? s.jacketType === 'sherwani'
          : true,
  },
  {
    key: 'tiers',
    label: 'Tiers',
    families: ['dress', 'skirt'],
    kind: 'count',
    min: 2,
    max: 5,
    when: (s) => s.skirt === 'tiered',
  },
  {
    key: 'leg',
    label: 'Leg',
    families: LEGS,
    options: {
      straight: 'Straight',
      slim: 'Slim',
      wide: 'Wide',
      tapered: 'Tapered',
      extra_wide: 'Extra wide (palazzo)',
      harem: 'Harem (gathered ankle)',
      churidar: 'Churidar',
      salwar: 'Salwar',
      sharara: 'Sharara (flared from the knee)',
      gharara: 'Gharara (flare joined at the knee)',
      dhoti: 'Dhoti',
    },
  },
  {
    key: 'length',
    label: 'Length',
    families: ALL,
    options: {
      crop: 'Cropped (top)',
      hip: 'Hip',
      tunic: 'Tunic',
      mini: 'Mini',
      above_knee: 'Above knee',
      knee: 'Knee',
      midi: 'Midi',
      ankle: 'Ankle',
      floor: 'Floor',
      shorts: 'Shorts',
      cropped: 'Cropped (trousers)',
      full: 'Full length',
    },
  },
  {
    key: 'closure',
    label: 'Closure',
    families: ALL,
    options: {
      none: 'None / pull-on',
      back_zip: 'Back zip',
      side_zip: 'Side zip',
      front_buttons: 'Front buttons',
      fly_zip: 'Fly zip',
      front_zip: 'Front zip',
      side_buttons: 'Side buttons',
      lacing: 'Lace-up back',
      front_hooks: 'Front hooks',
      back_hooks: 'Back hooks',
    },
  },
  {
    key: 'pockets',
    label: 'Pockets',
    families: ALL,
    options: {
      none: 'None',
      patch: 'Patch pocket',
      side_seam: 'Side-seam pockets',
      slant: 'Slant pockets',
      scoop: 'Scoop (jeans) pockets',
      kangaroo: 'Kangaroo pocket',
      welt: 'Welt pockets',
    },
  },
  {
    key: 'pocketCount',
    label: 'Pocket count',
    families: ['top', 'jacket'],
    kind: 'count',
    min: 1,
    max: 2,
    when: (s) => s.pockets === 'patch' || s.pockets === 'welt',
  },
  {
    key: 'backPockets',
    label: 'Back pockets',
    families: LEGS,
    options: { none: 'None', patch: 'Patch', welt: 'Welt' },
  },
  {
    key: 'backPocketCount',
    label: 'Back pocket count',
    families: LEGS,
    kind: 'count',
    min: 1,
    max: 2,
    when: (s) => s.backPockets !== 'none',
  },
  {
    key: 'cargoPockets',
    label: 'Cargo pockets',
    families: ['trousers', 'jumpsuit'],
    kind: 'boolean',
  },
  {
    key: 'pleats',
    label: 'Front pleats',
    families: ['trousers', 'jumpsuit'],
    options: { none: 'None', single: 'Single', double: 'Double' },
  },
  { key: 'turnUps', label: 'Turn-ups', families: ['trousers'], kind: 'boolean' },
  {
    key: 'darts',
    label: 'Darts',
    families: ['dress', 'top', 'skirt', 'jumpsuit'],
    kind: 'boolean',
  },
  { key: 'yoke', label: 'Yoke', families: ['top', 'dress', 'jacket'], kind: 'boolean' },
  {
    key: 'backPleat',
    label: 'Back pleat',
    families: ['top'],
    kind: 'boolean',
    when: (s) => s.yoke,
  },
  {
    key: 'waistband',
    label: 'Waistband',
    families: ['skirt', 'trousers', 'dungarees'],
    kind: 'boolean',
  },
  {
    key: 'waistbandType',
    label: 'Waistband type',
    families: ['skirt', 'trousers', 'dungarees'],
    options: {
      fitted: 'Fitted (button)',
      elastic: 'Elastic',
      drawstring: 'Drawstring',
      elastic_back: 'Elastic back',
    },
    when: (s) => s.waistband,
  },
  { key: 'beltLoops', label: 'Belt loops', families: BOTTOMS, kind: 'count', min: 0, max: 10 },
  {
    key: 'sideAdjusters',
    label: 'Side adjusters',
    families: ['trousers'],
    kind: 'boolean',
    when: (s) => s.waistband,
  },
  {
    key: 'backBelt',
    label: 'Back belt',
    families: ['jacket'],
    kind: 'boolean',
    when: (s) => s.jacketType === 'waistcoat',
  },
  { key: 'lining', label: 'Lining', families: ['jacket', 'skirt', 'dress'], kind: 'boolean' },
  { key: 'ribbing', label: 'Rib bands', families: ['jacket'], kind: 'boolean' },
  { key: 'peplum', label: 'Peplum', families: ['top'], kind: 'boolean' },
  { key: 'wrap', label: 'Wrap front', families: ['dress', 'top', 'skirt'], kind: 'boolean' },
  {
    key: 'ruffles',
    label: 'Ruffles',
    families: ['dress', 'top', 'skirt'],
    kind: 'multi',
    options: { hem: 'Hem', neckline: 'Neckline', sleeve: 'Sleeves' },
  },
];

const LENGTHS: Record<PatternFamily, readonly string[]> = {
  top: ['crop', 'hip', 'tunic', 'above_knee', 'knee', 'midi', 'ankle', 'floor'],
  dress: ['mini', 'above_knee', 'knee', 'midi', 'ankle', 'floor'],
  skirt: ['mini', 'above_knee', 'knee', 'midi', 'ankle', 'floor'],
  trousers: ['shorts', 'above_knee', 'knee', 'cropped', 'full'],
  jumpsuit: ['shorts', 'above_knee', 'knee', 'cropped', 'full'],
  jacket: [],
  dungarees: ['shorts', 'above_knee', 'knee', 'cropped', 'full'],
};
const CLOSURES: Record<PatternFamily, readonly string[]> = {
  top: ['none', 'back_zip', 'front_buttons', 'lacing', 'front_hooks', 'back_hooks'],
  dress: ['none', 'back_zip', 'side_zip', 'front_buttons', 'lacing'],
  skirt: ['none', 'back_zip', 'side_zip', 'front_buttons'],
  trousers: ['none', 'fly_zip', 'side_zip', 'front_buttons'],
  jumpsuit: ['none', 'back_zip', 'front_buttons', 'front_zip'],
  jacket: ['none', 'front_buttons', 'front_zip'],
  dungarees: ['side_buttons'],
};
const POCKETS: Record<PatternFamily, readonly string[]> = {
  top: ['none', 'patch'],
  dress: ['none', 'patch', 'side_seam'],
  skirt: ['none', 'side_seam', 'patch'],
  trousers: ['none', 'side_seam', 'slant', 'scoop', 'patch'],
  jumpsuit: ['none', 'side_seam', 'slant', 'patch'],
  jacket: ['none', 'patch', 'kangaroo', 'side_seam'],
  dungarees: ['none', 'patch', 'side_seam'],
};

/** Which component of the garment an option belongs to (the cards of the options form). */
export const COMPONENTS: readonly { title: string; keys: readonly (keyof PatternStyle)[] }[] = [
  {
    title: 'Shape',
    keys: [
      'fit',
      'length',
      'bodiceSeams',
      'darts',
      'peplum',
      'wrap',
      'yoke',
      'backPleat',
      'backStyle',
      'cups',
      'backBelt',
    ],
  },
  {
    title: 'Neckline and collar',
    keys: ['neckline', 'shoulderSide', 'straps', 'collar', 'lapel', 'hood'],
  },
  { title: 'Sleeves', keys: ['sleeve', 'sleeveStyle', 'sleeveCut', 'cuff'] },
  { title: 'Closure', keys: ['closure', 'placket', 'buttons', 'breasted'] },
  {
    title: 'Waist',
    keys: [
      'waistSeam',
      'waistPosition',
      'waistband',
      'waistbandType',
      'beltLoops',
      'sideAdjusters',
    ],
  },
  { title: 'Skirt', keys: ['skirt', 'kalis', 'canCan', 'tiers', 'slit', 'train'] },
  { title: 'Legs', keys: ['leg', 'pleats', 'turnUps'] },
  {
    title: 'Pockets',
    keys: ['pockets', 'pocketCount', 'backPockets', 'backPocketCount', 'cargoPockets'],
  },
  { title: 'Hem and finish', keys: ['hemShape', 'hemLine', 'ruffles', 'ribbing', 'lining'] },
];

/** Whether the option adds something to the garment (else it is listed as not used, at the bottom). */
export function isUsed(f: Pick<Field, 'kind'>, value: unknown): boolean {
  if (f.kind === 'boolean') return value === true;
  if (f.kind === 'multi') return Array.isArray(value) && value.length > 0;
  if (f.kind === 'count') return value !== 0;
  return value !== 'none';
}

/** Fields shown for a family, with the options valid for it. */
export function fieldsFor(family: PatternFamily, style: PatternStyle) {
  return STYLE_FIELDS.filter(
    (f) => f.families.includes(family) && (!f.when || f.when(style, family)),
  ).map((f) => {
    if (!f.options) return f;
    // G4: a kurta's shape below the waist (straight, A-line, flared, or kalis = anarkali).
    const kurta = family === 'top' && style.topType === 'kurta';
    const allowed =
      f.key === 'skirt' && family === 'top'
        ? ['straight', 'a_line', 'flared', 'kali']
        : f.key === 'length' && family === 'top' && !kurta
          ? ['crop', 'hip', 'tunic']
          : f.key === 'length'
            ? LENGTHS[family]
            : f.key === 'closure'
              ? CLOSURES[family]
              : f.key === 'pockets'
                ? POCKETS[family]
                : null;
    const options = allowed
      ? Object.fromEntries(Object.entries(f.options).filter(([k]) => allowed.includes(k)))
      : f.options;
    return { ...f, options };
  });
}

export function styleSummary(family: PatternFamily, style: PatternStyle): string[] {
  return fieldsFor(family, style)
    .map((f) => {
      const v = style[f.key];
      if (f.kind === 'boolean') return v ? f.label : null;
      if (f.kind === 'count') return v ? `${f.label}: ${String(v)}` : null;
      if (f.kind === 'multi')
        return Array.isArray(v) && v.length ? `${f.label}: ${v.join(', ')}` : null;
      const text = f.options?.[String(v)];
      return text && text !== 'None' ? `${f.label}: ${text}` : null;
    })
    .filter((x): x is string => !!x);
}
