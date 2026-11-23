import type { PatternPiece } from '@ai-designer/garment-model';

import { bezD, dist, norm, type Pt, sub } from './bezier.js';
import { dartsOf } from './construct.js';
import {
  edgeSegments,
  ensurePath,
  pathEdgeLength,
  pieceBounds,
  scalePieceFrom,
  segCubic,
  withPath,
} from './path.js';
import { freeEnd, matchSeamLength, seamPairs, seamPoints } from './seams.js';

/**
 * Every measurement of a pattern piece in one place (owner request R4, ADR-096), and the edits
 * that set one of them while changing the piece the least: an edge length moves the edge's free
 * end along it, a curve depth scales the curve away from its chord, a corner angle turns the next
 * edge about the corner, width / length scale the piece. Pure.
 */

type Piece = PatternPiece;

export interface EdgeMeasure {
  edge: string;
  /** Seam length (mm, without dart intake). */
  lengthMm: number;
  /** Straight distance end to end (the slant). */
  chordMm: number;
  /** Furthest distance of the edge from its chord; 0 for a straight edge. */
  depthMm: number;
  straight: boolean;
  /** Straight edges: angle to the grainline (0–90°). */
  grainAngleDeg: number | null;
  from: Pt;
  to: Pt;
}

export interface CornerMeasure {
  /** Path node index of the corner. */
  node: number;
  /** "neck / shoulder" — the edges meeting there. */
  label: string;
  /** Inside angle (degrees). */
  angleDeg: number;
  at: Pt;
}

