import {
  garmentSpec,
  type PatternPiece,
  type PatternSpec,
  type RecipeAnchor,
  RecipeLandmarks,
  type RecipeStep,
  recipeStepSchema,
} from '@ai-designer/garment-model';

import { draftPattern } from './draft-pattern.js';
import type { DraftPiece, P } from './geom.js';
import { oriented, resolveAnchor, seamRun } from './recipe.js';
import { type Ctx, resolve } from './resolve.js';

/**
 * Recording a hand edit as a recipe step (G5 part 3, ADR-111): the editor's construction tools
 * describe what they did (`RecordableEdit`, piece coordinates); `recordStep` turns it into a recipe
 * step whose points are anchors on the piece as drafted — the nearest seam and how far along it, or
 * else the nearest landmark and an offset — adds it to the garment's recipe and checks that it
 * replays. Only a piece that was drafted and not yet edited by hand can be recorded (its points are
 * then the drafted piece's points).
 */

type Pt = P;

export type RecordableEdit =
  | { op: 'style_line'; pieceId: string; stroke: Pt[]; name?: string }
  | { op: 'move_dart'; pieceId: string; dart: number; to: Pt; fraction: number }
  | { op: 'add_fullness'; pieceId: string; seam: string; amountMm: number; slashes: number }
  | { op: 'unfold'; pieceId: string }
  | { op: 'reshape'; pieceId: string; stroke: Pt[] }
  | {
      op: 'extension';
      pieceId: string;
      seam: string;
      kind: 'button_stand' | 'grown_on_placket' | 'wrap';
      widthMm: number;
    }
  | { op: 'join'; pieceId: string; withPieceId: string; seam: string; withSeam: string };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Nearest point of a polyline and its fraction along it (by length). */
function project(run: readonly Pt[], p: Pt): { d: number; f: number } {
  let total = 0;
  for (let i = 1; i < run.length; i++) total += dist(run[i - 1]!, run[i]!);
  let best = { d: Infinity, f: 0 };
  let acc = 0;
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]!;
    const b = run[i]!;
    const L = dist(a, b);
    const t = L
      ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L)))
      : 0;
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const d = dist(p, q);
    if (d < best.d) best = { d, f: total ? (acc + L * t) / total : 0 };
    acc += L;
  }
  return best;
}

/** The anchor for a point of a drafted piece: on a seam (within 3 mm), else a landmark + offset. */
export function anchorFor(ctx: Ctx, d: DraftPiece, p: Pt): RecipeAnchor | null {
  const names = [...new Set(d.edges.map((e) => e.name.replace(/_mirror$/, '')))];
  let best: { d: number; a: RecipeAnchor } | null = null;
  for (const name of names) {
    const run = seamRun(d, name);
    if (!run || run.length < 2) continue;
    const pr = project(oriented(run), p);
    if (!best || pr.d < best.d) best = { d: pr.d, a: { seam: name, at: r4(pr.f) } };
  }
  if (best && best.d < 3) return best.a;
  let lm: { d: number; a: RecipeAnchor } | null = null;
  for (const landmark of RecipeLandmarks) {
    const q = resolveAnchor(ctx, d, { landmark });
    if (typeof q === 'string') continue;
    const off = { x: r1(p.x - q.x), y: r1(p.y - q.y) };
    if (Math.abs(off.x) > 600 || Math.abs(off.y) > 600) continue;
    const dd = dist(p, q);
    if (!lm || dd < lm.d) lm = { d: dd, a: { landmark, offset: off } };
  }
  return lm?.a ?? null;
}

/** Point of a polyline at a fraction of its length. */
function along(pts: readonly Pt[], f: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  let left = total * f;
  for (let i = 1; i < pts.length; i++) {
    const L = dist(pts[i - 1]!, pts[i]!);
    if (left <= L) {
      const t = L ? left / L : 0;
      return {
        x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
        y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
      };
    }
    left -= L;
  }
  return pts[pts.length - 1]!;
}

/** Why an edit of this piece cannot be kept as a recipe step (null = it can). */
export function cannotRecord(pieces: readonly PatternPiece[], edit: RecordableEdit): string | null {
  const piece = pieces.find((p) => p.pieceId === edit.pieceId);
  if (!piece) return 'the piece is gone';
  if (!piece.draft?.template) return 'the piece was not drafted by the engine';
  if (piece.source === 'user') return 'the piece had been edited by hand before';
  if (edit.op === 'join') {
    const other = pieces.find((p) => p.pieceId === edit.withPieceId);
    if (!other?.draft?.template || other.source === 'user')
      return 'the other piece was not drafted by the engine';
  }
  return null;
}

