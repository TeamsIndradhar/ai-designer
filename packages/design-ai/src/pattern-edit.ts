import type { AiImageInput, AiProvider } from '@ai-designer/ai';
import {
  garmentsOf,
  type Markup,
  type PathNode,
  type PatternPiece,
  type PatternSpec,
  pathNodeSchema,
  patternStyleSchema,
} from '@ai-designer/garment-model';
import {
  EDGE_LABELS,
  ensurePath,
  flattenPath,
  pieceBounds,
  pieceOutline,
  polygonArea,
  withEditedOutline,
} from '@ai-designer/pattern-model';
import { z } from 'zod';

/**
 * "Apply changes" (ADR-082): the designer's sketch markups on the pattern — lines drawn by hand or
 * point to point, areas to fill, remove or add, notes in plain words — go to the AI together with
 * the pieces they are on. The designer never writes a prompt: the marks and their words are turned
 * into one here. The AI answers with new outlines (seam by seam) for the pieces to change; they
 * are checked and become a proposal the designer previews and accepts. Never applied silently.
 */

type Pt = { x: number; y: number };

export const PATTERN_EDIT_SYSTEM =
  'You are an experienced garment pattern maker working in a pattern CAD program. A designer has ' +
  'sketched changes on flat pattern pieces. Turn the sketch into precise, sewable pattern pieces: ' +
  'follow the drawn lines exactly where they are meant to be the new outline, keep everything ' +
  'that was not marked unchanged, keep seam names, keep seams that are sewn together the same ' +
  'length unless the change requires otherwise, and say what you could not do. Measurements are ' +
  'in millimetres in each piece’s own coordinates (x to the right, y down).';

export const patternEditResultSchema = z.object({
  /** One or two sentences for the designer. */
  summary: z.string().max(800).default(''),
  pieces: z
    .array(
      z.object({
        pieceId: z.string().min(1).max(80),
        /** The whole new outline, in order, each point with the seam that starts there. */
        points: z
          .array(
            z.object({
              x: z.number().finite(),
              y: z.number().finite(),
              edge: z.string().max(40).default(''),
            }),
          )
          .min(3)
          .max(400),
        why: z.string().max(400).default(''),
      }),
    )
    .max(20)
    .default([]),
  warnings: z.array(z.string().max(400)).max(10).default([]),
  /**
   * Prompt mode (U5, ADR-118): style options to change instead of outlines (sleeve length,
   * neckline…). `garment` is "main" or a set garment's key.
   */
  style: z
    .array(
      z.object({
        garment: z.string().max(40).default('main'),
        key: z.string().max(40),
        value: z.union([z.string().max(60), z.number().finite(), z.boolean(), z.null()]),
      }),
    )
    .max(12)
    .default([]),
});
export type PatternEditResult = z.infer<typeof patternEditResultSchema>;

export const PATTERN_EDIT_SHAPE = `{
  "summary": "Rounded the collar points as drawn and shortened the collar by 10 mm; the stand still fits the neckline.",
  "pieces": [
    { "pieceId": "pat_…", "points": [ { "x": 0, "y": 0, "edge": "neckline" }, { "x": 212.5, "y": 0, "edge": "centre_back" }, … ], "why": "new collar point from mark 1" }
  ],
  "warnings": ["Mark 3 is outside every piece — ignored."]
}`;

/** A proposal ready for the editor: checked pieces with their new path (seam names kept). */
export const patternEditProposalSchema = z.object({
  summary: z.string().max(800),
  pieces: z
    .array(
      z.object({
        pieceId: z.string().max(80),
        name: z.string().max(120),
        path: z.array(pathNodeSchema).min(3).max(400),
        why: z.string().max(400).default(''),
        areaChangeMm2: z.number(),
      }),
    )
    .max(20),
  warnings: z.array(z.string().max(400)).max(20),
  /** Marks the proposal answers (they are cleared when it is accepted). */
  markupIds: z.array(z.string()).max(200),
  /** Checked style option changes (U5): applied by redrafting, before any outline change. */
  styleChanges: z
    .array(
      z.object({
        garment: z.string().max(40),
        key: z.string().max(40),
        value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
        label: z.string().max(200),
      }),
    )
    .max(12)
    .default([]),
});
export type PatternEditProposal = z.infer<typeof patternEditProposalSchema>;

