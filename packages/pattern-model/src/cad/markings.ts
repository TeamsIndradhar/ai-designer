import type { PatternMarking, PatternPiece } from '@ai-designer/garment-model';

import { add, dist, dot, lerp, mul, norm, type Pt, sub } from './bezier.js';
import { dartsOf } from './construct.js';
import { fitToOutline, pointInPolygon } from './ops.js';
import { edgeSegments, ensurePath, pieceBounds, segCubic, segPoint } from './path.js';

/**
 * Markings (ADR-071): buttons and buttonholes spaced along the centre front, drill holes, pocket
 * and label placement, text notes, topstitching and gathers. Pure functions; piece coordinates in
 * mm. Each helper returns a new piece with `markings` updated (and the piece marked as edited).
 */

type Piece = PatternPiece;

const r1 = (v: number) => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => ({ x: r1(p.x), y: r1(p.y) });

const withMarks = (piece: Piece, markings: PatternMarking[]): Piece => ({
  ...piece,
  markings: markings.slice(0, 80),
  source: 'user',
  status: 'needs_review',
});

/** Removes one marking. */
export function removeMarking(piece: Piece, index: number): Piece {
  return withMarks(
    piece,
    (piece.markings ?? []).filter((_, i) => i !== index),
  );
}

/** The marking nearest a point (piece coordinates), within `tolMm`. */
export function markingAt(
  piece: Piece,
  p: Pt,
  tolMm: number,
  kinds?: readonly string[],
): number | null {
  let best: { i: number; d: number } | null = null;
  (piece.markings ?? []).forEach((m, i) => {
    if (kinds && !kinds.includes(m.kind)) return;
    let d = Infinity;
    if (m.points.length === 1) d = dist(m.points[0]!, p);
    for (let k = 1; k < m.points.length; k++) {
      const a = m.points[k - 1]!;
      const b = m.points[k]!;
      const ab = sub(b, a);
      const L2 = dot(ab, ab) || 1;
      const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / L2));
      d = Math.min(d, dist(lerp(a, b, t), p));
    }
    if (d <= tolMm && (!best || d < best.d)) best = { i, d };
  });
  return (best as { i: number } | null)?.i ?? null;
}

// ── buttons ─────────────────────────────────────────────────────────────────

/**
 * The centre line buttons sit on: a marked "centre front/back" line (left by a button stand), else
 * the centre-front edge itself (then there is no overlap yet: `needsStand`).
 */
export function centreLine(piece: Piece): { from: Pt; to: Pt; needsStand: boolean } | null {
  const marked = (piece.markings ?? []).find(
    (m) => m.kind === 'line' && /centre (front|back)/.test(m.label ?? '') && m.points.length >= 2,
  );
  const order = (a: Pt, b: Pt) => (a.y <= b.y ? { from: a, to: b } : { from: b, to: a });
  if (marked)
    return {
      ...order(marked.points[0]!, marked.points[marked.points.length - 1]!),
      needsStand: false,
    };
  const path = ensurePath(piece);
  for (const name of ['front_edge', 'cf', 'centre_front', 'center_front']) {
    const segs = edgeSegments(path, name);
    if (!segs.length) continue;
    const a = path[segs[0]!]!;
    const b = path[(segs[segs.length - 1]! + 1) % path.length]!;
    // Without a marked centre line there is no overlap yet (a front edge is where a placket is sewn).
    return { ...order({ x: a.x, y: a.y }, { x: b.x, y: b.y }), needsStand: true };
  }
  return null;
}

export interface ButtonLayout {
  /** Button centres, top to bottom. */
  points: Pt[];
  count: number;
  spacingMm: number;
  sizeMm: number;
  /** Direction from the centre line towards the opening edge (where buttonholes start). */
  toEdge: Pt;
}

/** Usual button size and spacing by garment (mm). */
export const BUTTON_DEFAULTS: Record<string, { size: number; spacing: number }> = {
  top: { size: 11, spacing: 90 },
  dress: { size: 12, spacing: 70 },
  jacket: { size: 20, spacing: 110 },
  jumpsuit: { size: 12, spacing: 80 },
  other: { size: 12, spacing: 80 },
};

/**
 * Evenly spaced buttons along the centre line: the first just below the neckline, the last well
 * above the hem; `count` and `sizeMm` override the suggestion.
 */
