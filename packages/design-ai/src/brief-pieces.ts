import {
  allowedPropertyKeys,
  createComponentId,
  createPatternPieceId,
  defaultCatalog,
  type DesignComponent,
  designComponentSchema,
  type GarmentDesignState,
  missingValue,
  type PatternPiece,
  patternPieceSchema,
  type RandomBytes,
} from '@ai-designer/garment-model';
import { attachPath, layoutCanvas } from '@ai-designer/pattern-model';

import type { DesignBrief, ReadingElement } from './reading.js';

/**
 * Doc 14, part 3 — elements the engine cannot draft become editable pieces instead of being
 * forced into a standard garment:
 * - a **draped textile** (saree, dupatta, stole…) becomes a flat fabric length with its real size
 *   and the drape instructions (placement, pleats, wrap order, anchors) on the piece;
 * - any other element chosen as **free-form** becomes a piece traced from its outline on the image,
 *   scaled to the body (marked "free-form, check").
 * Each element gets its own garment group (`set_garment`) so it shows as its own tab. The pieces
 * are `inferred`, `needs_review`, and survive a redraft of the drafted garments.
 */

export interface BriefPiecesResult {
  components: DesignComponent[];
  pieces: PatternPiece[];
  /** Element key → piece id (kept in the brief so the tech pack and look can find them). */
  pieceOf: Record<string, string>;
}

/** Typical flat sizes of draped textiles (length × width, mm) when the reading gives none. */
const DRAPE_SIZES: [RegExp, number, number][] = [
  [/\bsar(ee|i)\b/i, 5500, 1150],
  [/dupatta|chunni|odhni|stole|shawl|scarf/i, 2250, 1000],
  [/sarong|lungi|mundu|pareo|kanga|wrap skirt/i, 2000, 1150],
  [/toga|himation|chiton|peplos/i, 4500, 1500],
  [/dhoti|veshti/i, 4500, 1150],
];

/** Height of the figure on the image (mm) used to scale traced outlines when no size is given. */
const FIGURE_MM = 1700;

const n = (v: number | undefined) => (v !== undefined && v > 0 ? v : undefined);
const clip = (s: string) => (s.length > 300 ? `${s.slice(0, 297)}…` : s);

export function drapedSize(e: ReadingElement): { lengthMm: number; widthMm: number } {
  const m = e.measurementsMm;
  const preset = DRAPE_SIZES.find(([re]) => re.test(`${e.type} ${e.name}`));
  return {
    lengthMm: Math.round(n(m['fabric_length']) ?? n(m['length']) ?? preset?.[1] ?? 2000),
    widthMm: Math.round(n(m['fabric_width']) ?? n(m['width']) ?? preset?.[2] ?? 1100),
  };
}

/** The drape instructions of an element, in order: where it goes, how, and onto what. */
export function drapeInstructions(e: ReadingElement, nameOf: (key: string) => string): string[] {
  return [
    e.placement ? `Drape: ${e.placement}` : null,
    ...e.techniques,
    ...e.relations.map(
      (r) => `${r.kind.replaceAll('_', ' ')} ${nameOf(r.target)}${r.note ? ` — ${r.note}` : ''}`,
    ),
    ...e.details,
  ]
    .filter((x): x is string => !!x)
    .map((x) => clip(x.charAt(0).toUpperCase() + x.slice(1)));
}

function scaledOutline(e: ReadingElement): { x: number; y: number }[] {
  const m = e.measurementsMm;
  const r = e.region;
  const heightMm =
    n(m['length']) ?? n(m['height']) ?? n(m['drop']) ?? (r ? r.height * FIGURE_MM : 600);
  const widthMm = n(m['width']) ?? (r && r.height > 0 ? (heightMm * r.width) / r.height : 400);
  const pts =
    e.outline && e.outline.length >= 3
      ? e.outline
      : [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ];
  return pts.map((p) => ({
    x: Math.round(Math.min(1, Math.max(0, p.x)) * widthMm),
    y: Math.round(Math.min(1, Math.max(0, p.y)) * heightMm),
  }));
}