const r1 = (n: number) => Math.round(n * 10) / 10;
const edgeName = (n: string) => EDGE_LABELS[n] ?? n.replaceAll('_', ' ');
const INTENT_WORDS: Record<Markup['intent'], string> = {
  change: 'the new outline / shape wanted here',
  remove: 'remove this area from the piece',
  add: 'add this area to the piece',
  fill: 'colour this area (no shape change unless the words ask for one)',
  note: 'a note',
};
const KIND_WORDS: Record<Markup['kind'], string> = {
  freehand: 'freehand line',
  lines: 'straight lines through points',
  curve: 'smooth curve through points',
  area: 'closed area',
  text: 'text note',
};

/** Fewer points for the prompt (every point kept when there are few). */
function thin(pts: readonly Pt[], max: number): Pt[] {
  if (pts.length <= max) return [...pts];
  const step = pts.length / max;
  return Array.from({ length: max }, (_, i) => pts[Math.floor(i * step)]!);
}

export interface PieceData {
  pieceId: string;
  name: string;
  /** Path nodes (corner points of the seams), with the seam that starts there. */
  points: { x: number; y: number; edge: string }[];
  seams: { name: string; label: string; lengthMm: number }[];
  size: { widthMm: number; heightMm: number };
}

export function pieceData(piece: PatternPiece): PieceData {
  const path = ensurePath(piece);
  const flat = flattenPath(path, piece.edges);
  const seams = flat.edges.map((e) => {
    let L = 0;
    for (let i = e.from; i !== e.to; i = (i + 1) % flat.outline.length) {
      const a = flat.outline[i]!;
      const b = flat.outline[(i + 1) % flat.outline.length]!;
      L += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return { name: e.name, label: edgeName(e.name), lengthMm: r1(L) };
  });
  // The flattened outline with seam names (curves as points), so the AI can copy unchanged parts.
  const names: string[] = flat.outline.map(() => '');
  for (const e of flat.edges)
    for (let i = e.from; i !== e.to; i = (i + 1) % flat.outline.length) names[i] = e.name;
  const pts = flat.outline.map((p, i) => ({ x: r1(p.x), y: r1(p.y), edge: names[i]! }));
  const b = pieceBounds(piece);
  return {
    pieceId: piece.pieceId,
    name: piece.name,
    points: pts.length > 160 ? pts.filter((_, i) => i % Math.ceil(pts.length / 160) === 0) : pts,
    seams,
    size: { widthMm: r1(b.width), heightMm: r1(b.height) },
  };
}

/** The marks in words, numbered as on the pictures. */
export function describeMarkups(
  markups: readonly Markup[],
  pieces: readonly PatternPiece[],
): string {
  const names = new Map(pieces.map((p) => [p.pieceId, p.name]));
  return markups
    .map((m, i) => {
      const where = m.pieceId ? `on “${names.get(m.pieceId) ?? 'a piece'}”` : 'off the pieces';
      const what =
        m.kind === 'text' ? 'note' : `${KIND_WORDS[m.kind]}${m.closed ? ' (closed)' : ''}`;
      const fill = m.fill ? `, filled ${m.fill}` : '';
      const words = m.text ? ` — the designer says: “${m.text}”` : '';
      return `Mark ${i + 1} (${what} ${where}): ${INTENT_WORDS[m.intent]}${fill}${words}`;
    })
    .join('\n');
}

export interface PatternEditInput {
  /** Garment description (`patternDescription`). */
  description: string | null;
  pieces: readonly PatternPiece[];
  markups: readonly Markup[];
  /** Extra words for all marks ("make it look like a mandarin collar"). */
  note: string;
  /**
   * Prompt mode (owner request U5, ADR-118): no marks; `note` is the designer's request and
   * `pieceIds` the selection (empty = the whole garment). `spec` lets the AI change style options.
   */
  prompt?: { pieceIds: readonly string[]; spec: PatternSpec | null };
}

/** Style options the AI may change, with their allowed values (from the schema). */
export function styleVocabulary(): Record<string, unknown> {
  const json = z.toJSONSchema(patternStyleSchema, { unrepresentable: 'any' }) as {
    properties?: Record<string, { enum?: unknown[]; type?: unknown; items?: { enum?: unknown[] } }>;
  };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json.properties ?? {}))
    out[k] = v.enum ?? (v.items?.enum ? { list: v.items.enum } : (v.type ?? 'value'));
  return out;
}

export const PATTERN_PROMPT_SYSTEM =
  'You are an experienced garment pattern maker working in a pattern CAD program. A designer ' +
  'describes a change in plain words. If the change matches a style option of the garment ' +
  '(sleeve length, neckline, collar, skirt shape, length, pockets, closure, fit…), change the ' +
  'option — the program redrafts every piece from it, so joined pieces follow. Otherwise change ' +
  'the outlines of the pieces in scope: keep seam names, keep seams that are sewn together the ' +
  'same length unless the change requires otherwise, keep everything not asked for unchanged, ' +
  'and say what you could not do. Measurements are in millimetres in each piece’s own ' +
  'coordinates (x to the right, y down).';