export interface PieceMeasurements {
  widthMm: number;
  /** Along the grainline (the bounding height when there is none). */
  lengthMm: number;
  areaCm2: number;
  edges: EdgeMeasure[];
  corners: CornerMeasure[];
  darts: { label: string; edge: string; widthMm: number; lengthMm: number }[];
  /** Notches by seam, measured from the seam's start along it. */
  notches: { edge: string; fromStartMm: number; at: Pt }[];
  /** Spacing between the buttons of each button line. */
  buttons: { count: number; spacingMm: number | null }[];
  pleats: { label: string; depthMm: number }[];
  matching: {
    edge: string;
    partner: string;
    label: string;
    differenceMm: number;
    status: string;
  }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const deg = (r: number) => (r * 180) / Math.PI;

function signedArea(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function edgeNames(piece: Piece): string[] {
  const path = ensurePath(piece);
  const out: string[] = [];
  for (const n of path) if (n.seg && !out.includes(n.seg)) out.push(n.seg);
  return out;
}

/** Signed distance of p from the line a → b (positive to the left). */
const side = (a: Pt, b: Pt, p: Pt) => {
  const L = dist(a, b) || 1;
  return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / L;
};

function grainDir(piece: Piece): Pt {
  const g = piece.grainline;
  if (g && dist(g.from, g.to) > 1) return norm(sub(g.to, g.from));
  return { x: 0, y: 1 };
}

/** Corners: nodes where one edge ends and the next begins. */
function cornerNodes(piece: Piece): number[] {
  const path = ensurePath(piece);
  const n = path.length;
  return path
    .map((nd, i) => (nd.seg !== path[(i - 1 + n) % n]!.seg ? i : -1))
    .filter((i) => i >= 0);
}

function cornerAngle(piece: Piece, i: number, orient: number): number {
  const path = ensurePath(piece);
  const n = path.length;
  const prev = (i - 1 + n) % n;
  const cin = segCubic(path, prev);
  const cout = segCubic(path, i);
  const tin = norm(cin ? bezD(cin, 1) : sub(path[i]!, path[prev]!));
  const tout = norm(cout ? bezD(cout, 0) : sub(path[(i + 1) % n]!, path[i]!));
  const turn = deg(Math.atan2(tin.x * tout.y - tin.y * tout.x, tin.x * tout.x + tin.y * tout.y));
  return 180 - turn * orient;
}

export function measurePiece(piece: Piece, pieces: readonly Piece[] = [piece]): PieceMeasurements {
  const path = ensurePath(piece);
  const b = pieceBounds(piece);
  const g = grainDir(piece);
  // Extent along and across the grainline.
  const along = piece.outline.map((p) => p.x * g.x + p.y * g.y);
  const across = piece.outline.map((p) => -p.x * g.y + p.y * g.x);
  const vertical = Math.abs(g.y) > 0.99;
  const area = Math.abs(signedArea(piece.outline));
  const orient = signedArea(piece.outline) >= 0 ? 1 : -1;

  const edges: EdgeMeasure[] = edgeNames(piece).flatMap((edge) => {
    const sp = seamPoints(piece, edge);
    if (!sp || sp.points.length < 2) return [];
    const pts = sp.points;
    const a = pts[0]!;
    const z = pts[pts.length - 1]!;
    const depth = Math.max(...pts.map((p) => Math.abs(side(a, z, p))));
    const straight = depth < 0.5;
    const intake = piece.edges?.find((e) => e.name === edge)?.intakeMm ?? 0;
    let grain: number | null = null;
    if (straight && dist(a, z) > 1) {
      const d = norm(sub(z, a));
      const c = Math.abs(d.x * g.x + d.y * g.y);
      grain = r1(deg(Math.acos(Math.min(1, c))));
    }
    return [
      {
        edge,
        lengthMm: r1(pathEdgeLength(path, edge) - intake),
        chordMm: r1(dist(a, z)),
        depthMm: straight ? 0 : r1(depth),
        straight,
        grainAngleDeg: grain,
        from: a,
        to: z,
      },
    ];
  });

  const corners: CornerMeasure[] = cornerNodes(piece).map((i) => {
    const n = path.length;
    const before = path[(i - 1 + n) % n]!.seg;
    return {
      node: i,
      label: `${before.replace(/_/g, ' ')} / ${path[i]!.seg.replace(/_/g, ' ')}`,
      angleDeg: r1(cornerAngle(piece, i, orient)),
      at: { x: path[i]!.x, y: path[i]!.y },
    };
  });

  const darts = dartsOf(piece).map((d) => ({
    label: d.label ?? `Dart on the ${d.edge.replace(/_/g, ' ')}`,
    edge: d.edge,
    widthMm: r1(d.widthMm),
    lengthMm: r1(d.lengthMm),
  }));

  const notches = piece.notches.flatMap((at) => {
    let best: { edge: string; fromStartMm: number; d: number } | null = null;
    for (const e of edges) {
      const sp = seamPoints(piece, e.edge);
      if (!sp) continue;
      let run = 0;
      for (let k = 1; k < sp.points.length; k++) {
        const p = sp.points[k - 1]!;
        const q = sp.points[k]!;
        const L = dist(p, q) || 1e-9;
        const t = Math.max(
          0,
          Math.min(1, ((at.x - p.x) * (q.x - p.x) + (at.y - p.y) * (q.y - p.y)) / (L * L)),
        );
        const d = dist(at, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        if (!best || d < best.d) best = { edge: e.edge, fromStartMm: run + L * t, d };
        run += L;
      }
    }
    return best && best.d < 3 ? [{ edge: best.edge, fromStartMm: r1(best.fromStartMm), at }] : [];
  });

  const buttonPts = (piece.markings ?? []).filter((m) => m.kind === 'button');
  const buttons = buttonPts.length
    ? (() => {
        const pts = buttonPts.flatMap((m) => m.points).sort((p, q) => p.y - q.y || p.x - q.x);
        const gaps = pts.slice(1).map((p, k) => dist(p, pts[k]!));
        return [
          {
            count: pts.length,
            spacingMm: gaps.length ? r1(gaps.reduce((s, x) => s + x, 0) / gaps.length) : null,
          },
        ];
      })()
    : [];

  const pleats = (piece.markings ?? [])
    .filter((m) => m.kind === 'pleat' && m.points.length >= 2)
    .map((m, k) => ({
      label: m.label ?? `Pleat ${k + 1}`,
      depthMm: r1(dist(m.points[0]!, m.points[1]!) / 2),
    }));

  const matching = seamPairs(pieces as Piece[]).flatMap((pair) => {
    const mine = [...pair.a, ...pair.b].find((r) => r.pieceId === piece.pieceId);
    if (!mine) return [];
    const isA = pair.a.some((r) => r.pieceId === piece.pieceId);
    const others = (isA ? pair.b : pair.a).filter((r) => r.pieceId !== piece.pieceId);
    if (!others.length) return [];
    const names = others
      .map(
        (r) =>
          `${pieces.find((p) => p.pieceId === r.pieceId)?.name ?? '?'} ${r.edge.replace(/_/g, ' ')}`,
      )
      .join(' + ');
    // b − a; seen from this piece: how much longer this seam is than its partner.
    const diff = isA ? -pair.difference : pair.difference;
    return [
      {
        edge: mine.edge,
        partner: names,
        label: pair.label,
        differenceMm: r1(diff),
        status: pair.status,
      },
    ];
  });

  return {
    widthMm: r1(vertical ? b.width : Math.max(...across) - Math.min(...across)),
    lengthMm: r1(vertical ? b.height : Math.max(...along) - Math.min(...along)),
    areaCm2: r1(area / 100),
    edges,
    corners,
    darts,
    notches,
    buttons,
    pleats,
    matching,
  };
}

// ── edits ────────────────────────────────────────────────────────────────────

/** A measurement that can be set: what it is, and its key for locks. */
export type MeasureTarget =
  | { kind: 'width' }
  | { kind: 'length' }
  | { kind: 'edge-length'; edge: string }
  | { kind: 'edge-depth'; edge: string }
  | { kind: 'corner'; node: number };

export const measureKey = (t: MeasureTarget): string =>
  t.kind === 'edge-length' || t.kind === 'edge-depth'
    ? `${t.kind}:${t.edge}`
    : t.kind === 'corner'
      ? `corner:${t.node}`
      : t.kind;

/** The current value of a target (mm or degrees), or null when it no longer exists. */
export function measureValue(m: PieceMeasurements, t: MeasureTarget): number | null {
  switch (t.kind) {
    case 'width':
      return m.widthMm;
    case 'length':
      return m.lengthMm;
    case 'edge-length':
      return m.edges.find((e) => e.edge === t.edge)?.lengthMm ?? null;
    case 'edge-depth':
      return m.edges.find((e) => e.edge === t.edge)?.depthMm ?? null;
    case 'corner':
      return m.corners.find((c) => c.node === t.node)?.angleDeg ?? null;
  }
}

/** Scales the curve of an edge away from (or towards) its chord to a new depth. */
export function setCurveDepth(piece: Piece, edge: string, depthMm: number): Piece {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length || !(depthMm > 0)) return piece;
  const n = path.length;
  const first = segs[0]!;
  const last = (segs[segs.length - 1]! + 1) % n;
  const a = path[first]!;
  const z = path[last]!;
  const sp = seamPoints(piece, edge);
  const now = sp ? Math.max(...sp.points.map((p) => Math.abs(side(a, z, p)))) : 0;
  if (now < 0.5) return piece;
  const k = depthMm / now;
  const L = dist(a, z) || 1;
  const u = { x: (z.x - a.x) / L, y: (z.y - a.y) / L };
  const scale = (p: Pt): Pt => {
    const t = (p.x - a.x) * u.x + (p.y - a.y) * u.y;
    const s = side(a, z, p);
    // Point on the chord + the scaled offset (left normal of a → z is (−u.y, u.x)).
    return { x: a.x + u.x * t - u.y * s * k, y: a.y + u.y * t + u.x * s * k };
  };
  const next = path.map((nd) => ({ ...nd }));
  segs.forEach((si, idx) => {
    const ni = si;
    const nj = (si + 1) % n;
    if (idx > 0) Object.assign(next[ni]!, scale(path[ni]!));
    if (path[ni]!.out) next[ni]!.out = scale(path[ni]!.out!);
    if (path[nj]!.in) next[nj]!.in = scale(path[nj]!.in!);
    // Interior nodes keep their incoming handle in step.
    if (idx > 0 && path[ni]!.in) next[ni]!.in = scale(path[ni]!.in!);
  });
  return withPath(piece, next);
}

/** Turns the edge after a corner about the corner so the inside angle becomes `angleDeg`. */
export function setCornerAngle(piece: Piece, node: number, angleDeg: number): Piece {
  const m = measurePiece(piece);
  const c = m.corners.find((x) => x.node === node);
  if (!c || !(angleDeg > 1 && angleDeg < 359)) return piece;
  const orient = signedArea(piece.outline) >= 0 ? 1 : -1;
  // Larger inside angle = less turn; turn the next edge by the difference.
  const delta = ((c.angleDeg - angleDeg) * orient * Math.PI) / 180;
  const path = ensurePath(piece);
  const segs = edgeSegments(path, path[node]!.seg);
  const n = path.length;
  const o = path[node]!;
  const rot = (p: Pt): Pt => {
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    return {
      x: o.x + dx * Math.cos(delta) - dy * Math.sin(delta),
      y: o.y + dx * Math.sin(delta) + dy * Math.cos(delta),
    };
  };
  const next = path.map((nd) => ({ ...nd }));
  if (path[node]!.out) next[node]!.out = rot(path[node]!.out!);
  segs.forEach((si) => {
    const nj = (si + 1) % n;
    Object.assign(next[nj]!, rot(path[nj]!));
    if (path[nj]!.in) next[nj]!.in = rot(path[nj]!.in!);
    if (path[nj]!.out && segs.includes(nj)) next[nj]!.out = rot(path[nj]!.out!);
  });
  return withPath(piece, next);
}

/** Sets a measurement, changing the piece as little as it can. */
export function setMeasurement(piece: Piece, t: MeasureTarget, value: number): Piece {
  if (!(value > 0)) return piece;
  const m = measurePiece(piece);
  switch (t.kind) {
    case 'width':
    case 'length': {
      const now = t.kind === 'width' ? m.widthMm : m.lengthMm;
      if (!(now > 0)) return piece;
      const b = pieceBounds(piece);
      const vertical = Math.abs(grainDir(piece).y) > 0.99;
      const k = value / now;
      const scaleX = (t.kind === 'width') === vertical;
      return scalePieceFrom(piece, scaleX ? k : 1, scaleX ? 1 : k, { x: b.x, y: b.y });
    }
    case 'edge-length':
      return matchSeamLength(piece, t.edge, value);
    case 'edge-depth':
      return setCurveDepth(piece, t.edge, value);
    case 'corner':
      return setCornerAngle(piece, t.node, value);
  }
}

/** Which end of an edge moves when its length is set (for the panel's hint). */
export const movingEnd = (piece: Piece, edge: string) => freeEnd(piece, edge);

/**
 * Sets a measurement while keeping the locked ones: the result, or the locked values that would
 * have to change (then nothing changes).
 */
export function setMeasurementKeeping(
  piece: Piece,
  t: MeasureTarget,
  value: number,
  locked: readonly MeasureTarget[],
):
  | { ok: true; piece: Piece }
  | { ok: false; broken: { target: MeasureTarget; from: number; to: number }[] } {
  const before = measurePiece(piece);
  const next = setMeasurement(piece, t, value);
  const after = measurePiece(next);
  const broken = locked
    .filter((l) => measureKey(l) !== measureKey(t))
    .flatMap((l) => {
      const from = measureValue(before, l);
      const to = measureValue(after, l);
      if (from === null || to === null) return [];
      const tol = l.kind === 'corner' ? 0.5 : 0.6;
      return Math.abs(from - to) > tol ? [{ target: l, from, to }] : [];
    });
  return broken.length ? { ok: false, broken } : { ok: true, piece: next };
}
