import {
  garmentsOf,
  type PatternAudience,
  type PatternFamily,
  PatternFamilies,
  type PatternSpec,
  type PatternStyle,
  type RecipeStep,
} from '@ai-designer/garment-model';
import { draftPattern } from '@ai-designer/pattern-model';
import { z } from 'zod';

import type { SketchAnalysis } from './sketch.js';

/**
 * Sketch-reading evaluation (G1, ADR-101): compares a reading of a sample image with the expected
 * reading in `samples/expected.json` and builds a scorecard per tier. Pure — the runner
 * (`scripts/eval-sketches.mjs`) does the AI calls and the file work.
 *
 * Expected garments use the **target** vocabulary of `docs/plan/14-designer-garments.md` (kurta,
 * lehenga, waistcoat…), so the scorecard shows both what the engine can draft today (nearest
 * family) and what a reading silently drops.
 */

export const EVAL_TIERS = ['A', 'B', 'I', 'C', 'D', 'S'] as const;
export type EvalTier = (typeof EVAL_TIERS)[number];

/** Target garment families (today's seven + the G3/G4/G6/G7 additions). */
export const TARGET_FAMILIES = [
  ...PatternFamilies,
  'kurta',
  'choli',
  'lehenga',
  'sherwani',
  'waistcoat',
  'coat',
  'cape',
  'saree',
  'dupatta',
] as const;
export type TargetFamily = (typeof TARGET_FAMILIES)[number];

/** Textile items (no pattern pieces): not counted as garments. */
const TEXTILES: readonly TargetFamily[] = ['saree', 'dupatta'];

/** Garment words used in `expected.json` → target family. */
const GARMENT_WORDS: Record<string, TargetFamily> = {
  shirt: 'top',
  t_shirt: 'top',
  polo: 'top',
  blouse: 'top',
  tank_top: 'top',
  hoodie: 'jacket',
  sweatshirt: 'jacket',
  shirt_jacket: 'jacket',
  blazer: 'jacket',
  bomber: 'jacket',
  jeans: 'trousers',
  joggers: 'trousers',
  shorts: 'trousers',
  leggings: 'trousers',
  frock: 'dress',
  gown: 'dress',
};

/** The family today's engine would draft for a target family (null = nothing close). */
const NEAREST_TODAY: Partial<Record<TargetFamily, PatternFamily | null>> = {
  kurta: 'top',
  choli: 'top',
  lehenga: 'skirt',
  sherwani: 'jacket',
  waistcoat: 'jacket',
  coat: 'jacket',
  cape: null,
  saree: null,
  dupatta: null,
};

export function targetFamily(word: string): TargetFamily {
  const w = word.trim().toLowerCase();
  if ((TARGET_FAMILIES as readonly string[]).includes(w)) return w as TargetFamily;
  const t = GARMENT_WORDS[w];
  if (!t) throw new Error(`Unknown garment word in expected readings: ${word}`);
  return t;
}

export function nearestTodayFamily(f: TargetFamily): PatternFamily | null {
  return f in NEAREST_TODAY ? (NEAREST_TODAY[f] ?? null) : (f as PatternFamily);
}

const hasStep = (s: PatternStyle, f: (x: RecipeStep) => boolean) => (s.recipe ?? []).some(f);

type StylePredicate = (s: PatternStyle, f: PatternFamily, spec: PatternSpec) => boolean;

const skirted = (f: PatternFamily) => f === 'dress' || f === 'skirt';
const legged = (f: PatternFamily) => f === 'trousers' || f === 'jumpsuit' || f === 'dungarees';

/**
 * Design features the evaluation looks for. `option`: a pattern option that drafts it today (none
 * = not in the vocabulary yet). `words`: how a reading names it in its "add by hand" details or
 * description.
 */
