import {
  type BodyMeasurementKey,
  type PatternSpec,
  type PatternSpecInput,
  patternSpecSchema,
  type PatternStyle,
  type PatternStyleInput,
} from '@ai-designer/garment-model';

import { specMeasurements } from './sizes.js';

/** Everything the blocks need, resolved once: measurements (chart + overrides), ease, lengths. */
export interface Ctx {
  spec: PatternSpec;
  style: PatternStyle;
  m: Record<BodyMeasurementKey, number>;
  ease: { bust: number; waist: number; hip: number };
  women: boolean;
  kids: boolean;
  knit: boolean;
  notes: string[];
}

const EASE: Record<PatternStyle['fit'], { bust: number; waist: number; hip: number }> = {
  fitted: { bust: 50, waist: 30, hip: 40 },
  regular: { bust: 90, waist: 70, hip: 60 },
  relaxed: { bust: 150, waist: 140, hip: 100 },
  oversized: { bust: 240, waist: 240, hip: 160 },
};

export function resolve(input: PatternSpec | PatternSpecInput): Ctx {
  const spec = patternSpecSchema.parse(input);
  const chart = specMeasurements(spec);
  const m = { ...chart, ...spec.body } as Record<BodyMeasurementKey, number>;
  const style = spec.style;
  const knit =
    (spec.family === 'top' && style.topType === 'tshirt') ||
    (spec.family === 'jacket' &&
      (style.jacketType === 'hoodie' || style.jacketType === 'sweatshirt'));
  const kids = spec.audience === 'girls' || spec.audience === 'boys';
  const base = EASE[style.fit];
  // Shirts sit a little looser; jackets go over other clothes (blazers least, bombers most).
  const extra =
    spec.family === 'top' && style.topType === 'shirt'
      ? 30
      : spec.family === 'jacket'
        ? {
            shirt_jacket: 60,
            blazer: 50,
            hoodie: 90,
            bomber: 110,
            sweatshirt: 80,
            // G7: a waistcoat fits close over a shirt; an overcoat goes over a jacket.
            waistcoat: 10,
            overcoat: 140,
            // G4 part 2: a sherwani goes over a kurta; a bandhgala over a shirt; a nehru jacket
            // close like a waistcoat.
            sherwani: 70,
            bandhgala: 50,
            nehru: 20,
          }[style.jacketType]
        : 0;
  const knitCut = knit ? -30 : 0;
  const scale = kids ? 0.7 : 1;
  // G3 part 2: a corset fits close (little ease at the bust, none at the waist).
  const corset = style.bodiceSeams === 'corset';
  const ease = corset
    ? {
        bust: spec.ease.bust ?? Math.round(20 * scale),
        waist: spec.ease.waist ?? 0,
        hip: spec.ease.hip ?? Math.round(base.hip * scale),
      }
    : {
        bust: spec.ease.bust ?? Math.round((base.bust + extra + knitCut) * scale),
        waist: spec.ease.waist ?? Math.round((base.waist + extra + knitCut) * scale),
        hip: spec.ease.hip ?? Math.round((base.hip + knitCut) * scale),
      };
  const notes: string[] = [];
  // G3 part 2: a one-shoulder bodice is cut whole — its zip goes in the side seam.
  if (
    style.neckline === 'one_shoulder' &&
    (style.closure === 'back_zip' || style.closure === 'lacing')
  ) {
    notes.push('One-shoulder: the zip goes in the left side seam (the back is cut whole)');
  }
  return {
    spec,
    style:
      style.neckline === 'one_shoulder' &&
      (style.closure === 'back_zip' || style.closure === 'lacing')
        ? { ...style, closure: 'side_zip' }
        : style,
    m,
    ease,
    women: spec.audience === 'women',
    kids,
    knit,
    notes,
  };
}