export type RecordResult =
  | { ok: true; spec: PatternSpec; step: RecipeStep; garment: string }
  | { ok: false; reason: string };

/** Adds the edit to its garment's recipe as a step (checked to replay); see the file comment. */
export function recordStep(
  spec: PatternSpec,
  pieces: readonly PatternPiece[],
  edit: RecordableEdit,
  note?: string,
): RecordResult {
  const why = cannotRecord(pieces, edit);
  if (why) return { ok: false, reason: why };
  const piece = pieces.find((p) => p.pieceId === edit.pieceId)!;
  const full = piece.draft!.template;
  const dot = full.indexOf('.');
  const garment =
    dot > 0 && spec.garments.some((g) => g.key === full.slice(0, dot))
      ? full.slice(0, dot)
      : 'main';
  const local = garment === 'main' ? full : full.slice(dot + 1);
  const gs = garmentSpec(spec, garment);
  const ctx = resolve(gs);
  const d = draftPattern(gs)
    .parts.flatMap((p) => p.pieces)
    .find((p) => p.template === local);
  if (!d) return { ok: false, reason: 'the drafted piece was not found' };
  const at = (p: Pt) => anchorFor(ctx, d, p);
  const used = new Set((gs.style.recipe ?? []).map((s) => s.id));
  let n = used.size + 1;
  while (used.has(`e${n}`)) n++;
  const base = {
    id: `e${n}`,
    piece: local,
    source: 'user',
    status: 'accepted',
    ...(note ? { note } : {}),
  };
  let raw: Record<string, unknown>;
  switch (edit.op) {
    case 'style_line': {
      const s = edit.stroke;
      if (s.length < 2) return { ok: false, reason: 'the line is too short' };
      const a = s[0]!;
      const b = s[s.length - 1]!;
      // A curved line: through its point furthest from the straight line.
      let far = { d: 0, p: a };
      for (const q of s) {
        const L = dist(a, b) || 1;
        const dd = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / L;
        if (dd > far.d) far = { d: dd, p: q };
      }
      raw = {
        ...base,
        op: 'style_line',
        from: at(a),
        to: at(b),
        ...(far.d > 5 ? { via: at(far.p) } : {}),
        ...(edit.name ? { name: edit.name } : {}),
      };
      break;
    }
    case 'move_dart':
      raw = { ...base, op: 'move_dart', dart: edit.dart, to: at(edit.to), fraction: edit.fraction };
      break;
    case 'add_fullness':
      raw = {
        ...base,
        op: 'add_fullness',
        seam: edit.seam,
        amountMm: Math.round(edit.amountMm),
        slashes: edit.slashes,
      };
      break;
    case 'unfold':
      raw = { ...base, op: 'unfold' };
      break;
    case 'reshape': {
      const s = edit.stroke;
      if (s.length < 2) return { ok: false, reason: 'the line is too short' };
      const start = at(s[0]!);
      if (!start || !('seam' in start))
        return { ok: false, reason: 'the new line does not start on a seam' };
      raw = {
        ...base,
        op: 'reshape',
        seam: start.seam,
        through: [0.25, 0.5, 0.75].map((f) => at(along(s, f))),
      };
      break;
    }
    case 'extension':
      raw = {
        ...base,
        op: 'extension',
        seam: edit.seam,
        kind: edit.kind,
        widthMm: Math.round(edit.widthMm),
      };
      break;
    case 'join': {
      const other = pieces.find((p) => p.pieceId === edit.withPieceId)!;
      const t = other.draft!.template;
      raw = {
        ...base,
        op: 'join',
        with: garment === 'main' ? t : t.slice(t.indexOf('.') + 1),
        seam: edit.seam,
        withSeam: edit.withSeam,
      };
      break;
    }
  }
  const parsed = recipeStepSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, reason: 'a point could not be tied to a seam or a landmark' };
  const step = parsed.data;
  const recipe = [...(gs.style.recipe ?? []), step];
  const next: PatternSpec =
    garment === 'main'
      ? { ...spec, style: { ...spec.style, recipe } }
      : {
          ...spec,
          garments: spec.garments.map((g) =>
            g.key === garment ? { ...g, style: { ...g.style, recipe } } : g,
          ),
        };
  // It must replay: the drafting engine applies it without a "not applied" note.
  const k = recipe.length;
  const notes = draftPattern(garmentSpec(next, garment)).notes;
  const failed = notes.find((x) => x.startsWith(`Recipe step ${k} `));
  if (failed) return { ok: false, reason: failed.replace(/^Recipe step \d+ /, 'the step ') };
  return { ok: true, spec: next, step, garment };
}
