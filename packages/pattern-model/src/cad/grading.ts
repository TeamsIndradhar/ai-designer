import type { PatternPiece, PatternSpec, Trim } from '@ai-designer/garment-model';

import { draftPattern } from '../blocks/draft-pattern.js';
import { specForSize } from '../blocks/sizes.js';

import { dist, dot, lerp, type Pt, sub } from './bezier.js';
import { ensurePath, flattenPath, withPath } from './path.js';

/**
 * Grading (ADR-072): a piece edited by hand follows size changes. The drafting engine knows how the
 * drafted piece changes from one size to another; that change is carried over to the edited piece
 * point by point (each point moves the way the matching point of the drafted piece moves — same
 * seam, same place along it; points inside follow their neighbours). The edits stay.
 */

type Piece = PatternPiece;

interface Drafted {
  outline: Pt[];
  edges: { name: string; from: number; to: number }[];
}

const cache = new Map<string, Map<string, Drafted>>();

/** The drafted pieces of a spec, by template (flattened outline + edges). Cached. */
export function draftedByTemplate(spec: PatternSpec): Map<string, Drafted> {
  const key = JSON.stringify(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  const draft = draftPattern(spec);
  const out = new Map<string, Drafted>();
  for (const part of draft.parts)
    for (const d of part.pieces) out.set(d.template, { outline: d.outline, edges: d.edges ?? [] });
  if (cache.size > 40) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

/** Points of an edge from `from` to `to` (wrapping). */
function edgeRun(d: Drafted, e: { from: number; to: number }): Pt[] {
  const n = d.outline.length;
  const pts: Pt[] = [d.outline[e.from]!];
  for (let i = e.from, g = 0; i !== e.to && g < n; g++) {
    i = (i + 1) % n;
    pts.push(d.outline[i]!);
  }
  return pts;
}

function along(pts: readonly Pt[], f: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  const L = total * Math.min(1, Math.max(0, f));
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1]!, pts[i]!);
    if (s + d >= L) return lerp(pts[i - 1]!, pts[i]!, d ? (L - s) / d : 0);
    s += d;
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
}

/** Nearest point of a polyline: distance and fraction of its length. */
function nearest(pts: readonly Pt[], p: Pt): { d: number; f: number } {
  let total = 0;
  const lens: number[] = [0];
  for (let i = 1; i < pts.length; i++) lens.push((total += dist(pts[i - 1]!, pts[i]!)));
  let best = { d: Infinity, s: 0 };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const ab = sub(b, a);
    const L2 = dot(ab, ab) || 1;
    const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / L2));
    const d = dist(lerp(a, b, t), p);
    if (d < best.d) best = { d, s: lens[i - 1]! + t * Math.sqrt(L2) };
  }
  return { d: best.d, f: total ? best.s / total : 0 };
}

/**
 * The displacement field from a drafted piece at one size to the same piece at another: maps any
 * point (piece coordinates) to where it goes.
 */
export function gradeField(base: Drafted, target: Drafted): (p: Pt) => Pt {
  const runs = base.edges
    .map((e) => {
      const t = target.edges.find((x) => x.name === e.name);
      return t ? { name: e.name, b: edgeRun(base, e), t: edgeRun(target, t) } : null;
    })
    .filter(
      (r): r is { name: string; b: Pt[]; t: Pt[] } => !!r && r.b.length > 1 && r.t.length > 1,
    );
  // Samples for points away from the seams.
  const samples: { p: Pt; d: Pt }[] = [];
  for (const r of runs)
    for (let k = 0; k <= 12; k++) {
      const p = along(r.b, k / 12);
      samples.push({ p, d: sub(along(r.t, k / 12), p) });
    }
  const idw = (p: Pt): Pt => {
    let wx = 0;
    let wy = 0;
    let ws = 0;
    for (const s of samples) {
      const d2 = (s.p.x - p.x) ** 2 + (s.p.y - p.y) ** 2;
      if (d2 < 1e-6) return { x: p.x + s.d.x, y: p.y + s.d.y };
      const w = 1 / (d2 * d2);
      wx += s.d.x * w;
      wy += s.d.y * w;
      ws += w;
    }
    return ws ? { x: p.x + wx / ws, y: p.y + wy / ws } : p;
  };
  return (p) => {
    let best: { d: number; f: number; r: (typeof runs)[number] } | null = null;
    for (const r of runs) {
      const n = nearest(r.b, p);
      if (!best || n.d < best.d) best = { ...n, r };
    }
    if (!best || best.d > 4) return idw(p);
    const q = along(best.r.b, best.f);
    const off = sub(p, q);
    const t = along(best.r.t, best.f);
    return { x: t.x + off.x, y: t.y + off.y };
  };
}