/** Sensible starting style for a family (the AI reading overrides what it sees). */
export function defaultStyle(
  family: PatternSpec['family'],
  audience: PatternSpec['audience'],
): PatternStyleInput {
  const kids = audience === 'girls' || audience === 'boys';
  switch (family) {
    case 'dress':
      return {
        length: 'knee',
        skirt: 'a_line',
        sleeve: 'short',
        closure: 'back_zip',
        darts: !kids,
      };
    case 'top':
      return {
        length: 'hip',
        topType: 'blouse',
        sleeve: 'short',
        skirt: 'straight',
        darts: audience === 'women',
      };
    case 'skirt':
      return { length: 'knee', skirt: 'a_line', closure: 'side_zip', waistband: true };
    case 'trousers':
      return {
        length: 'full',
        leg: 'straight',
        closure: kids ? 'none' : 'fly_zip',
        waistband: true,
        waistbandType: kids ? 'elastic_back' : 'fitted',
        beltLoops: kids ? 0 : 5,
        pockets: 'side_seam',
      };
    case 'jumpsuit':
      return {
        length: 'full',
        leg: 'straight',
        sleeve: 'none',
        closure: 'back_zip',
        darts: audience === 'women',
        pockets: 'side_seam',
      };
    case 'jacket':
      return {
        jacketType: 'shirt_jacket',
        length: 'hip',
        sleeve: 'long',
        cuff: 'shirt',
        collar: 'shirt',
        closure: 'front_buttons',
        darts: false,
        hemShape: 'straight',
        pockets: 'patch',
        pocketCount: 2,
      };
    case 'dungarees':
      return {
        length: kids ? 'full' : 'full',
        leg: 'straight',
        closure: 'side_buttons',
        waistband: false,
        pockets: 'side_seam',
        darts: false,
      };
  }
}

/**
 * G4 (ADR-107): starting styles for Indian garments (applied when the reading or the editor picks
 * one). Kurta: straight, knee length, side slits, slit round neck. Anarkali: a kurta with a fitted
 * bodice and kali skirt to the ankle. Choli: fitted, short sleeves, hooks at the front. Lehenga:
 * floor-length kali skirt on a drawstring, side opening.
 */
export const INDIAN_KINDS = [
  'kurta',
  'anarkali',
  'choli',
  'lehenga',
  'churidar',
  'salwar',
  'palazzo',
  'sharara',
  'gharara',
  'dhoti',
  'sherwani',
  'bandhgala',
  'nehru',
] as const;
export type IndianKind = (typeof INDIAN_KINDS)[number];

export function indianDefaults(kind: IndianKind): PatternStyleInput {
  const bottoms = (leg: PatternStyleInput['leg']): PatternStyleInput => ({
    leg,
    length: 'full',
    waistband: true,
    waistbandType: 'drawstring',
    closure: 'none',
    beltLoops: 0,
    pockets: leg === 'extra_wide' ? 'side_seam' : 'none',
    pleats: 'none',
  });
  switch (kind) {
    case 'churidar':
      return { ...bottoms('churidar'), fit: 'fitted' };
    case 'salwar':
      return bottoms('salwar');
    case 'palazzo':
      return { ...bottoms('extra_wide'), waistbandType: 'elastic' };
    case 'sharara':
      return bottoms('sharara');
    case 'gharara':
      return bottoms('gharara');
    case 'dhoti':
      return bottoms('dhoti');
    case 'sherwani':
    case 'bandhgala':
    case 'nehru':
      return jacketDefaults(kind);
    case 'kurta':
      return {
        topType: 'kurta',
        skirt: 'straight',
        length: 'knee',
        neckline: 'round_slit',
        sleeve: 'three_quarter',
        sleeveStyle: 'straight',
        closure: 'none',
        slit: 'side',
        darts: true,
      };
    case 'anarkali':
      return {
        topType: 'kurta',
        skirt: 'kali',
        waistSeam: true,
        waistPosition: 'empire',
        length: 'ankle',
        neckline: 'round',
        sleeve: 'long',
        sleeveStyle: 'fitted',
        closure: 'back_zip',
        slit: 'none',
        darts: true,
      };
    case 'choli':
      return {
        topType: 'choli',
        fit: 'fitted',
        length: 'crop',
        neckline: 'scoop',
        sleeve: 'short',
        sleeveStyle: 'fitted',
        closure: 'front_hooks',
        darts: true,
      };
    case 'lehenga':
      return {
        skirt: 'kali',
        length: 'floor',
        waistband: true,
        waistbandType: 'drawstring',
        closure: 'side_zip',
        canCan: true,
      };
  }
}