export function buttonLayout(
  piece: Piece,
  opts: { family?: string; count?: number; sizeMm?: number } = {},
): ButtonLayout | null {
  const cl = centreLine(piece);
  if (!cl) return null;
  const def = BUTTON_DEFAULTS[opts.family ?? 'other'] ?? BUTTON_DEFAULTS.other!;
  const size = opts.sizeMm ?? def.size;
  const L = dist(cl.from, cl.to);
  const d = norm(sub(cl.to, cl.from));
  const first = Math.max(15, size * 1.5);
  const last = L - Math.min(200, Math.max(60, L * 0.15));
  if (last <= first) return null;
  const count = Math.max(
    2,
    Math.min(14, opts.count ?? Math.round((last - first) / def.spacing) + 1),
  );
  const spacing = count > 1 ? (last - first) / (count - 1) : 0;
  const points = Array.from({ length: count }, (_, i) =>
    rp(add(cl.from, mul(d, first + spacing * i))),
  );
  // Which side is the opening edge: the nearer outline across the centre line.
  const nrm = { x: -d.y, y: d.x };
  const mid = lerp(cl.from, cl.to, 0.5);
  const reach = (s: number) => {
    const probe = add(mid, mul(nrm, s * 1));
    if (!pointInPolygon(probe, piece.outline)) return 0;
    const hit = fitToOutline([probe, add(probe, mul(nrm, s))], piece.outline, 5000);
    return hit ? dist(mid, hit[hit.length - 1]!) : Infinity;
  };
  const r1_ = reach(1);
  const r2_ = reach(-1);
  const toEdge = r1_ <= r2_ ? nrm : mul(nrm, -1);
  return { points, count, spacingMm: r1(spacing), sizeMm: size, toEdge };
}

/** Puts buttons (on the centre line) and buttonholes (3 mm past it, towards the edge) on a piece. */
export function addButtons(piece: Piece, layout: ButtonLayout, holes = true): Piece {
  const keep = (piece.markings ?? []).filter((m) => m.kind !== 'button' && m.kind !== 'buttonhole');
  const label = `button Ø ${r1(layout.sizeMm / 10)} cm`;
  const marks: PatternMarking[] = [];
  for (const p of layout.points) {
    marks.push({ kind: 'button', points: [p], label });
    if (holes)
      marks.push({
        kind: 'buttonhole',
        points: [
          rp(add(p, mul(layout.toEdge, 3))),
          rp(add(p, mul(layout.toEdge, -(layout.sizeMm + 3)))),
        ],
        label: `buttonhole ${r1((layout.sizeMm + 6) / 10)} cm`,
      });
  }
  return withMarks(piece, [...keep, ...marks]);
}

// ── drill holes, placement, notes ───────────────────────────────────────────

/** Where drill holes usually go and are missing: 1 cm inside each dart point. */
export function drillSuggestions(piece: Piece): Pt[] {
  const drills = (piece.markings ?? []).filter((m) => m.kind === 'drill').map((m) => m.points[0]!);
  return dartsOf(piece)
    .map((d) => {
      const mouth = lerp(d.legA, d.legB, 0.5);
      return rp(add(d.apex, mul(norm(sub(mouth, d.apex)), 10)));
    })
    .filter((p) => !drills.some((q) => dist(p, q) < 4));
}

export function addDrills(
  piece: Piece,
  points: readonly Pt[],
  label: string | null = 'drill hole',
): Piece {
  return withMarks(piece, [
    ...(piece.markings ?? []),
    ...points.map((p) => ({ kind: 'drill' as const, points: [rp(p)], label })),
  ]);
}

/** A placement box (pocket, label, appliqué) centred on a point; drill holes at its top corners for pockets. */
export function addPlacement(
  piece: Piece,
  centre: Pt,
  widthMm: number,
  heightMm: number,
  label: string,
  drills = false,
): Piece {
  const x0 = centre.x - widthMm / 2;
  const y0 = centre.y - heightMm / 2;
  const box = [
    { x: x0, y: y0 },
    { x: x0 + widthMm, y: y0 },
    { x: x0 + widthMm, y: y0 + heightMm },
    { x: x0, y: y0 + heightMm },
    { x: x0, y: y0 },
  ].map(rp);
  const marks: PatternMarking[] = [{ kind: 'placement', points: box, label }];
  if (drills)
    marks.push(
      { kind: 'drill', points: [rp({ x: x0 + 3, y: y0 + 3 })], label: 'drill hole' },
      { kind: 'drill', points: [rp({ x: x0 + widthMm - 3, y: y0 + 3 })], label: 'drill hole' },
    );
  return withMarks(piece, [...(piece.markings ?? []), ...marks]);
}

