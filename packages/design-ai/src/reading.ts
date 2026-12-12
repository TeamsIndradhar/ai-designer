import type { AiImageInput, AiProvider, AiUsage } from '@ai-designer/ai';
import { z } from 'zod';

import {
  SKETCH_GARMENT_TYPES,
  type SketchClassification,
  sketchClassificationSchema,
  type SketchGarmentType,
} from './sketch.js';

/**
 * Design reading (owner request 2026-12-01, doc 14, ADR-101): a professional fashion-design
 * interpretation of the ORIGINAL images — the look, its silhouette and intent, and every element
 * as a tree ordered from the body outwards: constructed garments, draped textiles, panels and
 * overlays, structures, attachments and surface work, with their relations, techniques, materials
 * and proportions — plus the questions to ask the designer. It does not depend on what the pattern
 * engine can draft: the constructed garments that match an engine type are drafted as before
 * (`classificationFromReading`), and the whole reading is kept with the design as its brief.
 */

const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50);

const oneOf = <T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) =>
  z
    .string()
    .transform(slug)
    .transform((s): T[number] => ((values as readonly string[]).includes(s) ? s : fallback))
    .catch(() => fallback as Awaited<T[number]>);

const text = (max: number) => z.string().trim().max(max).catch('').default('');
const texts = (n: number, max = 200) =>
  z.array(z.string().trim().max(max)).max(n).catch([]).default([]);
const unit = z.coerce.number().min(0).max(1);
const point = z.object({
  x: z.coerce.number().min(-0.2).max(1.2),
  y: z.coerce.number().min(-0.2).max(1.2),
  smooth: z.boolean().optional(),
});

export const ElementKinds = [
  'constructed_garment',
  'draped_textile',
  'panel_or_overlay',
  'structure',
  'attachment',
  'surface',
] as const;
export type ElementKind = (typeof ElementKinds)[number];

export const RelationKinds = [
  'attached_to',
  'layered_over',
  'layered_under',
  'wraps_around',
  'emerges_from',
  'tucked_into',
  'worn_with',
] as const;

/** What the designer chose for an element in the review (part 3 builds the last two). */
export const ElementTreatments = ['draft', 'free_form', 'note'] as const;
export type ElementTreatment = (typeof ElementTreatments)[number];

const engineType = z
  .union([z.string(), z.null()])
  .transform((s) => (s === null ? null : slug(s)))
  .transform((s) =>
    s && (SKETCH_GARMENT_TYPES as readonly string[]).includes(s) ? (s as SketchGarmentType) : null,
  )
  .catch(null)
  .default(null);

export const readingElementSchema = z.object({
  key: z.string().transform((s) => slug(s) || 'element'),
  name: z.string().trim().min(1).max(120).catch('Element'),
  kind: oneOf(ElementKinds, 'constructed_garment'),
  /** The designer's word for it ("saree", "corset bodice", "cathedral train", "cape"). */
  type: text(80),
  /** The nearest garment type the pattern engine drafts, and how well it fits (0–1). */
  engineType,
  engineFit: unit.catch(0).default(0),
  parentKey: z
    .union([z.string(), z.null()])
    .transform((s) => (s ? slug(s) : null))
    .catch(null)
    .default(null),
  /** 0 = next to the body; higher = further out. */
  layer: z.coerce.number().int().min(0).max(20).catch(0).default(0),
  relations: z
    .array(
      z.object({
        kind: oneOf(RelationKinds, 'worn_with'),
        target: z.string().transform(slug),
        note: text(200),
      }),
    )
    .max(12)
    .catch([])
    .default([]),
  side: oneOf(['center', 'left', 'right', 'both'] as const, 'center').default('center'),
  view: oneOf(['front', 'back', 'both'] as const, 'front').default('front'),
  description: text(1200),
  /** Draping, pleating (type, direction, count), gathering, smocking, boning, bias cut… */
  techniques: texts(16),
  material: z
    .object({
      fabricKey: z.string().max(60).nullable().catch(null).default(null),
      description: text(300),
      weight: oneOf(['sheer', 'light', 'medium', 'heavy', 'rigid', 'unknown'] as const, 'unknown'),
      drape: oneOf(['fluid', 'soft', 'crisp', 'structured', 'unknown'] as const, 'unknown'),
      sheen: oneOf(['matte', 'satin', 'glossy', 'metallic', 'unknown'] as const, 'unknown'),
      transparency: oneOf(['opaque', 'semi_sheer', 'sheer', 'unknown'] as const, 'unknown'),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .nullable()
        .catch(null)
        .default(null),
    })
    .catch({
      fabricKey: null,
      description: '',
      weight: 'unknown',
      drape: 'unknown',
      sheen: 'unknown',
      transparency: 'unknown',
      color: null,
    })
    .default({
      fabricKey: null,
      description: '',
      weight: 'unknown',
      drape: 'unknown',
      sheen: 'unknown',
      transparency: 'unknown',
      color: null,
    }),
  /** Where it starts and ends on the body ("left shoulder → floor, wraps the waist twice"). */
  placement: text(300),
  /** Estimates in millimetres (length, width, drop, train length, fabric length…). */
  measurementsMm: z.record(z.string(), z.coerce.number().min(0).max(20_000)).catch({}).default({}),
  /** Bounding box on the clearest image and the outline traced in it (0–1, like ADR-057). */
  region: z
    .object({
      imageIndex: z.coerce.number().int().min(0),
      x: unit,
      y: unit,
      width: unit,
      height: unit,
    })
    .nullable()
    .catch(null)
    .default(null),
  outline: z.array(point).min(3).max(80).nullable().catch(null).default(null),
  details: texts(20),
  /** What cannot be seen (the back, what is under an overlay…). */
  hidden: texts(8),
  confidence: unit.catch(0.6).default(0.6),
});
export type ReadingElement = z.infer<typeof readingElementSchema>;