/** Jacket defaults by kind (applied when the reading says which jacket it is). */
export function jacketDefaults(kind: PatternStyle['jacketType']): PatternStyleInput {
  switch (kind) {
    case 'blazer':
      return {
        jacketType: 'blazer',
        collar: 'notched',
        closure: 'front_buttons',
        lining: true,
        cuff: 'none',
        hemShape: 'straight',
        pockets: 'patch',
        pocketCount: 2,
      };
    case 'hoodie':
      return {
        jacketType: 'hoodie',
        collar: 'none',
        hood: true,
        ribbing: true,
        closure: 'none',
        cuff: 'none',
        pockets: 'kangaroo',
        hemShape: 'straight',
      };
    case 'sweatshirt':
      return {
        jacketType: 'sweatshirt',
        collar: 'none',
        neckline: 'crew',
        ribbing: true,
        closure: 'none',
        cuff: 'none',
        pockets: 'none',
        hemShape: 'straight',
      };
    case 'bomber':
      return {
        jacketType: 'bomber',
        collar: 'none',
        neckline: 'crew',
        ribbing: true,
        closure: 'front_zip',
        cuff: 'none',
        lining: true,
        pockets: 'slant',
        hemShape: 'straight',
      };
    case 'waistcoat':
      // G7 (ADR-104): sleeveless, deep V to the first button, welt pockets, pointed front hem,
      // lining back (the back is cut in lining).
      return {
        jacketType: 'waistcoat',
        collar: 'none',
        neckline: 'v_neck',
        sleeve: 'none',
        cuff: 'none',
        closure: 'front_buttons',
        lining: true,
        pockets: 'welt',
        pocketCount: 2,
        hemShape: 'pointed',
        darts: true,
        fit: 'fitted',
        buttons: 5,
      };
    // G4 part 2 (ADR-108): Indian men's jackets — mandarin collar, buttons to the neck.
    case 'sherwani':
      return {
        jacketType: 'sherwani',
        collar: 'mandarin',
        closure: 'front_buttons',
        placket: 'grown_on',
        lining: true,
        sleeve: 'long',
        cuff: 'none',
        hemShape: 'straight',
        slit: 'side',
        pockets: 'none',
        darts: false,
      };
    case 'bandhgala':
      return {
        jacketType: 'bandhgala',
        collar: 'mandarin',
        closure: 'front_buttons',
        lining: true,
        sleeve: 'long',
        sleeveStyle: 'two_piece',
        cuff: 'none',
        hemShape: 'straight',
        pockets: 'welt',
        pocketCount: 2,
        darts: true,
      };
    case 'nehru':
      return {
        jacketType: 'nehru',
        collar: 'mandarin',
        closure: 'front_buttons',
        sleeve: 'none',
        cuff: 'none',
        lining: true,
        pockets: 'welt',
        pocketCount: 2,
        hemShape: 'straight',
        darts: true,
      };
    case 'overcoat':
      return {
        jacketType: 'overcoat',
        collar: 'notched',
        closure: 'front_buttons',
        lining: true,
        cuff: 'none',
        sleeve: 'long',
        sleeveStyle: 'two_piece',
        hemShape: 'straight',
        pockets: 'welt',
        pocketCount: 2,
      };
    case 'shirt_jacket':
    default:
      return {
        jacketType: 'shirt_jacket',
        collar: 'shirt',
        closure: 'front_buttons',
        cuff: 'shirt',
      };
  }
}

/** Names of garments that share a cut with another and are only told apart by the chosen type. */
const CHOSEN_NAMES: Record<string, string> = {
  frock: 'Frock',
  gown: 'Gown',
};

/** Display name of a drafted garment (`Shorts` for short trousers, `Romper` for a short jumpsuit…). */
export function garmentName(spec: PatternSpec): string {
  const s = spec.style;
  const short = ['shorts', 'mini', 'above_knee', 'knee'].includes(s.length);
  switch (spec.family) {
    case 'top':
      if (s.topType === 'kurta') return s.skirt === 'kali' ? 'Anarkali kurta' : 'Kurta';
      return { blouse: 'Blouse', shirt: 'Shirt', tshirt: 'T-shirt', choli: 'Choli' }[s.topType];
    case 'trousers': {
      const indian = {
        churidar: 'Churidar',
        salwar: 'Salwar',
        sharara: 'Sharara',
        gharara: 'Gharara',
        dhoti: 'Dhoti pants',
      } as Record<string, string>;
      return indian[s.leg] ?? (short ? 'Shorts' : 'Trousers');
    }
    case 'jumpsuit':
      return short ? 'Romper' : 'Jumpsuit';
    case 'jacket':
      return {
        shirt_jacket: 'Shirt jacket',
        blazer: 'Blazer',
        hoodie: 'Hoodie',
        bomber: 'Bomber jacket',
        sweatshirt: 'Sweatshirt',
        waistcoat: 'Waistcoat',
        overcoat: 'Overcoat',
        sherwani: 'Sherwani',
        bandhgala: 'Bandhgala',
        nehru: 'Nehru jacket',
      }[s.jacketType];
    case 'dungarees':
      return short ? 'Shortalls' : 'Dungarees';
    case 'skirt':
      return s.skirt === 'kali' ? 'Lehenga' : 'Skirt';
    case 'dress':
    default:
      if (s.skirt === 'kali' && s.waistSeam) return 'Anarkali dress';
      return (
        CHOSEN_NAMES[spec.garmentType ?? ''] ??
        (spec.audience === 'girls' && s.yoke ? 'Frock' : 'Dress')
      );
  }
}