/** Template a piece grades with (its own, or the drafted piece it was cut from). */
const gradeTemplate = (p: Pick<Piece, 'draft' | 'partOf'>) => p.draft?.template ?? p.partOf ?? null;

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A piece moved from one spec (size, measurements) to another, keeping its hand edits. Returns
 * the piece unchanged when it has no drafted template to follow.
 */
export function gradePiece(piece: Piece, from: PatternSpec, to: PatternSpec): Piece {
  const tpl = gradeTemplate(piece);
  if (!tpl) return piece;
  const base = draftedByTemplate(from).get(tpl);
  const target = draftedByTemplate(to).get(tpl);
  if (!base || !target) return piece;
  const f = gradeField(base, target);
  const m = (p: Pt): Pt => {
    const q = f(p);
    return { x: r2(q.x), y: r2(q.y) };
  };
  const path = ensurePath(piece).map((n) => ({
    ...n,
    ...m(n),
    in: n.in ? m(n.in) : null,
    out: n.out ? m(n.out) : null,
  }));
  const next = withPath(piece, path, { edited: false });
  return {
    ...next,
    notches: piece.notches.map(m),
    grainline: piece.grainline
      ? { from: m(piece.grainline.from), to: m(piece.grainline.to) }
      : null,
    foldLine: piece.foldLine ? { from: m(piece.foldLine.from), to: m(piece.foldLine.to) } : null,
    ...(piece.markings
      ? { markings: piece.markings.map((mk) => ({ ...mk, points: mk.points.map(m) })) }
      : {}),
  };
}

/**
 * A whole design moved to another size (ADR-085, per-size bill of materials): every piece graded
 * (hand edits kept) and the trims with them — seam trims follow their seam by themselves, drawn
 * trims move the way their piece does.
 */
export function gradeDesign(
  pieces: readonly Piece[],
  trims: readonly Trim[] | undefined,
  from: PatternSpec,
  to: PatternSpec,
): { pieces: Piece[]; trims: Trim[] } {
  const graded = pieces.map((p) => gradePiece(p, from, to));
  const out: Trim[] = [];
  for (const t of trims ?? []) {
    const piece = pieces.find((p) => p.pieceId === t.pieceId);
    const tpl = piece ? gradeTemplate(piece) : null;
    const base = tpl ? draftedByTemplate(from).get(tpl) : undefined;
    const target = tpl ? draftedByTemplate(to).get(tpl) : undefined;
    if (t.edge || !base || !target) {
      out.push(t);
      continue;
    }
    const f = gradeField(base, target);
    out.push({
      ...t,
      points: t.points.map((q) => {
        const r = f(q);
        return { x: r2(r.x), y: r2(r.y) };
      }),
    });
  }
  return { pieces: graded, trims: out };
}

/** Only measurements changed (size, body, ease, allowances) — not the garment or its style. */
export function onlyFitChanged(a: PatternSpec, b: PatternSpec): boolean {
  const shape = (s: PatternSpec) =>
    JSON.stringify({
      family: s.family,
      audience: s.audience,
      style: s.style,
      garments: (s.garments ?? []).map((g) => ({ key: g.key, family: g.family, style: g.style })),
    });
  return shape(a) === shape(b);
}

/**
 * Every piece's outline in each size (for the all-sizes view and nested exports): drafted pieces
 * from the drafting engine, hand-edited and cut pieces graded. Pieces without a template are
 * left out.
 */
export function nestedOutlines(
  pieces: readonly Piece[],
  spec: PatternSpec,
  sizes: readonly string[],
): { size: string; outlines: Map<string, Pt[]> }[] {
  return sizes.map((size) => {
    const to = specForSize(spec, size);
    const outlines = new Map<string, Pt[]>();
    for (const p of pieces) {
      if (!gradeTemplate(p)) continue;
      const g = gradePiece(p, spec, to);
      outlines.set(p.pieceId, flattenPath(ensurePath(g)).outline);
    }
    return { size, outlines };
  });
}