function groupComponent(id: string, name: string, parentId: string, key: string): DesignComponent {
  const properties: DesignComponent['properties'] = {};
  for (const k of allowedPropertyKeys(defaultCatalog, 'set_garment'))
    properties[k] = missingValue();
  return designComponentSchema.parse({
    componentId: id,
    componentType: 'set_garment',
    displayName: name.slice(0, 120),
    parentComponentId: parentId,
    side: 'none',
    properties,
    tags: [`brief:${key}`, 'pattern'],
  });
}

export function briefPieces(
  brief: DesignBrief,
  opts: { rootComponentId: string; seamAllowanceMm?: number; randomBytes?: RandomBytes },
): BriefPiecesResult {
  const r = brief.reading;
  const nameOf = (key: string) => r.elements.find((e) => e.key === key)?.name ?? key;
  const out: BriefPiecesResult = { components: [], pieces: [], pieceOf: {} };
  for (const e of r.elements) {
    if (brief.treatments[e.key] !== 'free_form') continue;
    const componentId = createComponentId(opts.randomBytes);
    const pieceId = createPatternPieceId(opts.randomBytes);
    out.components.push(groupComponent(componentId, e.name, opts.rootComponentId, e.key));
    const draped = e.kind === 'draped_textile';
    let outline: { x: number; y: number }[];
    let notes: string[];
    if (draped) {
      const { lengthMm: L, widthMm: W } = drapedSize(e);
      outline = [
        { x: 0, y: 0 },
        { x: L, y: 0 },
        { x: L, y: W },
        { x: 0, y: W },
      ];
      notes = [
        `Draped textile: flat length ${(L / 10).toFixed(0)} × ${(W / 10).toFixed(0)} cm (estimate — check).`,
        ...drapeInstructions(e, nameOf),
      ];
    } else {
      outline = scaledOutline(e);
      notes = [
        'Free-form piece traced from the design — check its shape and size.',
        ...(e.placement ? [clip(`Placement: ${e.placement}`)] : []),
        ...e.techniques.map(clip),
        ...e.details.map(clip),
      ];
    }
    const xs = outline.map((p) => p.x);
    const ys = outline.map((p) => p.y);
    const [x0, x1, yMid] = [
      Math.min(...xs),
      Math.max(...xs),
      (Math.min(...ys) + Math.max(...ys)) / 2,
    ];
    const piece = attachPath(
      patternPieceSchema.parse({
        pieceId,
        componentId,
        name: e.name.slice(0, 120),
        outline,
        // A draped length is finished at its edges (selvedge, rolled hems): no seam allowance.
        seamAllowanceMm: draped ? 0 : (opts.seamAllowanceMm ?? 10),
        grainline: {
          from: { x: x0 + (x1 - x0) * 0.2, y: yMid },
          to: { x: x0 + (x1 - x0) * 0.8, y: yMid },
        },
        fabricRole: 'main',
        source: 'inferred',
        status: 'needs_review',
        notes: notes.slice(0, 20),
      }),
    );
    out.pieces.push(piece);
    out.pieceOf[e.key] = pieceId;
  }
  return out;
}

/** Adds the brief's free-form pieces to a new design state and lays the canvas out again. */
export function withBriefPieces(
  state: GarmentDesignState,
  brief: DesignBrief,
  randomBytes?: RandomBytes,
): { state: GarmentDesignState; brief: DesignBrief & { pieces?: Record<string, string> } } {
  const root = state.components.find((c) => c.parentComponentId === null);
  if (!root) return { state, brief };
  const made = briefPieces(brief, {
    rootComponentId: root.componentId,
    ...(state.patternSpec ? { seamAllowanceMm: state.patternSpec.seamAllowanceMm } : {}),
    ...(randomBytes ? { randomBytes } : {}),
  });
  if (!made.pieces.length) return { state, brief };
  const pieces = [...(state.patternPieces ?? []).map(({ canvas: _c, ...p }) => p), ...made.pieces];
  const layout = layoutCanvas(pieces);
  return {
    state: {
      ...state,
      components: [...state.components, ...made.components],
      patternPieces: pieces.map((p) => ({ ...p, canvas: layout.get(p.pieceId)! })),
    },
    brief: { ...brief, pieces: made.pieceOf },
  };
}

type BriefLike = DesignBrief & { pieces?: Record<string, string> };