export const designReadingSchema = z.object({
  look: z
    .object({
      label: z.string().trim().min(1).max(160).catch('Design'),
      gender: oneOf(['male', 'female', 'unisex'] as const, 'unisex'),
      ageGroup: oneOf(['adult', 'child'] as const, 'adult'),
      ageYears: z.coerce.number().min(0).max(18).nullable().catch(null).default(null),
      silhouette: text(200),
      symmetry: oneOf(['symmetric', 'asymmetric'] as const, 'symmetric'),
      occasion: text(120),
      /** The designer's intent in a few sentences: the idea the reading must preserve. */
      concept: text(1200),
      description: text(2000),
      views: texts(6, 20),
      confidence: unit.catch(0.6).default(0.6),
    })
    .catch({
      label: 'Design',
      gender: 'unisex',
      ageGroup: 'adult',
      ageYears: null,
      silhouette: '',
      symmetry: 'symmetric',
      occasion: '',
      concept: '',
      description: '',
      views: [],
      confidence: 0.3,
    }),
  elements: z.array(readingElementSchema).max(40).catch([]).default([]),
  fabrics: z
    .array(
      z.object({
        key: z.string().transform((s) => slug(s) || 'fabric'),
        name: z.string().trim().min(1).max(120).catch('Fabric'),
        imageIndex: z.coerce.number().int().min(0).nullable().catch(null).default(null),
        description: text(400),
      }),
    )
    .max(12)
    .catch([])
    .default([]),
  /** Statements of intent the result must keep ("the pallu is the focal point"). */
  intent: texts(12, 300),
  questions: z
    .array(
      z.object({
        key: z.string().transform((s) => slug(s) || 'question'),
        question: z.string().trim().min(1).max(300),
        elementKey: z
          .union([z.string(), z.null()])
          .transform((s) => (s ? slug(s) : null))
          .catch(null)
          .default(null),
        options: texts(6, 120),
      }),
    )
    .max(12)
    .catch([])
    .default([]),
  missing: texts(20, 300),
});
export type DesignReading = z.infer<typeof designReadingSchema>;

/**
 * The brief kept with the design (`metadata.brief`): the reading, the designer's answers and the
 * treatment chosen per element in the review.
 */
export interface DesignBrief {
  version: 1;
  reading: DesignReading;
  answers: Record<string, string>;
  treatments: Record<string, ElementTreatment>;
}

// ── prompts ─────────────────────────────────────────────────────────────────

export const READING_SYSTEM = [
  'You are a senior fashion designer and couture pattern maker reading a design for a professional',
  'team (designers, pattern makers, production). Designs may be conventional or not: runway and',
  'competition looks, bridal and couture, draped garments (saree, dupatta, toga, sarong), layered',
  'and overlapping sections, asymmetry, structural pieces (corsetry, boning, cages, crinolines),',
  'experimental shapes and heavy surface work. Read the WHOLE design and keep the designer’s intent.',
  'Never force a design into a standard garment: describe what is there in professional terms. A',
  'draped textile is a draped textile, not a top. Never invent hidden parts — say what is not',
  'visible and ask. Measurements are estimates in millimetres, never claimed as exact.',
].join(' ');