export const EVAL_FEATURES: Record<string, { words: RegExp; option?: StylePredicate }> = {
  // G3 (ADR-105): top lines, waist positions, gown skirts, hems, sleeves.
  sweetheart: { words: /sweetheart/i, option: (s) => s.neckline === 'sweetheart' },
  strapless: {
    words: /strapless|bandeau|bustier|tube/i,
    option: (s) =>
      ['strapless', 'sweetheart'].includes(s.neckline) && (s.straps ?? 'none') === 'none',
  },
  off_shoulder: {
    words: /off[- ]?(the[- ])?shoulder|bardot/i,
    option: (s) => s.neckline === 'off_shoulder',
  },
  halter: { words: /halter/i, option: (s) => s.neckline === 'halter' },
  one_shoulder: {
    words: /one[- ]?shoulder|single[- ]shoulder|asymmetric(al)? (neck|shoulder)/i,
    option: (s) => s.neckline === 'one_shoulder',
  },
  high_neck: {
    words: /high[- ]?neck|turtle ?neck|mock[- ]?neck|funnel/i,
    option: (s) => s.neckline === 'high_neck',
  },
  square_neck: { words: /square/i, option: (s) => s.neckline === 'square' },
  v_neck: {
    words: /v[- ]?neck|plunge|deep v/i,
    option: (s) => s.neckline === 'v_neck' || s.neckline === 'plunge',
  },
  cowl: { words: /cowl/i, option: (s) => s.neckline === 'cowl' },
  cutout: { words: /cut[- ]?out|keyhole/i, option: (s) => s.neckline === 'keyhole' },
  corset: { words: /corset|bustier|bon(ing|ed)/i, option: (s) => s.bodiceSeams === 'corset' },
  princess_seams: {
    words: /princess/i,
    option: (s) =>
      ['princess_shoulder', 'princess_armhole', 'corset'].includes(s.bodiceSeams ?? ''),
  },
  empire: { words: /empire/i, option: (s, f) => f === 'dress' && s.waistPosition === 'empire' },
  v_waist: {
    words: /(v|point(ed)?|basque)[- ]waist/i,
    option: (s, f) => f === 'dress' && s.waistPosition === 'basque',
  },
  peplum: { words: /peplum/i, option: (s) => s.peplum },
  mermaid: {
    words: /mermaid|trumpet|fishtail/i,
    option: (s, f) => skirted(f) && ['mermaid', 'trumpet'].includes(s.skirt),
  },
  ball_gown: {
    words: /ball[- ]?gown|full (gathered |circle )?skirt|voluminous/i,
    option: (s, f) =>
      skirted(f) &&
      (s.skirt === 'ball_gown' ||
        (['gathered', 'circle', 'half_circle', 'tiered', 'pleated', 'gored'].includes(s.skirt) &&
          ['floor', 'ankle'].includes(s.length))),
  },
  a_line: {
    words: /a[- ]line|flared skirt|fit[- ]and[- ]flare/i,
    option: (s, f) =>
      skirted(f) && ['a_line', 'flared', 'half_circle', 'circle', 'gored'].includes(s.skirt),
  },
  tiered: { words: /tier/i, option: (s, f) => skirted(f) && s.skirt === 'tiered' },
  train: { words: /train/i, option: (s, f) => skirted(f) && (s.train ?? 'none') !== 'none' },
  slit: {
    words: /slit/i,
    option: (s, f) => (skirted(f) || s.topType === 'kurta') && (s.slit ?? 'none') !== 'none',
  },
  side_slits: {
    words: /slit/i,
    option: (s, f) => (skirted(f) || s.topType === 'kurta') && s.slit === 'side',
  },
  high_low: {
    words: /high[- ]?low|asymmetric(al)? hem|dipped hem/i,
    option: (s, f) => skirted(f) && s.hemLine === 'high_low',
  },
  // G5 part 2: recipe steps count as drafted options.
  asymmetric: { words: /asymmetr/i, option: (s) => hasStep(s, (x) => x.op === 'unfold') },
  wrap: { words: /wrap/i, option: (s) => s.wrap },
  drape: { words: /drap|swag|sash|twist/i },
  ruching: {
    words: /ruch|shirr|gathered bodice/i,
    option: (s) => (s.layers ?? []).some((l) => l.kind === 'drape'),
  },
  cascade_ruffle: {
    words: /cascad|flounce|waterfall/i,
    option: (s) => hasStep(s, (x) => x.op === 'add_panel' && x.kind === 'cascade'),
  },
  ruffles: {
    words: /ruffle|frill|flounce/i,
    option: (s) =>
      s.ruffles.length > 0 ||
      hasStep(s, (x) => x.op === 'add_panel' && (x.kind === 'ruffle' || x.kind === 'cascade')),
  },
  // G6: layers.
  overskirt: {
    words: /overskirt|over[- ]?skirt|overlay|open[- ]front skirt/i,
    option: (s) => (s.layers ?? []).some((l) => l.kind === 'overskirt'),
  },
  cape: {
    words: /cape|cloak/i,
    option: (s) => (s.layers ?? []).some((l) => l.kind === 'cape'),
  },
  cape_sleeve: {
    words: /cape[- ]sleeve|flutter|draped sleeve/i,
    option: (s) => s.sleeveStyle === 'cape' || s.sleeveStyle === 'flutter',
  },
  // G3 part 2: sleeve construction.
  raglan: { words: /raglan/i, option: (s) => s.sleeveCut === 'raglan' },
  kimono_sleeve: { words: /kimono|dolman|batwing/i, option: (s) => s.sleeveCut === 'kimono' },
  puff_sleeve: { words: /puff/i, option: (s) => s.sleeveStyle === 'puff' },
  bishop_sleeve: { words: /bishop|balloon sleeve/i, option: (s) => s.sleeveStyle === 'bishop' },
  bell_sleeve: {
    words: /bell|flared sleeve/i,
    option: (s) => s.sleeveStyle === 'flared' || s.sleeveStyle === 'bell',
  },
  sheer_sleeve: { words: /sheer|organza|tulle|chiffon/i },
  sleeveless: { words: /sleeveless/i, option: (s) => s.sleeve === 'none' },
  long_sleeve: { words: /long[- ]sleeve/i, option: (s) => s.sleeve === 'long' },
  bow: { words: /\bbow/i, option: (s) => (s.ornaments ?? []).some((o) => o.kind === 'bow') },
  sculptural: {
    words: /sculpt|petal|3d|three[- ]dimensional|rosette|flower/i,
    option: (s) => (s.ornaments ?? []).some((o) => o.kind !== 'bow'),
  },
  lace_up: { words: /lace[- ]?up|lacing|corset back/i, option: (s) => s.closure === 'lacing' },
  belt: { words: /belt|sash|obi/i },
  pleats: {
    words: /pleat/i,
    option: (s) => s.pleats !== 'none' || s.skirt === 'pleated' || s.backPleat,
  },
  smocking: { words: /smock|shirr/i },
  wide_leg: {
    words: /wide[- ]leg|palazzo|sharara|wide trousers/i,
    option: (s, f) => legged(f) && ['wide', 'extra_wide', 'sharara', 'gharara'].includes(s.leg),
  },
  flare_leg: { words: /flare|bell[- ]bottom|bootcut/i },
  cargo: { words: /cargo/i, option: (s) => s.cargoPockets },
  harem: {
    words: /harem|dhoti|balloon|jodhpur|patiala/i,
    option: (s, f) => legged(f) && ['harem', 'salwar', 'dhoti'].includes(s.leg),
  },
  shorts_len: {
    words: /shorts/i,
    option: (s, f) => legged(f) && ['shorts', 'above_knee'].includes(s.length),
  },
  notched_lapel: { words: /notch|lapel/i, option: (s) => s.collar === 'notched' },
  // G7 (ADR-104): lapel shapes and fastening.
  peak_lapel: {
    words: /peak(ed)? lapel/i,
    option: (s) => s.collar === 'notched' && s.lapel === 'peak',
  },
  shawl_collar: {
    words: /shawl/i,
    option: (s) => s.collar === 'notched' && s.lapel === 'shawl',
  },
  double_breasted: {
    words: /double[- ]?breasted/i,
    option: (s) => s.closure === 'front_buttons' && s.breasted === 'double',
  },
  mandarin_collar: {
    words: /mandarin|band collar|nehru|stand collar/i,
    option: (s) => s.collar === 'mandarin',
  },
  shirt_collar: {
    words: /shirt collar|collar/i,
    option: (s) => ['shirt', 'camp'].includes(s.collar),
  },
  hood: { words: /hood/i, option: (s) => s.hood },
  knit: {
    words: /knit|rib|jersey/i,
    option: (s) =>
      s.topType === 'tshirt' || s.ribbing || ['hoodie', 'sweatshirt'].includes(s.jacketType),
  },
  // G4 (ADR-107): kali skirts on lehengas and anarkalis.
  kali_panels: { words: /kali|gore|panel/i, option: (s) => s.skirt === 'kali' },
  anarkali: {
    words: /anarkali/i,
    option: (s, f) => f === 'top' && s.topType === 'kurta' && s.skirt === 'kali',
  },
  // G4 part 2: a dupatta read as a textile of the spec.
  dupatta: {
    words: /dupatta|stole|chunni|scarf/i,
    option: (_s, _f, spec) => (spec.textiles ?? []).some((t) => t.kind === 'dupatta'),
  },
  embroidery: { words: /embroid|bead|sequin|zari|mirror|appliq|lace/i },
  pinafore: { words: /pinafore/i },
  braces: { words: /brace|suspender/i },
};

