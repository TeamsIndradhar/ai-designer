import { z } from 'zod';

import {
  classificationFromReading,
  type DesignReading,
  defaultTreatment,
  ElementKinds,
  ElementTreatments,
} from './reading.js';

/**
 * Doc 14, part 4 — the evaluation set for the design reading. Each case is a reference image
 * (freely licensed photo or a drawn sketch) with what a professional designer would expect the
 * reading to contain: the elements and their kinds, what must be drafted and what must NOT be
 * forced into a standard garment. `scoreReading` turns a reading into checks and a score (0–1), so
 * prompt changes can be compared run against run (fake provider in CI, real models on demand).
 */

export const expectedElementSchema = z.object({
  /** What the check is called in the report ("saree as a draped textile"). */
  label: z.string().min(1).max(120),
  /** Accepted kinds (one or several). */
  kind: z.union([z.enum(ElementKinds), z.array(z.enum(ElementKinds)).min(1)]),
  /** Case-insensitive regular expression tried on the element's name and type. */
  match: z.string().min(1).max(200),
  /** Nearest pattern block expected (null = must have none, i.e. not forced into a block). */
  engineType: z.string().nullable().optional(),
  /** Default treatment expected from the reading (draft / free_form / note). */
  treatment: z.enum(ElementTreatments).optional(),
  /** Words at least one of which must appear in its techniques, placement or details. */
  mentions: z.array(z.string().min(1).max(60)).max(10).optional(),
});
export type ExpectedElement = z.infer<typeof expectedElementSchema>;

export const readingCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{2,60}$/),
  title: z.string().min(1).max(160),
  /** File name inside the case set's `images/` folder. */
  image: z.string().min(1).max(200),
  /** How the image is given: a photo is read as the design, a sketch as a sketch. */
  mode: z.enum(['photo', 'sketch']).default('photo'),
  hint: z.string().max(200).nullable().default(null),
  notes: z.string().max(1000).nullable().default(null),
  audience: z.enum(['men', 'women', 'girls', 'boys']).nullable().default(null),
  /** Where the picture comes from and under which licence (shown in the report). */
  source: z
    .object({ url: z.string().max(500), licence: z.string().max(80), author: z.string().max(200) })
    .nullable()
    .default(null),
  expect: z.object({
    symmetry: z.enum(['symmetric', 'asymmetric']).optional(),
    elements: z.array(expectedElementSchema).min(1).max(20),
    /** Garment types that must be drafted (blouse, skirt…) — exactly these, in any order. */
    drafted: z.array(z.string()).max(4).optional(),
    /** Engine types no element may be forced into (e.g. "top" for a saree). */
    forbidEngineTypes: z.array(z.string()).max(10).default([]),
    /** At least this many questions for the designer (ambiguous looks). */
    minQuestions: z.number().int().min(0).max(10).default(0),
  }),
});
export type ReadingCase = z.infer<typeof readingCaseSchema>;
export const readingCaseSetSchema = z.object({
  version: z.literal(1),
  cases: z.array(readingCaseSchema).min(1).max(60),
});

export interface ReadingCheck {
  name: string;
  pass: boolean;
  detail: string;
  /** How much the check counts (elements count double). */
  weight: number;
}

export interface ReadingScore {
  caseId: string;
  score: number;
  passed: number;
  total: number;
  checks: ReadingCheck[];
}

const kinds = (k: ExpectedElement['kind']) => (Array.isArray(k) ? k : [k]);

export function scoreReading(reading: DesignReading, c: ReadingCase): ReadingScore {
  const checks: ReadingCheck[] = [];
  const add = (name: string, pass: boolean, detail: string, weight = 1) =>
    checks.push({ name, pass, detail, weight });
  const used = new Set<string>();

  for (const x of c.expect.elements) {
    const re = new RegExp(x.match, 'i');
    const found = reading.elements.find((e) => !used.has(e.key) && re.test(`${e.name} ${e.type}`));
    if (!found) {
      add(x.label, false, `no element matching /${x.match}/`, 2);
      continue;
    }
    used.add(found.key);
    const problems: string[] = [];
    if (!kinds(x.kind).includes(found.kind))
      problems.push(`kind ${found.kind}, expected ${kinds(x.kind).join(' or ')}`);
    if (x.engineType !== undefined && found.engineType !== x.engineType)
      problems.push(
        `pattern block ${found.engineType ?? 'none'}, expected ${x.engineType ?? 'none'}`,
      );
    if (x.treatment && defaultTreatment(found) !== x.treatment)
      problems.push(`treatment ${defaultTreatment(found)}, expected ${x.treatment}`);
    if (x.mentions?.length) {
      const text = [found.placement, ...found.techniques, ...found.details, found.description]
        .join(' ')
        .toLowerCase();
      if (!x.mentions.some((m) => text.includes(m.toLowerCase())))
        problems.push(`mentions none of ${x.mentions.join(', ')}`);
    }
    add(x.label, !problems.length, problems.join('; ') || `${found.name} (${found.kind})`, 2);
  }

  if (c.expect.symmetry)
    add(
      `look is ${c.expect.symmetry}`,
      reading.look.symmetry === c.expect.symmetry,
      `read as ${reading.look.symmetry}`,
    );

  const forced = reading.elements.filter(
    (e) => e.engineType && c.expect.forbidEngineTypes.includes(e.engineType),
  );
  if (c.expect.forbidEngineTypes.length)
    add(
      'nothing forced into a standard garment',
      !forced.length,
      forced.length
        ? forced.map((e) => `${e.name} → ${e.engineType}`).join(', ')
        : `none of ${c.expect.forbidEngineTypes.join(', ')}`,
    );

  if (c.expect.drafted) {
    const drafted = (classificationFromReading(reading)?.garments ?? []).map((g) => g.type).sort();
    const want = [...c.expect.drafted].sort();
    add(
      'drafted garments',
      JSON.stringify(drafted) === JSON.stringify(want),
      `drafted ${drafted.join(', ') || 'none'}, expected ${want.join(', ') || 'none'}`,
    );
  }

  if (c.expect.minQuestions)
    add(
      'asks the designer',
      reading.questions.length >= c.expect.minQuestions,
      `${reading.questions.length} question(s), expected ≥ ${c.expect.minQuestions}`,
    );

  const total = checks.reduce((s, x) => s + x.weight, 0);
  const got = checks.reduce((s, x) => s + (x.pass ? x.weight : 0), 0);
  return {
    caseId: c.id,
    score: total ? Math.round((got / total) * 1000) / 1000 : 0,
    passed: checks.filter((x) => x.pass).length,
    total: checks.length,
    checks,
  };
}

/** Plain-text report of a run (one block per case, then the average). */
export function readingReport(
  results: readonly (ReadingScore & { title?: string; error?: string })[],
): string {
  const lines: string[] = [];
  for (const r of results) {
    lines.push(
      `${r.caseId}${r.title ? ` — ${r.title}` : ''}: ${r.error ? `ERROR ${r.error}` : `${Math.round(r.score * 100)} % (${r.passed}/${r.total})`}`,
    );
    for (const c of r.checks) lines.push(`  ${c.pass ? '✓' : '✗'} ${c.name} — ${c.detail}`);
  }
  const scored = results.filter((r) => !r.error);
  if (scored.length)
    lines.push(
      `Average: ${Math.round((scored.reduce((s, r) => s + r.score, 0) / scored.length) * 100)} % over ${scored.length} case(s)`,
    );
  return lines.join('\n');
}