/** The prompt for a plain-words request on the selection or the whole garment (U5). */
export function patternPromptPrompt(input: PatternEditInput): string {
  const scope = input.prompt?.pieceIds ?? [];
  const inScope = scope.length
    ? input.pieces.filter((p) => scope.includes(p.pieceId))
    : input.pieces.slice(0, 14);
  const spec = input.prompt?.spec ?? null;
  const data = {
    scope: scope.length ? 'selected pieces' : 'whole garment',
    garments: spec
      ? garmentsOf(spec).map((g) => ({ garment: g.key, family: g.family, style: g.style }))
      : [],
    styleOptions: spec ? styleVocabulary() : {},
    pieces: inScope.map(pieceData),
    otherPieces: input.pieces
      .filter((p) => !inScope.includes(p))
      .map((p) => ({ pieceId: p.pieceId, name: p.name })),
  };
  return [
    input.description ? `Garment: ${input.description}` : null,
    `The designer asks: “${input.note.trim()}”`,
    scope.length
      ? `They selected: ${inScope.map((p) => `“${p.name}”`).join(', ')}. Change these first; other pieces only where a joined seam must follow (say so in warnings).`
      : 'Nothing is selected: the request is about the whole garment.',
    'What to return: EITHER style option changes in "style" ([{ "garment": "main", "key": "sleeve", "value": "long" }], only keys and values listed in styleOptions) — preferred whenever an option expresses the change — OR, when no option fits, for every piece that must change its WHOLE new outline as points in order (piece mm), each point with the seam ("edge") that starts at it (use the seam names given; a new seam may be "style_seam"). Never both. Do not move or scale a piece. Leave out pieces that stay the same.',
    `<<<DATA\n${JSON.stringify(data)}\nDATA>>>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The prompt (the designer never sees or writes it). Includes the data as one JSON block. */
export function patternEditPrompt(input: PatternEditInput): string {
  const ids = new Set(input.markups.map((m) => m.pieceId).filter(Boolean));
  const pieces = input.pieces.filter((p) => ids.has(p.pieceId));
  const data = {
    pieces: pieces.map(pieceData),
    marks: input.markups.map((m, i) => ({
      mark: i + 1,
      pieceId: m.pieceId,
      kind: m.kind,
      intent: m.intent,
      closed: m.closed,
      fill: m.fill,
      text: m.text,
      points: thin(m.points, 120).map((p) => ({ x: r1(p.x), y: r1(p.y) })),
    })),
  };
  return [
    input.description ? `Garment: ${input.description}` : null,
    'The designer marked these changes on the pattern (the pictures show each marked piece in black with the marks in colour, numbered):',
    describeMarkups(input.markups, input.pieces),
    input.note.trim() ? `The designer adds: “${input.note.trim()}”` : null,
    'What to return: for every piece that has to change, its WHOLE new outline as points in order (piece mm). Each point carries the seam ("edge") that starts at it — use the seam names given; a new seam may be called "style_seam". Copy the points of every part of the outline that does not change. Do not move or scale the piece. A drawn line that starts and ends on the outline replaces the outline between those two places. Pieces without marks do not change, unless a matching seam must follow (then say so in warnings).',
    'Leave out pieces that stay the same. If a mark cannot be done as a pattern change (only colour, only a note), say so in warnings.',
    `<<<DATA\n${JSON.stringify(data)}\nDATA>>>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Reads the data block of a prompt back (the fake provider answers from it). */
export function patternEditData(prompt: string): {
  pieces: PieceData[];
  marks: (Omit<Markup, 'id' | 'widthMm' | 'color' | 'createdAt'> & { mark: number })[];
} | null {
  const m = /<<<DATA\n([\s\S]*?)\nDATA>>>/.exec(prompt);
  if (!m) return null;
  try {
    return JSON.parse(m[1]!) as ReturnType<typeof patternEditData>;
  } catch {
    return null;
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * One marked piece as SVG for the model: the outline in black with seam names, a 10 mm grid, the
 * marks in their colours (fills see-through) with their numbers. Rendered to PNG by the worker.
 */
export function markedPieceSvg(
  piece: PatternPiece,
  markups: readonly Markup[],
  numbers: ReadonlyMap<string, number>,
): string {
  const out = pieceOutline(piece);
  const own = markups.filter((m) => m.pieceId === piece.pieceId);
  const all = [...out, ...own.flatMap((m) => m.points)];
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const pad = 25;
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad;
  const h = Math.max(...ys) - y0 + pad;
  const grid: string[] = [];
  for (let x = Math.ceil(x0 / 10) * 10; x < x0 + w; x += 10)
    grid.push(
      `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + h}" stroke="${x % 50 ? '#eef2f7' : '#d7dee8'}" stroke-width="0.3"/>`,
    );
  for (let y = Math.ceil(y0 / 10) * 10; y < y0 + h; y += 10)
    grid.push(
      `<line x1="${x0}" y1="${y}" x2="${x0 + w}" y2="${y}" stroke="${y % 50 ? '#eef2f7' : '#d7dee8'}" stroke-width="0.3"/>`,
    );
  const flat = flattenPath(ensurePath(piece), piece.edges);
  const labels = flat.edges.map((e) => {
    const mid =
      flat.outline[
        (e.from + Math.floor(((e.to - e.from + flat.outline.length) % flat.outline.length) / 2)) %
          flat.outline.length
      ]!;
    return `<text x="${r1(mid.x)}" y="${r1(mid.y)}" font-size="${Math.max(4, w / 60)}" fill="#475569">${esc(edgeName(e.name))}</text>`;
  });
  const marks = own.map((m) => {
    const d =
      m.points.map((p, i) => `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`).join(' ') +
      (m.closed ? ' Z' : '');
    const n = numbers.get(m.id) ?? 0;
    const at = m.points[0]!;
    const fill = m.closed
      ? (m.fill ?? (m.intent === 'remove' ? '#ef4444' : m.intent === 'add' ? '#22c55e' : 'none'))
      : 'none';
    return (
      (m.kind === 'text'
        ? ''
        : `<path d="${d}" fill="${fill}" fill-opacity="0.3" stroke="${m.color}" stroke-width="${Math.max(0.8, m.widthMm)}" stroke-linejoin="round" stroke-linecap="round"/>`) +
      `<circle cx="${r1(at.x)}" cy="${r1(at.y)}" r="${Math.max(4, w / 70)}" fill="${m.color}"/>` +
      `<text x="${r1(at.x)}" y="${r1(at.y)}" font-size="${Math.max(4, w / 70)}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-weight="bold">${n}</text>`
    );
  });
  const outlineD = out.map((p, i) => `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`).join(' ') + ' Z';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r1(x0)} ${r1(y0)} ${r1(w)} ${r1(h)}" width="1024" height="${Math.round((1024 * h) / w)}">` +
    `<rect x="${r1(x0)}" y="${r1(y0)}" width="${r1(w)}" height="${r1(h)}" fill="#fff"/>${grid.join('')}` +
    `<path d="${outlineD}" fill="#f8fafc" stroke="#111" stroke-width="${Math.max(0.6, w / 400)}"/>${labels.join('')}${marks.join('')}` +
    `<text x="${r1(x0 + 4)}" y="${r1(y0 + Math.max(6, w / 45))}" font-size="${Math.max(5, w / 45)}" fill="#111">${esc(piece.name)} — grid 10 mm</text></svg>`
  );
}

/**
 * The AI's answer checked against the pieces: known pieces only, a sane size and position (the AI
 * must not move or blow up a piece), nodes with seam names; the rest becomes a warning.
 */
export function toPatternEditProposal(
  pieces: readonly PatternPiece[],
  markups: readonly Markup[],
  answer: z.input<typeof patternEditResultSchema>,
  spec: PatternSpec | null = null,
): PatternEditProposal {
  const result = patternEditResultSchema.parse(answer);
  const byId = new Map(pieces.map((p) => [p.pieceId, p]));
  const warnings = [...result.warnings];
  const out: PatternEditProposal['pieces'] = [];
  const styleChanges = spec ? checkStyleChanges(spec, result.style, warnings) : [];
  if (!spec && result.style.length)
    warnings.push('The AI suggested style option changes, which are not possible here — ignored.');
  if (styleChanges.length && result.pieces.length)
    warnings.push(
      'The AI also changed outlines; only the style change is proposed — ask again for the outline change after accepting it.',
    );
  for (const r of styleChanges.length ? [] : result.pieces) {
    const piece = byId.get(r.pieceId);
    if (!piece) {
      warnings.push(`The AI changed a piece that is not in the design (${r.pieceId}) — ignored.`);
      continue;
    }
    const b = pieceBounds(piece);
    const xs = r.points.map((p) => p.x);
    const ys = r.points.map((p) => p.y);
    const span = Math.max(b.width, b.height);
    const tooFar =
      Math.min(...xs) < b.x - span ||
      Math.max(...xs) > b.x + b.width + span ||
      Math.min(...ys) < b.y - span ||
      Math.max(...ys) > b.y + b.height + span;
    const before = Math.abs(polygonArea(pieceOutline(piece)));
    const after = Math.abs(polygonArea(r.points));
    if (tooFar || after < before * 0.2 || after > before * 4) {
      warnings.push(
        `The new outline of ${piece.name} was not usable (moved or out of scale) — left as it is.`,
      );
      continue;
    }
    const known = new Set(
      ensurePath(piece)
        .map((n) => n.seg)
        .filter(Boolean),
    );
    const nodes: PathNode[] = r.points.map((p) => ({
      x: r1(p.x),
      y: r1(p.y),
      in: null,
      out: null,
      smooth: false,
      seg: known.has(p.edge) || /^style_seam(_\d+)?$/.test(p.edge) ? p.edge : '',
    }));
    // A node without a seam continues the seam before it.
    for (let i = 0; i < nodes.length; i++)
      if (!nodes[i]!.seg) nodes[i]!.seg = nodes[(i - 1 + nodes.length) % nodes.length]!.seg;
    const edited = withEditedOutline(piece, nodes);
    out.push({
      pieceId: piece.pieceId,
      name: piece.name,
      path: edited.path ?? nodes,
      why: r.why,
      areaChangeMm2: Math.round(Math.abs(polygonArea(edited.outline)) - before),
    });
  }
  if (!out.length && !styleChanges.length && !warnings.length)
    warnings.push(
      markups.length
        ? 'The AI did not change any piece — try describing the change in words on the mark.'
        : 'The AI did not change anything — try describing the change differently.',
    );
  return {
    summary: result.summary,
    pieces: out,
    warnings: warnings.slice(0, 20),
    markupIds: markups.map((m) => m.id),
    styleChanges,
  };
}

const optionWords = (v: unknown) =>
  typeof v === 'string' ? v.replaceAll('_', ' ') : v === null ? 'none' : String(v);

/** Keeps the style changes that name a garment of the design, a known option and a valid value. */
export function checkStyleChanges(
  spec: PatternSpec,
  changes: PatternEditResult['style'],
  warnings: string[],
): PatternEditProposal['styleChanges'] {
  const garments = new Map(garmentsOf(spec).map((g) => [g.key, g]));
  const shape = patternStyleSchema.shape as Record<string, unknown>;
  const out: PatternEditProposal['styleChanges'] = [];
  for (const c of changes) {
    const g = garments.get(c.garment);
    if (!g) {
      warnings.push(`The AI named a garment the design does not have (${c.garment}) — ignored.`);
      continue;
    }
    if (!(c.key in shape)) {
      warnings.push(`“${c.key}” is not a style option — ignored.`);
      continue;
    }
    const parsed = patternStyleSchema.safeParse({ ...g.style, [c.key]: c.value });
    if (!parsed.success) {
      warnings.push(`“${optionWords(c.value)}” is not a possible ${c.key} — ignored.`);
      continue;
    }
    if (JSON.stringify(g.style[c.key as keyof typeof g.style]) === JSON.stringify(c.value))
      continue;
    out.push({
      garment: g.key,
      key: c.key,
      value: c.value,
      label: `${garments.size > 1 ? `${g.key}: ` : ''}${c.key.replace(/([A-Z])/g, ' $1').toLowerCase()} → ${optionWords(c.value)}`,
    });
  }
  return out;
}

/** Run the AI on the marks (the worker renders the pictures and stores the proposal). */
export async function proposePatternEdit(
  input: PatternEditInput,
  images: readonly AiImageInput[],
  deps: { provider: AiProvider },
): Promise<PatternEditProposal> {
  const prompted = !!input.prompt && !input.markups.length;
  const res = await deps.provider.generateStructured({
    task: 'pattern_edit',
    system: prompted ? PATTERN_PROMPT_SYSTEM : PATTERN_EDIT_SYSTEM,
    prompt: prompted ? patternPromptPrompt(input) : patternEditPrompt(input),
    images,
    schema: patternEditResultSchema,
    shapeHint: PATTERN_EDIT_SHAPE,
    temperature: 0.2,
  });
  return toPatternEditProposal(input.pieces, input.markups, res.data, input.prompt?.spec ?? null);
}