export const evalExpectationSchema = z.object({
  id: z.string().min(1),
  file: z.string().min(1),
  tier: z.enum(EVAL_TIERS),
  view: z.string(),
  description: z.string(),
  audience: z.enum(['women', 'men', 'girls', 'boys']),
  garments: z
    .array(z.object({ family: z.string().transform(targetFamily), name: z.string().optional() }))
    .min(1),
  features: z.array(
    z.string().refine((f) => f in EVAL_FEATURES, { message: 'unknown evaluation feature' }),
  ),
  /** Designs drawn in the image (1 unless it is a sheet or collage). */
  designs: z.number().int().min(1).default(1),
});
export type EvalExpectation = z.infer<typeof evalExpectationSchema>;

export const evalExpectationsSchema = z.object({
  version: z.literal(1),
  samples: z.array(evalExpectationSchema),
});

/**
 * How a reading handled an expected feature:
 * - `option` — a pattern option drafts it;
 * - `flagged` — named in the "add by hand" details or notes (honest leftover);
 * - `described` — only in the description or garment name (the user may not notice it is missing);
 * - `missing` — not mentioned at all (silently dropped).
 */
export type FeatureOutcome = 'option' | 'flagged' | 'described' | 'missing';

export interface SampleScore {
  id: string;
  tier: EvalTier;
  audience: { expected: PatternAudience; read: PatternAudience | null; ok: boolean };
  garments: {
    expected: number;
    read: number;
    ok: boolean;
    /** Expected families today's engine can draft (nearest), and how many the reading matched. */
    nearest: PatternFamily[];
    read_families: PatternFamily[];
    matched: number;
    /** Expected garments with no family today (kurta → top counts as nearest, cape does not). */
    unsupported: TargetFamily[];
  };
  features: Record<string, FeatureOutcome>;
  /** The image holds several designs. */
  sheet: boolean;
  /** G2: designs the reading found (0 or 1 = a single design). */
  designsRead: number;
  /** G5: recipe steps the AI proposed, and how many of them the drafting engine applied. */
  steps?: { proposed: number; applied: number };
  error?: string;
}