export function readingPrompt(input: {
  images: readonly { label: string }[];
  garmentHint?: string | null;
  audience?: string | null;
  notes?: string | null;
}): string {
  return [
    'Images (read them together as ONE design):',
    ...input.images.map((im, i) => `- Image ${i + 1}: ${im.label}`),
    input.garmentHint ? `The designer says it is: ${input.garmentHint}.` : '',
    input.audience ? `It is for: ${input.audience}.` : '',
    input.notes ? `Designer notes: ${input.notes}` : '',
    '',
    'Return the design reading:',
    '1. look: label (a short professional name), gender (male | female | unisex), ageGroup (adult |',
    '   child) and ageYears for children, silhouette (shape words and proportions), symmetry',
    '   (symmetric | asymmetric), occasion, concept (the idea and what makes the design special, in',
    '   the designer’s terms), description, views shown, confidence.',
    `2. elements: EVERY element of the design, as a tree from the body outwards. kind is one of ${ElementKinds.join(', ')}:`,
    '   - constructed_garment: a sewn garment or part (bodice, blouse, choli, skirt, lehenga, trousers,',
    '     jacket…). Give engineType = the closest of',
    `     ${SKETCH_GARMENT_TYPES.join(', ')}`,
    '     and engineFit 0–1 = how well that standard type describes it (0.9 = a plain shirt; 0.3 =',
    '     only loosely similar). Use null when nothing fits.',
    '   - draped_textile: an unsewn or barely sewn length of fabric arranged on the body (saree,',
    '     dupatta, toga, sarong, stole). Describe the wrapping, pleats (count, depth, direction),',
    '     where it is tucked and anchored, and estimate its fabric length and width in mm.',
    '   - panel_or_overlay: cape, train, overskirt, apron, peplum, godets, asymmetric panel, layer of',
    '     tulle…; structure: corset, boning, cage, crinoline, hoops, wire, padding; attachment: belt,',
    '     sash, harness, detachable collar or sleeves; surface: embroidery, beading, sequins,',
    '     appliqué, ruffles, fringe, feathers, cut-work, prints (as elements when they shape the look).',
    '   For each element: key (unique snake_case), name, type (the professional word), parentKey,',
    '   layer (0 = next to the body), relations [{ kind, target, note }] with kind one of',
    `   ${RelationKinds.join(', ')}; side (center | left | right | both); view (front | back | both);`,
    '   description; techniques (gathering, pleating with type/direction/count, smocking, draping,',
    '   quilting, bias cut, boning, raw edges…); material { fabricKey, description, weight (sheer |',
    '   light | medium | heavy | rigid), drape (fluid | soft | crisp | structured), sheen (matte |',
    '   satin | glossy | metallic), transparency (opaque | semi_sheer | sheer), color as #RRGGBB };',
    '   placement on the body; measurementsMm estimates; region (bounding box on the clearest image,',
    '   0–1, imageIndex counted from 0) and outline (6–40 points tracing its visible edge, clockwise,',
    '   normalized to its own region; "smooth": true where the edge curves) — required for every',
    '   element that is not a constructed_garment; details; hidden (what is not visible);',
    '   confidence.',
    '3. fabrics: the materials seen ({ key, name, imageIndex of a swatch if one was uploaded,',
    '   description }); link elements to them with material.fabricKey.',
    '4. intent: short statements the result must preserve (focal points, proportions, movement).',
    '5. questions: what you need the designer to confirm instead of guessing (hidden back, how a',
    '   drape is anchored, what is under an overlay), each { key, question, elementKey, options }.',
    '6. missing: what production would still need (exact measurements, fabric composition…).',
    'Read photos for drape, layering, sheen and transparency; read sketches for construction lines.',
    'A redrawn line sketch, when given, is a simplification made by AI: trust the original images.',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export const READING_SHAPE = `{
  "look": { "label": "Nivi-drape saree with cropped choli", "gender": "female", "ageGroup": "adult", "ageYears": null, "silhouette": "column with a diagonal drape over the left shoulder", "symmetry": "asymmetric", "occasion": "festive", "concept": "…", "description": "…", "views": ["front"], "confidence": 0.8 },
  "elements": [
    { "key": "choli", "name": "Choli", "kind": "constructed_garment", "type": "cropped blouse", "engineType": "blouse", "engineFit": 0.7, "parentKey": null, "layer": 0, "relations": [], "side": "center", "view": "front", "description": "…", "techniques": ["bust darts"], "material": { "fabricKey": "silk_a", "description": "raw silk", "weight": "medium", "drape": "soft", "sheen": "satin", "transparency": "opaque", "color": "#8a1c2b" }, "placement": "shoulders to under the bust", "measurementsMm": { "length": 380 }, "region": null, "outline": null, "details": ["back hook closure (not visible)"], "hidden": ["back"], "confidence": 0.8 },
    { "key": "saree", "name": "Saree", "kind": "draped_textile", "type": "saree, nivi drape", "engineType": null, "engineFit": 0, "parentKey": null, "layer": 2, "relations": [{ "kind": "tucked_into", "target": "petticoat", "note": "pleats tucked at centre front" }, { "kind": "layered_over", "target": "choli", "note": "pallu over the left shoulder" }], "side": "both", "view": "front", "description": "…", "techniques": ["7 knife pleats at centre front, 120 mm deep, facing left", "pallu pleated over the left shoulder"], "material": { "fabricKey": "silk_a", "description": "…", "weight": "light", "drape": "fluid", "sheen": "satin", "transparency": "opaque", "color": "#8a1c2b" }, "placement": "wraps the waist once, pleats at centre front, pallu over the left shoulder to the back knee", "measurementsMm": { "fabric_length": 5500, "fabric_width": 1150 }, "region": { "imageIndex": 0, "x": 0.2, "y": 0.18, "width": 0.6, "height": 0.8 }, "outline": [{ "x": 0.55, "y": 0 }, { "x": 1, "y": 0.4, "smooth": true }, { "x": 0.9, "y": 1 }, { "x": 0.1, "y": 1 }, { "x": 0.2, "y": 0.35, "smooth": true }], "details": ["zari border 80 mm"], "hidden": ["how the pallu falls at the back"], "confidence": 0.75 }
  ],
  "fabrics": [{ "key": "silk_a", "name": "Red silk with zari border", "imageIndex": null, "description": "…" }],
  "intent": ["The diagonal line of the pallu is the focal point"],
  "questions": [{ "key": "pallu_back", "question": "How long should the pallu fall at the back?", "elementKey": "saree", "options": ["to the knee", "to the hem"] }],
  "missing": ["Exact body measurements", "Fabric composition"]
}`;

export const READING_CHECK_SYSTEM = [
  'You are a senior fashion designer checking a colleague’s reading of a design against the',
  'images before it goes to the pattern room. Fix it, do not rewrite what is right.',
].join(' ');

export function readingCheckPrompt(reading: DesignReading): string {
  return [
    'Check this reading against the images and return the corrected reading (same JSON shape):',
    '- every visible element is listed (layers, overlays, drapes, attachments, surface work);',
    '- kinds are right (draped fabric is draped_textile, not a constructed garment) and nothing is',
    '  forced into a standard garment it is not; engineFit is honest;',
    '- layers and relations are coherent (what is over / under / attached to what);',
    '- asymmetry, proportions and the concept match what is shown;',
    '- anything not visible is listed under hidden or asked in questions, not invented.',
    '',
    'Current reading:',
    JSON.stringify(reading),
  ].join('\n');
}

// ── the reading ─────────────────────────────────────────────────────────────

export async function readDesign(
  input: {
    images: readonly AiImageInput[];
    garmentHint?: string | null;
    audience?: string | null;
    notes?: string | null;
  },
  deps: {
    provider: AiProvider;
    recordUsage?(u: AiUsage, outcome: 'succeeded' | 'failed'): Promise<void>;
    progress?(stage: string): Promise<void>;
  },
): Promise<DesignReading> {
  await deps.progress?.('Reading the design');
  const first = await deps.provider.generateStructured({
    task: 'design_reading',
    system: READING_SYSTEM,
    prompt: readingPrompt({
      images: input.images.map((i, n) => ({ label: i.label ?? `image ${n + 1}` })),
      garmentHint: input.garmentHint ?? null,
      audience: input.audience ?? null,
      notes: input.notes ?? null,
    }),
    images: input.images,
    schema: designReadingSchema,
    shapeHint: READING_SHAPE,
    temperature: 0.2,
  });
  await deps.recordUsage?.(first.usage, 'succeeded');
  await deps.progress?.('Checking the reading');
  try {
    const checked = await deps.provider.generateStructured({
      task: 'design_reading_check',
      system: READING_CHECK_SYSTEM,
      prompt: readingCheckPrompt(first.data),
      images: input.images,
      schema: designReadingSchema,
      shapeHint: READING_SHAPE,
      temperature: 0.1,
    });
    await deps.recordUsage?.(checked.usage, 'succeeded');
    // A check that lost the elements is not an improvement.
    return normalizeReading(checked.data.elements.length ? checked.data : first.data);
  } catch {
    return normalizeReading(first.data);
  }
}

/** Unique keys, parents and relation targets that exist, layers in order. */
export function normalizeReading(r: DesignReading): DesignReading {
  const seen = new Set<string>();
  const elements = r.elements.map((e) => {
    let key = e.key;
    for (let n = 2; seen.has(key); n++) key = `${e.key}_${n}`;
    seen.add(key);
    return { ...e, key };
  });
  const keys = new Set(elements.map((e) => e.key));
  return {
    ...r,
    elements: elements
      .map((e) => ({
        ...e,
        parentKey:
          e.parentKey && keys.has(e.parentKey) && e.parentKey !== e.key ? e.parentKey : null,
        relations: e.relations.filter((x) => keys.has(x.target) && x.target !== e.key),
        engineType: e.kind === 'constructed_garment' ? e.engineType : null,
      }))
      .sort((a, b) => a.layer - b.layer),
    questions: r.questions.map((q) => ({
      ...q,
      elementKey: q.elementKey && keys.has(q.elementKey) ? q.elementKey : null,
    })),
  };
}

/** Default treatment per element: draft what the engine drafts well, free-form the rest. */
/** Draped textiles worn as a length of cloth (they become a flat length with drape steps). */
const DRAPED_LENGTH =
  /\bsar(ee|i)\b|dupatta|chunni|odhni|stole|shawl|scarf|sarong|lungi|mundu|pareo|kanga|toga|himation|chiton|peplos|dhoti|veshti|wrap skirt/i;

export function defaultTreatment(e: ReadingElement): ElementTreatment {
  if (e.kind === 'constructed_garment' && e.engineType && e.engineFit >= 0.5) return 'draft';
  if (e.kind === 'surface' || e.kind === 'attachment') return 'note';
  // Drapes, ruching, insets and capelets sewn into another garment are part of it: a traced or
  // rectangular piece would be a wrong pattern, so they stay notes on that garment.
  const partOf =
    !!e.parentKey || e.relations.some((r) => r.kind === 'attached_to' || r.kind === 'emerges_from');
  if (e.kind === 'draped_textile')
    return !partOf &&
      (DRAPED_LENGTH.test(`${e.name} ${e.type}`) || !!e.measurementsMm['fabric_length'])
      ? 'free_form'
      : 'note';
  if (partOf) return 'note';
  return 'free_form';
}

export function briefOf(reading: DesignReading): DesignBrief {
  return {
    version: 1,
    reading,
    answers: {},
    treatments: Object.fromEntries(reading.elements.map((e) => [e.key, defaultTreatment(e)])),
  };
}

const SECTION: Record<string, 'upper' | 'lower' | 'full'> = {
  skirt: 'lower',
  trousers: 'lower',
  jeans: 'lower',
  chinos: 'lower',
  joggers: 'lower',
  leggings: 'lower',
  shorts: 'lower',
  dress: 'full',
  frock: 'full',
  gown: 'full',
  jumpsuit: 'full',
  romper: 'full',
  dungarees: 'full',
  shortalls: 'full',
};

/**
 * The garments the pattern engine drafts, from the reading: the top-level constructed garments with
 * an engine type, in the order the engine expects (≤ 4). Null when there are none (the reading is
 * then kept as the brief and the old classification runs).
 */
export function classificationFromReading(
  r: DesignReading,
  treatments?: Record<string, ElementTreatment>,
): SketchClassification | null {
  const garments = r.elements
    .filter(
      (e) =>
        e.kind === 'constructed_garment' &&
        e.engineType &&
        !e.parentKey &&
        (treatments ? treatments[e.key] === 'draft' : e.engineFit >= 0.3),
    )
    .slice(0, 4)
    .map((e) => ({
      type: e.engineType!,
      section: SECTION[e.engineType!] ?? 'upper',
      label: e.name,
      confidence: Math.min(e.confidence, Math.max(0.3, e.engineFit)),
    }));
  if (!garments.length) return null;
  return sketchClassificationSchema.parse({
    gender: r.look.gender,
    ageGroup: r.look.ageGroup,
    ageYears: r.look.ageYears,
    sections: [...new Set(garments.map((g) => g.section))],
    garments,
    label: r.look.label,
    views: r.look.views,
    confidence: r.look.confidence,
    description: r.look.description,
  });
}
