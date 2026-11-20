import type { Markup, PathNode, PatternPiece } from '@ai-designer/garment-model';

import { pointInPolygon, polygonArea, reshapePiece } from './ops.js';
import { ensurePath, flattenPath, withPath } from './path.js';

/**
 * Sketch markups on pieces (ADR-082), the geometric side: what a drawn area or line does to a
 * piece when it is applied without AI — remove or add an area, redraw the outline along a drawn
 * line. The AI path ("Apply changes") gets the same marks with the designer's words and may do
 * more; this is also the fake AI and the fallback when no model is configured. Pure.
 */

type Pt = { x: number; y: number };
type Node = PathNode;

const node = (p: Pt): Node => ({ x: p.x, y: p.y, in: null, out: null, seg: '', smooth: false });

/** The piece outline as a flat polygon (piece mm). */
export function pieceOutline(piece: Pick<PatternPiece, 'outline' | 'edges' | 'path'>): Pt[] {
  return flattenPath(ensurePath(piece)).outline;
}

interface Crossing {
  /** Position along the area boundary: segment index + t. */
  s: number;
  p: Pt;
}

function segCross(a: Pt, b: Pt, c: Pt, d: Pt): { t: number; u: number } | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const q = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * q.y - r.y * q.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? { t, u } : null;
}

/** Where a closed area's boundary crosses the piece outline, in order along the area. */
export function areaCrossings(area: readonly Pt[], outline: readonly Pt[]): Crossing[] {
  const out: Crossing[] = [];
  for (let i = 0; i < area.length; i++) {
    const a = area[i]!;
    const b = area[(i + 1) % area.length]!;
    for (let j = 0; j < outline.length; j++) {
      const c = outline[j]!;
      const d = outline[(j + 1) % outline.length]!;
      const x = segCross(a, b, c, d);
      if (x)
        out.push({ s: i + x.t, p: { x: a.x + (b.x - a.x) * x.t, y: a.y + (b.y - a.y) * x.t } });
    }
  }
  return out.sort((x, y) => x.s - y.s);
}

/** Points of the area boundary from one crossing to the next (wrapping), ends included. */
function arc(area: readonly Pt[], from: Crossing, to: Crossing): Pt[] {
  const n = area.length;
  const i0 = Math.floor(from.s);
  const i1 = Math.floor(to.s) + (to.s <= from.s ? n : 0);
  const pts: Pt[] = [from.p];
  for (let k = i0 + 1; k <= i1; k++) pts.push(area[k % n]!);
  pts.push(to.p);
  return pts.filter(
    (p, k) => k === 0 || Math.hypot(p.x - pts[k - 1]!.x, p.y - pts[k - 1]!.y) > 0.05,
  );
}

export type AreaEditResult =
  | { ok: true; piece: PatternPiece; areaChangeMm2: number }
  | { ok: false; reason: 'inside' | 'outside' | 'complex' | 'failed' };

/**
 * Removes the part of a piece inside a drawn area, or adds the part of the area outside it. The
 * area has to cross the outline once in and once out (a bite out of the collar point, a flare
 * added to the hem); an area wholly inside or outside, or crossing several times, is refused
 * with the reason (the AI path can still handle it).
 */
export function areaEdit(
  piece: PatternPiece,
  area: readonly Pt[],
  mode: 'remove' | 'add',
): AreaEditResult {
  if (area.length < 3) return { ok: false, reason: 'failed' };
  const outline = pieceOutline(piece);
  const xs = areaCrossings(area, outline);
  if (xs.length === 0)
    return { ok: false, reason: pointInPolygon(area[0]!, outline) ? 'inside' : 'outside' };
  if (xs.length !== 2) return { ok: false, reason: 'complex' };
  const [a, b] = xs as [Crossing, Crossing];
  const one = arc(area, a, b);
  const two = arc(area, b, a);
  const mid = (pts: Pt[]) => pts[Math.floor(pts.length / 2)]!;
  const inside = (pts: Pt[]) => pointInPolygon(mid(pts), outline);
  const wanted = mode === 'remove' ? (inside(one) ? one : two) : inside(one) ? two : one;
  if (wanted.length < 2) return { ok: false, reason: 'failed' };
  const res = reshapePiece(piece, wanted.map(node));
  if (!res) return { ok: false, reason: 'failed' };
  const before = Math.abs(polygonArea(outline));
  const after = Math.abs(polygonArea(res.piece.outline));
  // reshapePiece keeps the bigger outline: a removal must shrink, an addition must grow.
  if (mode === 'remove' ? after >= before - 1 : after <= before + 1)
    return { ok: false, reason: 'failed' };
  return { ok: true, piece: res.piece, areaChangeMm2: Math.round(after - before) };
}

/**
 * The pieces as the marks draw them, without AI: a line drawn across or along an outline redraws
 * the outline between its ends; an area marked "remove" / "add" cuts away / adds. Fill, notes and
 * marks off the pieces change nothing. Returns only the pieces that changed.
 */
export function followMarks(
  pieces: readonly PatternPiece[],
  markups: readonly Markup[],
): { pieces: PatternPiece[]; used: string[]; skipped: { id: string; reason: string }[] } {
  const byId = new Map(pieces.map((p) => [p.pieceId, p]));
  const changed = new Map<string, PatternPiece>();
  const used: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const m of markups) {
    const base = m.pieceId ? (changed.get(m.pieceId) ?? byId.get(m.pieceId)) : null;
    if (!base) {
      skipped.push({ id: m.id, reason: 'not on a piece' });
      continue;
    }
    if (m.kind === 'text' || m.intent === 'note' || m.intent === 'fill') {
      skipped.push({ id: m.id, reason: 'a note or colour, no shape change' });
      continue;
    }
    if (m.closed && m.points.length >= 3) {
      const r = areaEdit(base, m.points, m.intent === 'add' ? 'add' : 'remove');
      if (r.ok) {
        changed.set(base.pieceId, r.piece);
        used.push(m.id);
      } else skipped.push({ id: m.id, reason: r.reason });
      continue;
    }
    if (m.points.length >= 2) {
      const r = reshapePiece(base, m.points.map(node));
      if (r) {
        changed.set(base.pieceId, r.piece);
        used.push(m.id);
      } else skipped.push({ id: m.id, reason: 'the line does not meet the outline' });
    }
  }
  return { pieces: [...changed.values()], used, skipped };
}

/**
 * A piece with a new outline (from the AI or a mark): seam names come with the nodes; notches that
 * are no longer on the outline and markings that fell outside are dropped. Marked edited by hand.
 */
export function withEditedOutline(piece: PatternPiece, nodes: readonly Node[]): PatternPiece {
  const next = withPath(
    piece,
    nodes.map((n) => ({ ...n })),
  );
  const flat = next.outline;
  const near = (p: Pt, tol: number) => {
    for (let i = 0; i < flat.length; i++) {
      const a = flat[i]!;
      const b = flat[(i + 1) % flat.length]!;
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.min(
        1,
        Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2),
      );
      if (Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y) <= tol) return true;
    }
    return false;
  };
  const inside = (p: Pt) => pointInPolygon(p, flat) || near(p, 1);
  return {
    ...next,
    notches: piece.notches.filter((p) => near(p, 2)),
    ...(piece.markings ? { markings: piece.markings.filter((m) => m.points.every(inside)) } : {}),
  };
}