function multisetMatch<T>(a: readonly T[], b: readonly T[]): number {
  const left = [...b];
  let n = 0;
  for (const x of a) {
    const i = left.indexOf(x);
    if (i >= 0) {
      left.splice(i, 1);
      n++;
    }
  }
  return n;
}

export function scoreSketchReading(exp: EvalExpectation, a: SketchAnalysis): SampleScore {
  const pattern = exp.garments.filter((g) => !TEXTILES.includes(g.family));
  const nearest = pattern
    .map((g) => nearestTodayFamily(g.family))
    .filter((f): f is PatternFamily => f !== null);
  const unsupported = pattern
    .filter((g) => nearestTodayFamily(g.family) === null)
    .map((g) => g.family);
  const read = garmentsOf(a.spec);
  const readFamilies = read.map((g) => g.family);
  const matched = multisetMatch(nearest, readFamilies);

  const flaggedText = [
    ...a.reading.details,
    ...a.garments.flatMap((g) => g.details),
    ...a.notes,
  ].join('\n');
  const describedText = [
    a.reading.description,
    a.reading.label,
    a.classification.label,
    a.classification.description,
    ...a.garments.map((g) => g.label),
  ].join('\n');

  const features: Record<string, FeatureOutcome> = {};
  for (const f of exp.features) {
    const def = EVAL_FEATURES[f]!;
    features[f] = read.some((g) => def.option?.(g.style, g.family, a.spec))
      ? 'option'
      : def.words.test(flaggedText)
        ? 'flagged'
        : def.words.test(describedText)
          ? 'described'
          : 'missing';
  }

  return {
    id: exp.id,
    tier: exp.tier,
    audience: {
      expected: exp.audience,
      read: a.spec.audience ?? null,
      ok: a.spec.audience === exp.audience,
    },
    garments: {
      expected: pattern.length,
      read: read.length,
      ok: pattern.length === read.length,
      nearest,
      read_families: readFamilies,
      matched,
      unsupported,
    },
    features,
    sheet: exp.designs > 1,
    designsRead: a.classification.designs?.length ?? 0,
    steps: aiStepOutcome(a.spec),
  };
}