/** Finished length for the length option (see `patternStyleSchema.lengthMm`). */
export function lengthFor(ctx: Ctx, kind: 'top' | 'skirt' | 'trousers'): number {
  const { m, style } = ctx;
  const waistY = 20 + m.back_length;
  // (A kurta's `lengthMm` is from the neck point like every top; it is drafted from the waist.)
  if (style.lengthMm && kind === 'skirt' && ctx.spec.family === 'top' && style.topType === 'kurta')
    return Math.max(80, style.lengthMm - waistY);
  if (style.lengthMm) return style.lengthMm;
  const knee = m.waist_to_knee;
  const floor = m.waist_to_floor;
  if (kind === 'top') {
    if (ctx.spec.family === 'jacket') {
      const base = waistY + m.waist_to_hip;
      // G7: a waistcoat ends just below the waist (its points lower); an overcoat below the knee.
      if (style.jacketType === 'waistcoat') return waistY + Math.round(m.waist_to_hip * 0.45);
      if (style.jacketType === 'overcoat')
        return waistY + knee + (style.length === 'midi' ? 220 : ctx.kids ? 40 : 80);
      // G4 part 2: a sherwani ends just below the knee; a nehru jacket a little below the waist.
      if (style.jacketType === 'sherwani') return waistY + knee + (ctx.kids ? 20 : 50);
      if (style.jacketType === 'nehru') return waistY + Math.round(m.waist_to_hip * 0.7);
      return style.jacketType === 'bomber' || style.jacketType === 'sweatshirt'
        ? base - 10
        : style.jacketType === 'blazer' || style.jacketType === 'bandhgala'
          ? base + 70
          : base + 40;
    }
    // G4: a choli ends under the bust (whatever the length option); set `lengthMm` for longer.
    if (ctx.spec.family === 'top' && style.topType === 'choli')
      return Math.min(waistY - 25, 20 + m.bust_depth + (ctx.kids ? 55 : 85));
    switch (style.length) {
      case 'crop':
        return waistY - 30;
      case 'tunic':
        return waistY + m.waist_to_hip + 170;
      case 'hip':
      default:
        return waistY + m.waist_to_hip + (style.topType === 'shirt' ? 60 : 20);
    }
  }
  if (kind === 'trousers') {
    switch (style.length) {
      case 'shorts':
        return m.crotch_depth + 140;
      case 'knee':
        return knee + 40;
      case 'cropped':
      case 'midi':
        return Math.round(floor * 0.82);
      case 'mini':
      case 'above_knee':
        return m.crotch_depth + 200;
      default:
        return floor - 25;
    }
  }
  // G4: a kurta's length is measured from the waist like a dress skirt; short kurtis end at the
  // hip or the thigh.
  const kurta = ctx.spec.family === 'top' && style.topType === 'kurta';
  if (kurta && (style.length === 'hip' || style.length === 'crop'))
    return m.waist_to_hip + (ctx.kids ? 20 : 40);
  if (kurta && style.length === 'tunic') return m.waist_to_hip + (ctx.kids ? 90 : 170);
  switch (style.length) {
    case 'mini':
      return Math.round(knee * 0.62);
    case 'above_knee':
      return Math.round(knee * 0.85);
    case 'midi':
      return Math.round(knee + (floor - knee) * 0.5);
    case 'ankle':
      return floor - 80;
    case 'floor':
      return floor - 20;
    case 'knee':
    default:
      return knee + 30;
  }
}

/** Finished sleeve length from the shoulder point for the sleeve option. */
export function sleeveLengthFor(ctx: Ctx, capHeight: number): number {
  const { style, m } = ctx;
  if (style.sleeveLengthMm) return style.sleeveLengthMm;
  const arm = m.arm_length;
  switch (style.sleeve) {
    case 'cap':
      return capHeight + 25;
    case 'short':
      return Math.max(capHeight + 40, Math.round(arm * 0.33));
    case 'elbow':
      return Math.round(arm * 0.56);
    case 'three_quarter':
      return Math.round(arm * 0.76);
    case 'long':
    default:
      return arm + (style.cuff === 'none' ? 10 : 0);
  }
}