/** A straight placement line (welt pocket, zip, trim) of a length, level, centred on a point. */
export function addPlacementLine(piece: Piece, centre: Pt, lengthMm: number, label: string): Piece {
  return withMarks(piece, [
    ...(piece.markings ?? []),
    {
      kind: 'placement',
      points: [
        rp({ x: centre.x - lengthMm / 2, y: centre.y }),
        rp({ x: centre.x + lengthMm / 2, y: centre.y }),
      ],
      label,
    },
  ]);
}

/** Where a label usually goes: centre back, 2 cm below the neckline (or the waist for bottoms). */
export function labelSpot(piece: Piece): Pt | null {
  const path = ensurePath(piece);
  for (const top of ['neck', 'waist']) {
    const segs = edgeSegments(path, top);
    if (!segs.length) continue;
    // The neckline point on the centre line: the end of the seam nearest the fold / centre back.
    const a = path[segs[0]!]!;
    const b = path[(segs[segs.length - 1]! + 1) % path.length]!;
    const fold = piece.foldLine;
    const cbX = fold ? (fold.from.x + fold.to.x) / 2 : pieceBounds(piece).x;
    const pt = Math.abs(a.x - cbX) < Math.abs(b.x - cbX) ? a : b;
    return rp({ x: pt.x, y: pt.y + 20 });
  }
  return null;
}

export function addNote(piece: Piece, at: Pt, text: string): Piece {
  const t = text.trim().slice(0, 80);
  if (!t) return piece;
  return withMarks(piece, [
    ...(piece.markings ?? []),
    { kind: 'text', points: [rp(at)], label: t },
  ]);
}

// ── stitching along a seam ──────────────────────────────────────────────────

/** Points along a seam moved `distanceMm` into the piece (topstitching, gathering rows). */
export function seamOffset(piece: Piece, edge: string, distanceMm: number): Pt[] | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length) return null;
  const pts: Pt[] = [];
  for (const i of segs) {
    const n = segCubic(path, i) ? 16 : 2;
    for (let k = pts.length ? 1 : 0; k <= n; k++) pts.push(segPoint(path, i, k / n));
  }
  const flat = piece.outline;
  const shifted = (s: number) =>
    pts.map((p, k) => {
      const a = pts[Math.max(0, k - 1)]!;
      const b = pts[Math.min(pts.length - 1, k + 1)]!;
      const t = norm(sub(b, a));
      return rp(add(p, mul({ x: -t.y, y: t.x }, s * distanceMm)));
    });
  const one = shifted(1);
  const mid = one[Math.floor(one.length / 2)]!;
  const line = pointInPolygon(mid, flat) ? one : shifted(-1);
  // Keep inside the piece: stop short of the neighbouring seams by the same distance.
  const inside = line.filter((p) => pointInPolygon(p, flat));
  return inside.length >= 2 ? inside : null;
}

export function addTopstitch(piece: Piece, edge: string, distanceMm: number): Piece | null {
  const pts = seamOffset(piece, edge, distanceMm);
  if (!pts) return null;
  return withMarks(piece, [
    ...(piece.markings ?? []),
    {
      kind: 'stitch',
      points: thin(pts),
      label: `topstitch ${r1(distanceMm)} mm from the ${edge.replaceAll('_', ' ')}`,
    },
  ]);
}

export function addGather(piece: Piece, edge: string): Piece | null {
  const pts = seamOffset(piece, edge, 4);
  if (!pts) return null;
  return withMarks(piece, [
    ...(piece.markings ?? []),
    { kind: 'gather', points: thin(pts), label: `gather the ${edge.replaceAll('_', ' ')}` },
  ]);
}

const thin = (pts: Pt[]): Pt[] => {
  if (pts.length <= 80) return pts;
  const step = (pts.length - 1) / 79;
  return Array.from({ length: 80 }, (_, i) => pts[Math.round(i * step)]!);
};