/** AI-proposed recipe steps of a reading and how many replay (no "not applied" note). */
export function aiStepOutcome(spec: PatternSpec): { proposed: number; applied: number } {
  const proposed = garmentsOf(spec).reduce(
    (t, g) => t + (g.style.recipe ?? []).filter((x) => x.source === 'ai').length,
    0,
  );
  if (!proposed) return { proposed: 0, applied: 0 };
  const failed = (() => {
    try {
      return draftPattern(spec).notes.filter((n) => /Recipe step \d+ .*was not applied/.test(n))
        .length;
    } catch {
      return proposed;
    }
  })();
  return { proposed, applied: Math.max(0, proposed - failed) };
}

/** A sample whose reading failed (provider error, unreadable image). */
export function failedScore(exp: EvalExpectation, error: string): SampleScore {
  return {
    id: exp.id,
    tier: exp.tier,
    audience: { expected: exp.audience, read: null, ok: false },
    garments: {
      expected: 0,
      read: 0,
      ok: false,
      nearest: [],
      read_families: [],
      matched: 0,
      unsupported: [],
    },
    features: Object.fromEntries(exp.features.map((f) => [f, 'missing' as const])),
    sheet: exp.designs > 1,
    designsRead: 0,
    error,
  };
}

export interface ScorecardRow {
  tier: EvalTier | 'all';
  samples: number;
  failed: number;
  audienceOk: number;
  garmentCountOk: number;
  /** G2: design sheet recognised as a sheet, single design as single. */
  sheetOk: number;
  /** Matched nearest families ÷ expected nearest families. */
  familyRecall: number;
  features: Record<FeatureOutcome, number>;
}

function row(tier: EvalTier | 'all', scores: readonly SampleScore[]): ScorecardRow {
  const features: Record<FeatureOutcome, number> = {
    option: 0,
    flagged: 0,
    described: 0,
    missing: 0,
  };
  let near = 0;
  let matched = 0;
  for (const s of scores) {
    for (const o of Object.values(s.features)) features[o]++;
    near += s.error ? 0 : s.garments.nearest.length;
    matched += s.garments.matched;
  }
  return {
    tier,
    samples: scores.length,
    failed: scores.filter((s) => s.error).length,
    audienceOk: scores.filter((s) => s.audience.ok).length,
    garmentCountOk: scores.filter((s) => s.garments.ok).length,
    sheetOk: scores.filter((s) => !s.error && s.sheet === s.designsRead > 1).length,
    familyRecall: near ? matched / near : 0,
    features,
  };
}

export function scorecard(scores: readonly SampleScore[]): ScorecardRow[] {
  const rows = EVAL_TIERS.map((t) =>
    row(
      t,
      scores.filter((s) => s.tier === t),
    ),
  ).filter((r) => r.samples > 0);
  return [...rows, row('all', scores)];
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : '—');

/** The scorecard as a Markdown table (for the run summary and the plan file). */
export function scorecardMarkdown(scores: readonly SampleScore[]): string {
  const head =
    '| Tier | Samples | Failed | Audience right | Garment count right | Sheet / single right | Family recall | Features: option · flagged · described · missing |\n' +
    '| ---- | ------- | ------ | -------------- | ------------------- | -------------------- | ------------- | ------------------------------------------------ |';
  const lines = scorecard(scores).map((r) => {
    const total = Object.values(r.features).reduce((x, y) => x + y, 0);
    const f = r.features;
    return `| ${r.tier} | ${r.samples} | ${r.failed} | ${pct(r.audienceOk, r.samples - r.failed)} | ${pct(
      r.garmentCountOk,
      r.samples - r.failed,
    )} | ${pct(r.sheetOk, r.samples - r.failed)} | ${r.samples > r.failed ? `${Math.round(100 * r.familyRecall)} %` : '—'} | ${pct(f.option, total)} · ${pct(
      f.flagged,
      total,
    )} · ${pct(f.described, total)} · ${pct(f.missing, total)} |`;
  });
  return [head, ...lines].join('\n');
}

/** Features most often dropped silently (missing), for deciding what to add next. */
export function topMissingFeatures(
  scores: readonly SampleScore[],
  limit = 15,
): { feature: string; missing: number; expected: number }[] {
  const count = new Map<string, { missing: number; expected: number }>();
  for (const s of scores) {
    for (const [f, o] of Object.entries(s.features)) {
      const c = count.get(f) ?? { missing: 0, expected: 0 };
      c.expected++;
      if (o === 'missing') c.missing++;
      count.set(f, c);
    }
  }
  return [...count.entries()]
    .map(([feature, c]) => ({ feature, ...c }))
    .sort((a, b) => b.missing - a.missing || a.feature.localeCompare(b.feature))
    .slice(0, limit);
}