/** The design brief kept with a design (null when it was not started from a reading). */
export function stateBrief(state: Pick<GarmentDesignState, 'metadata'>): BriefLike | null {
  const b = state.metadata?.['brief'] as BriefLike | undefined;
  return b && typeof b === 'object' && b.reading && Array.isArray(b.reading.elements) ? b : null;
}

/** Ids of the pieces that are draped textiles (flat lengths, not sewn shapes). */
export function drapedPieceIds(state: Pick<GarmentDesignState, 'metadata'>): Set<string> {
  const b = stateBrief(state);
  if (!b?.pieces) return new Set();
  return new Set(
    b.reading.elements
      .filter((e) => e.kind === 'draped_textile' && b.pieces![e.key])
      .map((e) => b.pieces![e.key]!),
  );
}

export interface TechPackBrief {
  label: string;
  concept: string;
  silhouette: string;
  intent: string[];
  elements: {
    name: string;
    kind: string;
    treatment: string;
    placement: string;
    instructions: string[];
    material: string;
    size: string | null;
  }[];
  answers: { question: string; answer: string }[];
  open: string[];
}

const KIND: Record<string, string> = {
  constructed_garment: 'Sewn garment',
  draped_textile: 'Draped textile',
  panel_or_overlay: 'Panel / overlay',
  structure: 'Structure',
  attachment: 'Attachment',
  surface: 'Surface work',
};
const TREATMENT: Record<string, string> = {
  draft: 'Drafted pattern',
  free_form: 'Free-form piece',
  note: 'Note',
};

/** The brief as the tech pack shows it: intent, how each element is made and worn, open questions. */
export function techPackBrief(state: Pick<GarmentDesignState, 'metadata'>): TechPackBrief | null {
  const b = stateBrief(state);
  if (!b) return null;
  const r = b.reading;
  const nameOf = (key: string) => r.elements.find((e) => e.key === key)?.name ?? key;
  return {
    label: r.look.label,
    concept: r.look.concept,
    silhouette: [r.look.silhouette, r.look.symmetry === 'asymmetric' ? 'asymmetric' : '']
      .filter(Boolean)
      .join(' · '),
    intent: r.intent,
    elements: r.elements.map((e) => ({
      name: e.name,
      kind: KIND[e.kind] ?? e.kind,
      treatment: TREATMENT[b.treatments?.[e.key] ?? 'note'] ?? 'Note',
      placement: e.placement,
      instructions: drapeInstructions({ ...e, placement: '' }, nameOf),
      material: [
        e.material.description,
        ...(['weight', 'drape', 'sheen', 'transparency'] as const)
          .map((k) => e.material[k])
          .filter((v) => v !== 'unknown'),
      ]
        .filter(Boolean)
        .join(' · '),
      size:
        e.kind === 'draped_textile'
          ? (({ lengthMm, widthMm }) =>
              `${(lengthMm / 10).toFixed(0)} × ${(widthMm / 10).toFixed(0)} cm flat`)(drapedSize(e))
          : null,
    })),
    answers: r.questions
      .filter((q) => b.answers?.[q.key])
      .map((q) => ({ question: q.question, answer: b.answers[q.key]! })),
    open: [...r.questions.filter((q) => !b.answers?.[q.key]).map((q) => q.question), ...r.missing],
  };
}

/** Lines for the look prompt: the intent and how the non-sewn parts are worn (null when none). */
export function briefLookLines(state: Pick<GarmentDesignState, 'metadata'>): string | null {
  const t = techPackBrief(state);
  const b = stateBrief(state);
  if (!t || !b) return null;
  const worn = b.reading.elements
    .filter((e) => b.treatments?.[e.key] !== 'draft')
    .map((e) => {
      const parts = [e.placement, ...t.elements[b.reading.elements.indexOf(e)]!.instructions]
        .filter(Boolean)
        .slice(0, 6);
      return `- ${e.name} (${(KIND[e.kind] ?? e.kind).toLowerCase()})${parts.length ? `: ${parts.join('; ')}` : ''}`;
    });
  return [
    t.concept ? `Design intent (the designer's brief — keep it): ${t.concept}` : null,
    t.silhouette ? `Silhouette: ${t.silhouette}.` : null,
    worn.length
      ? `Parts that are draped, layered or free-form (worn exactly as described, NOT sewn into a standard garment):\n${worn.join('\n')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
}
