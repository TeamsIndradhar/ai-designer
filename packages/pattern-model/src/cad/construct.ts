import type { PathNode, PatternMarking, PatternPiece } from '@ai-designer/garment-model';

import { add, dist, dot, lerp, mul, norm, type Pt, sub } from './bezier.js';
import {
  facingPiece,
  fitToOutline,
  parallelLine,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
} from './ops.js';
import {
  edgeSegments,
  ensurePath,
  flattenPath,
  insertNode,
  nearestOnPath,
  pathEdgeLength,
  pieceBounds,
  segCubic,
  segPoint,
  setSmooth,
  spreadPiece,
  withPath,
} from './path.js';

/**
 * Garment construction (ADR-070): darts (move, split, resize, turn into gathers), pleats and
 * tucks, fullness at one end (slash and spread), facings, extensions (button stand, grown-on
 * placket, wrap), ease along a seam, and unfold / cut on the fold. Pure functions; piece
 * coordinates in mm. Darts are sewing marks `[leg, apex, leg]` with the seam's `intakeMm`, as the
 * drafting engine makes them.
 */

type Piece = PatternPiece;
type Node = PathNode;

const r2 = (v: number) => Math.round(v * 100) / 100;
const rp = (p: Pt): Pt => ({ x: r2(p.x), y: r2(p.y) });
const clone = (n: Node): Node => ({
  ...n,
  in: n.in ? { ...n.in } : null,
  out: n.out ? { ...n.out } : null,
});
const area = (path: readonly Node[]) => Math.abs(polygonArea(flattenPath(path).outline));

type Rot = (p: Pt) => Pt;
const rotation = (c: Pt, a: number): Rot => {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  return (p) => ({
    x: c.x + (p.x - c.x) * cs - (p.y - c.y) * sn,
    y: c.y + (p.x - c.x) * sn + (p.y - c.y) * cs,
  });
};
const rotNode = (n: Node, f: Rot): Node => ({
  ...n,
  ...rp(f(n)),
  in: n.in ? rp(f(n.in)) : null,
  out: n.out ? rp(f(n.out)) : null,
});
const signedAngle = (u: Pt, v: Pt) => Math.atan2(u.x * v.y - u.y * v.x, dot(u, v));

/** Inserts nodes on the outline at points (nearest seam-line positions); returns their indices. */
function insertPoints(path0: readonly Node[], pts: readonly Pt[]): { path: Node[]; idx: number[] } {
  let path = path0.map(clone);
  const at: Pt[] = [];
  for (const p of pts) {
    const near = nearestOnPath(path, p);
    at.push(near.point);
    const existing = path.findIndex((n) => dist(n, near.point) < 0.05);
    if (existing >= 0) continue;
    if (near.t < 1e-4 || near.t > 1 - 1e-4) continue;
    path = insertNode(path, near.seg, near.t);
  }
  const idx = at.map((q) => {
    let best = 0;
    let bd = Infinity;
    path.forEach((n, i) => {
      const d = dist(n, q);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  });
  return { path, idx };
}

/** Nodes from i to j walking forward, both included. */
function run(path: readonly Node[], i: number, j: number): Node[] {
  const out: Node[] = [];
  const n = path.length;
  for (let k = i, g = 0; g <= n; k = (k + 1) % n, g++) {
    out.push(clone(path[k]!));
    if (k === j) break;
  }
  return out;
}

const hasFoldEdge = (chain: readonly Node[]) =>
  chain.slice(0, -1).some((n) => /^(cf|cb|fold|centre_front|centre_back)$/.test(n.seg));

/** Moves notches, markings and grain that lie in the turned region. */
function carry(
  piece: Piece,
  region: Pt[],
  f: Rot,
  skipMarking?: (m: PatternMarking) => boolean,
): Pick<Piece, 'notches' | 'markings' | 'grainline'> {
  const inside = (p: Pt) => pointInPolygon(p, region);
  const g = piece.grainline;
  return {
    notches: piece.notches.map((p) => (inside(p) ? rp(f(p)) : p)),
    markings: piece.markings?.map((m) =>
      skipMarking?.(m)
        ? m
        : m.points.every(inside)
          ? { ...m, points: m.points.map((p) => rp(f(p))) }
          : m,
    ),
    grainline: g && inside(lerp(g.from, g.to, 0.5)) ? { from: rp(f(g.from)), to: rp(f(g.to)) } : g,
  };
}

// ── darts ───────────────────────────────────────────────────────────────────

export interface DartInfo {
  /** Index in `piece.markings`. */
  index: number;
  legA: Pt;
  apex: Pt;
  legB: Pt;
  /** Seam the dart opens on. */
  edge: string;
  widthMm: number;
  lengthMm: number;
  label: string | null;
}

/** Darts that open on a seam (legs on the outline). Fisheye darts (inside the piece) are skipped. */
export function dartsOf(piece: Piece): DartInfo[] {
  const path = ensurePath(piece);
  const out: DartInfo[] = [];
  (piece.markings ?? []).forEach((m, index) => {
    if (m.kind !== 'dart' || m.points.length !== 3) return;
    const [a, apex, b] = m.points as [Pt, Pt, Pt];
    const na = nearestOnPath(path, a);
    const nb = nearestOnPath(path, b);
    if (na.d > 3 || nb.d > 3) return;
    const edge = path[na.seg]?.seg ?? '';
    out.push({
      index,
      legA: a,
      apex,
      legB: b,
      edge,
      widthMm: r2(dist(a, b)),
      lengthMm: r2((dist(a, apex) + dist(b, apex)) / 2),
      label: m.label,
    });
  });
  return out;
}

const setIntake = (piece: Piece, edge: string, delta: number): Piece['edges'] =>
  piece.edges?.map((e) =>
    e.name === edge ? { ...e, intakeMm: Math.max(0, r2(e.intakeMm + delta)) } : e,
  );

/**
 * Moves a dart to another seam the way a pattern maker does (slash to the apex and pivot): the
 * piece between the old and the new position turns around the apex, closing the old dart and
 * opening the new one, so the fit does not change. `fraction` < 1 moves only part of it (split
 * dart: some stays, the rest opens at the new place).
 */
export function moveDart(piece: Piece, dartIndex: number, target: Pt, fraction = 1): Piece | null {
  const dart = dartsOf(piece).find((d) => d.index === dartIndex);
  if (!dart) return null;
  const f = Math.min(1, Math.max(0.05, fraction));
  const base = ensurePath(piece);
  const tNear = nearestOnPath(base, target);
  const newEdge = base[tNear.seg]?.seg ?? '';
  const { path, idx } = insertPoints(base, [dart.legA, dart.legB, tNear.point]);
  let [iA, iB] = idx as [number, number, number];
  const iN = idx[2]!;
  if (iA === iB || iN === iA || iN === iB) return null;
  // Order the legs along the path: L1 then (mouth) L2.
  const n = path.length;
  const fwd = (i: number, j: number) => (j - i + n) % n;
  if (fwd(iA, iB) > fwd(iB, iA)) [iA, iB] = [iB, iA];
  if (fwd(iA, iN) < fwd(iA, iB)) return null; // target inside the dart mouth
  const L1 = path[iA]!;
  const L2 = path[iB]!;
  const apex = dart.apex;
  const theta = signedAngle(sub(L2, apex), sub(L1, apex)) * f;
  const c1 = run(path, iN, iA); // N … L1
  const c2 = run(path, iB, iN); // L2 … N
  const turnC2 =
    hasFoldEdge(c1) ||
    (!hasFoldEdge(c2) &&
      area(c2.concat([{ ...L2, ...apex, in: null, out: null, smooth: false, seg: '' }])) <=
        area(c1.concat([{ ...L1, ...apex, in: null, out: null, smooth: false, seg: '' }])));
  let next: Node[];
  let rotPts: Pt[];
  let newLegs: [Pt, Pt];
  let oldLegs: [Pt, Pt] | null;
  if (turnC2) {
    const R = rotation(apex, theta);
    const c2r = c2.map((x) => rotNode(x, R));
    const last1 = c1[c1.length - 1]!;
    const first2 = c2r[0]!;
    const closed = f >= 0.999 || dist(first2, last1) < 0.6;
    if (closed) {
      last1.out = first2.out;
      last1.seg = first2.seg;
      last1.smooth = false;
      c2r.shift();
    } else {
      last1.out = null;
      last1.seg = dart.edge;
      first2.in = null;
    }
    const lastN = c2r[c2r.length - 1]!;
    lastN.out = null;
    lastN.seg = newEdge;
    lastN.smooth = false;
    c1[0]!.in = null;
    c1[0]!.smooth = false;
    next = [...c1, ...c2r];
    rotPts = [apex, ...c2.map((x) => ({ x: x.x, y: x.y }))];
    newLegs = [lastN, c1[0]!];
    oldLegs = closed ? null : [last1, first2];
    const carried = carry(
      piece,
      flattenPath([...c2, { ...apex, in: null, out: null, smooth: false, seg: '' }] as Node[])
        .outline,
      R,
      (m) => m === piece.markings?.[dartIndex],
    );
    return finishDart(piece, next, carried, dart, newEdge, newLegs, oldLegs, rotPts);
  }
  const R = rotation(apex, -theta);
  const c1r = c1.map((x) => rotNode(x, R));
  const lastR = c1r[c1r.length - 1]!;
  const first2 = c2[0]!;
  const closed = f >= 0.999 || dist(lastR, first2) < 0.6;
  if (closed) {
    lastR.out = first2.out;
    lastR.seg = first2.seg;
    lastR.smooth = false;
    c2.shift();
  } else {
    lastR.out = null;
    lastR.seg = dart.edge;
    first2.in = null;
  }
  const lastN = c2[c2.length - 1]!; // N (unturned)
  lastN.out = null;
  lastN.seg = newEdge;
  lastN.smooth = false;
  c1r[0]!.in = null;
  c1r[0]!.smooth = false;
  next = [...c1r, ...c2];
  rotPts = [apex, ...c1.map((x) => ({ x: x.x, y: x.y }))];
  const carried = carry(
    piece,
    flattenPath([...c1, { ...apex, in: null, out: null, smooth: false, seg: '' }] as Node[])
      .outline,
    R,
    (m) => m === piece.markings?.[dartIndex],
  );
  return finishDart(
    piece,
    next,
    carried,
    dart,
    newEdge,
    [lastN, c1r[0]!],
    closed ? null : [lastR, first2],
    rotPts,
  );
}

function finishDart(
  piece: Piece,
  next: Node[],
  carried: Pick<Piece, 'notches' | 'markings' | 'grainline'>,
  dart: DartInfo,
  newEdge: string,
  newLegs: [Pt, Pt],
  oldLegs: [Pt, Pt] | null,
  _region: Pt[],
): Piece {
  const markings = (carried.markings ?? []).flatMap((m, i) => {
    if (i !== dart.index) return [m];
    const out: PatternMarking[] = [];
    if (oldLegs) out.push({ ...m, points: [rp(oldLegs[0]), rp(dart.apex), rp(oldLegs[1])] });
    out.push({
      kind: 'dart',
      points: [rp(newLegs[0]), rp(dart.apex), rp(newLegs[1])],
      label: m.label,
    });
    return out;
  });
  const oldW = oldLegs ? dist(oldLegs[0], oldLegs[1]) : 0;
  const newW = dist(newLegs[0], newLegs[1]);
  let edges = setIntake(piece, dart.edge, oldW - dart.widthMm);
  edges = setIntake({ ...piece, edges }, newEdge, newW);
  const moved = withPath({ ...piece, edges }, next);
  return {
    ...moved,
    notches: carried.notches,
    grainline: carried.grainline,
    markings: markings.slice(0, 80),
  };
}

/** Changes a dart's width (its legs move along the seam) and/or length (the apex moves). */
export function resizeDart(
  piece: Piece,
  dartIndex: number,
  opts: { widthMm?: number; lengthMm?: number },
): Piece | null {
  const dart = dartsOf(piece).find((d) => d.index === dartIndex);
  if (!dart) return null;
  const mid = lerp(dart.legA, dart.legB, 0.5);
  const along = norm(sub(dart.legB, dart.legA));
  const w = opts.widthMm ?? dart.widthMm;
  const legA = rp(add(mid, mul(along, -w / 2)));
  const legB = rp(add(mid, mul(along, w / 2)));
  const toApex = norm(sub(dart.apex, mid));
  const L = opts.lengthMm ?? dist(mid, dart.apex);
  const apex = rp(add(mid, mul(toApex, L)));
  const markings = (piece.markings ?? []).map((m, i) =>
    i === dartIndex ? { ...m, points: [legA, apex, legB] } : m,
  );
  return {
    ...piece,
    markings,
    edges: setIntake(piece, dart.edge, w - dart.widthMm),
    source: 'user',
    status: 'needs_review',
  };
}

/** Turns a dart into gathers along the same stretch of seam (the intake stays; easier to sew). */
export function dartToGathers(piece: Piece, dartIndex: number): Piece | null {
  const dart = dartsOf(piece).find((d) => d.index === dartIndex);
  if (!dart) return null;
  const mid = lerp(dart.legA, dart.legB, 0.5);
  const along = norm(sub(dart.legB, dart.legA));
  const half = dart.widthMm * 1.5;
  const markings = (piece.markings ?? []).map((m, i) =>
    i === dartIndex
      ? {
          kind: 'gather' as const,
          points: [rp(add(mid, mul(along, -half))), rp(add(mid, mul(along, half)))],
          label: 'gather',
        }
      : m,
  );
  return { ...piece, markings, source: 'user', status: 'needs_review' };
}

/** Removes a dart: the seam no longer takes it in (the piece fits looser there). */
export function removeDart(piece: Piece, dartIndex: number): Piece | null {
  const dart = dartsOf(piece).find((d) => d.index === dartIndex);
  if (!dart) return null;
  return {
    ...piece,
    markings: (piece.markings ?? []).filter((_, i) => i !== dartIndex),
    edges: setIntake(piece, dart.edge, -dart.widthMm),
    source: 'user',
    status: 'needs_review',
  };
}

/** A new dart on a seam pointing at `apex`. */
export function addDart(piece: Piece, at: Pt, apex: Pt, widthMm: number): Piece {
  const path = ensurePath(piece);
  const near = nearestOnPath(path, at);
  const edge = path[near.seg]?.seg ?? '';
  const a = segPoint(path, near.seg, Math.max(0, near.t - 0.01));
  const b = segPoint(path, near.seg, Math.min(1, near.t + 0.01));
  const along = norm(sub(b, a));
  const legA = rp(add(near.point, mul(along, -widthMm / 2)));
  const legB = rp(add(near.point, mul(along, widthMm / 2)));
  return {
    ...piece,
    markings: [
      ...(piece.markings ?? []),
      { kind: 'dart' as const, points: [legA, rp(apex), legB], label: 'dart' },
    ].slice(0, 80),
    edges: setIntake(piece, edge, widthMm),
    source: 'user',
    status: 'needs_review',
  };
}

// ── fullness: slash and spread at one end ──────────────────────────────────

/**
 * Opens the piece from a point on one seam towards a pivot on another (slash and spread): the
 * seam at `at` gets `amountMm` longer, the pivot seam stays the same — flare at the hem, or
 * fullness for gathers at the top. The opening is smoothed into the seam.
 */
export function spreadFrom(piece: Piece, at: Pt, pivot: Pt, amountMm: number): Piece | null {
  if (!(Math.abs(amountMm) > 0.2)) return piece;
  const base = ensurePath(piece);
  const edge = base[nearestOnPath(base, at).seg]?.seg ?? '';
  const { path, idx } = insertPoints(base, [at, pivot]);
  const [iA, iP] = idx as [number, number];
  if (iA === iP) return null;
  const A = path[iA]!;
  const P = path[iP]!;
  const r = dist(A, P);
  if (r < 5 || Math.abs(amountMm) >= 2 * r) return null;
  const theta = 2 * Math.asin(amountMm / (2 * r));
  const c1 = run(path, iA, iP); // A … P
  const c2 = run(path, iP, iA); // P … A
  const turnC2 = hasFoldEdge(c1) || (!hasFoldEdge(c2) && area(c2) <= area(c1));
  const build = (sign: number): { next: Node[]; R: Rot; region: Node[] } => {
    const R = rotation(P, sign * theta);
    if (turnC2) {
      const c2r = c2.map((x) => rotNode(x, R));
      const p1 = c1[c1.length - 1]!;
      p1.out = c2r[0]!.out;
      p1.seg = c2r[0]!.seg;
      c2r.shift();
      const last = c2r[c2r.length - 1]!;
      last.out = null;
      last.seg = edge;
      c1[0]!.in = null;
      return { next: [...c1.map(clone), ...c2r], R, region: c2 };
    }
    const c1r = c1.map((x) => rotNode(x, R));
    const pr = c1r[c1r.length - 1]!;
    pr.out = c2[0]!.out;
    pr.seg = c2[0]!.seg;
    const rest = c2.slice(1).map(clone);
    const last = rest[rest.length - 1]!;
    last.out = null;
    last.seg = edge;
    c1r[0]!.in = null;
    return { next: [...c1r, ...rest], R, region: c1 };
  };
  const before = area(path);
  const opts = [build(1), build(-1)];
  const pick =
    amountMm > 0
      ? area(opts[0]!.next) >= area(opts[1]!.next)
        ? opts[0]!
        : opts[1]!
      : area(opts[0]!.next) <= area(opts[1]!.next)
        ? opts[0]!
        : opts[1]!;
  if (amountMm > 0 && area(pick.next) <= before) return null;
  // Smooth the opening into the seam.
  let next = pick.next;
  const gapA = next.findIndex((x) => dist(x, A) < 0.05);
  const gapB = next.findIndex((x) => dist(x, pick.R(A)) < 0.05);
  for (const i of [gapA, gapB]) if (i >= 0) next = setSmooth(next, i, true);
  const regionFlat = flattenPath([...pick.region, { ...P, in: null, out: null }]).outline;
  const carried = carry(piece, regionFlat, pick.R);
  const moved = withPath(piece, next);
  return {
    ...moved,
    notches: carried.notches,
    grainline: carried.grainline,
    ...(carried.markings ? { markings: carried.markings } : {}),
  };
}

/** Where a slash from a seam point runs to: straight into the piece to the opposite seam. */
export function pivotFor(piece: Piece, at: Pt): Pt | null {
  const path = ensurePath(piece);
  const near = nearestOnPath(path, at);
  const a = segPoint(path, near.seg, Math.max(0, near.t - 0.01));
  const b = segPoint(path, near.seg, Math.min(1, near.t + 0.01));
  const t = norm(sub(b, a));
  const flat = flattenPath(path).outline;
  for (const s of [1, -1]) {
    const nrm = { x: -t.y * s, y: t.x * s };
    const probe = add(near.point, mul(nrm, 2));
    if (!pointInPolygon(probe, flat)) continue;
    const hit = fitToOutline([probe, add(probe, mul(nrm, 1))], flat, 5000);
    if (hit) return hit[hit.length - 1]!;
  }
  return null;
}

/** Flare / fullness with several slashes spread evenly along a seam (total amount shared). */
export function addFullness(
  piece: Piece,
  edge: string,
  amountMm: number,
  slashes = 3,
): Piece | null {
  let cur = piece;
  const n = Math.max(1, Math.min(8, Math.round(slashes)));
  for (let k = 0; k < n; k++) {
    const path = ensurePath(cur);
    const segs = edgeSegments(path, edge);
    if (!segs.length) return null;
    const pts: Pt[] = [];
    for (const i of segs)
      for (let q = pts.length ? 1 : 0; q <= 16; q++) pts.push(segPoint(path, i, q / 16));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
    // Slash positions stay at fractions of the (original) seam; later ones fall in their own gaps.
    const target = (total * (k + 0.5)) / n + (amountMm / n) * k * 0.5;
    let acc = 0;
    let at = pts[0]!;
    for (let i = 1; i < pts.length; i++) {
      const d = dist(pts[i - 1]!, pts[i]!);
      if (acc + d >= target) {
        at = lerp(pts[i - 1]!, pts[i]!, d ? (target - acc) / d : 0);
        break;
      }
      acc += d;
    }
    const pivot = pivotFor(cur, at);
    if (!pivot) return null;
    const next = spreadFrom(cur, at, pivot, amountMm / n);
    if (!next) return null;
    cur = next;
  }
  return cur;
}

// ── pleats and tucks ────────────────────────────────────────────────────────

export type PleatKind = 'knife' | 'box' | 'inverted' | 'tuck';

/**
 * A pleat (or tuck) along a lengthwise line at `x`: the piece is spread by twice the depth and the
 * fold lines are marked; the seam at the top takes the pleat in (intake).
 */
export function addPleat(
  piece: Piece,
  at: Pt,
  depthMm: number,
  kind: PleatKind,
  tuckMm = 80,
): Piece | null {
  if (!(depthMm > 0)) return null;
  const w = 2 * depthMm;
  const spread = spreadPiece(piece, { point: at, dir: { x: 0, y: 1 } }, w);
  // After spreading, the inserted band is [x0, x1].
  const x1 = at.x;
  const x0 = at.x - w;
  const flat = spread.outline;
  const line = (x: number) =>
    fitToOutline(
      [
        { x, y: at.y },
        { x, y: at.y + 1 },
      ],
      flat,
      10000,
    );
  const l0 = line(x0 + 0.01);
  const l1 = line(x1 - 0.01);
  const lm = line(x0 + depthMm);
  if (!l0 || !l1 || !lm) return null;
  const top = [l0, lm, l1].reduce((a, b) => (b[0]!.y < a[0]!.y ? b : a))[0]!;
  const topEdge = (() => {
    const path = ensurePath(spread);
    return path[nearestOnPath(path, top).seg]?.seg ?? '';
  })();
  const seg = (l: Pt[], len?: number): Pt[] => {
    const a = l[0]!.y <= l[l.length - 1]!.y ? l[0]! : l[l.length - 1]!;
    const b = l[0]!.y <= l[l.length - 1]!.y ? l[l.length - 1]! : l[0]!;
    return len ? [rp(a), rp({ x: a.x, y: Math.min(b.y, a.y + len) })] : [rp(a), rp(b)];
  };
  const marks: PatternMarking[] =
    kind === 'knife' || kind === 'tuck'
      ? [
          {
            kind: 'pleat',
            points: seg(l1, kind === 'tuck' ? tuckMm : undefined),
            label: kind === 'tuck' ? 'tuck: fold here, stitch' : 'knife pleat: fold',
          },
          {
            kind: 'pleat',
            points: seg(l0, kind === 'tuck' ? tuckMm : undefined),
            label: 'bring the fold to this line',
          },
        ]
      : [
          {
            kind: 'pleat',
            points: seg(l0),
            label: kind === 'box' ? 'box pleat: fold' : 'inverted pleat: fold',
          },
          { kind: 'pleat', points: seg(lm), label: 'folds meet here' },
          {
            kind: 'pleat',
            points: seg(l1),
            label: kind === 'box' ? 'box pleat: fold' : 'inverted pleat: fold',
          },
        ];
  return {
    ...spread,
    markings: [...(spread.markings ?? []), ...marks].slice(0, 80),
    edges: setIntake(spread, topEdge, w),
  };
}

// ── facings, extensions, ease ───────────────────────────────────────────────

/** Usual facing depth for a seam (mm). */
export const facingDepth = (edge: string): number =>
  /neck/.test(edge)
    ? 50
    : /armhole/.test(edge)
      ? 40
      : /hem/.test(edge)
        ? 40
        : /front|cf|edge/.test(edge)
          ? 50
          : 40;

/** A facing piece for a seam (neckline, armhole, hem, front edge), `depthMm` deep. */
export function makeFacing(
  piece: Piece,
  edge: string,
  depthMm: number,
  newPieceId: string,
  name?: string,
): Piece | null {
  const line = parallelLine(piece, edge, depthMm);
  if (!line) return null;
  return facingPiece(piece, line, edge, { newPieceId, ...(name ? { name } : {}) });
}

export type ExtensionKind = 'button_stand' | 'grown_on_placket' | 'wrap';

/** Usual extension widths (mm). */
export const EXTENSION_WIDTH: Record<ExtensionKind, number> = {
  button_stand: 20,
  grown_on_placket: 20,
  wrap: 80,
};

/**
 * Extends a piece outwards along a straight edge (centre front): a button stand, a grown-on
 * placket (stand + a facing folded back) or a wrap overlap. The old edge is kept as a marked line
 * (“centre front”). A piece cut on that fold becomes a left and right pair.
 */
export function addExtension(
  piece: Piece,
  edge: string,
  kind: ExtensionKind,
  widthMm = EXTENSION_WIDTH[kind],
): Piece | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length || !(widthMm > 0)) return null;
  const n = path.length;
  const iS = segs[0]!;
  const iE = (segs[segs.length - 1]! + 1) % n;
  const S = path[iS]!;
  const E = path[iE]!;
  const dir = norm(sub(E, S));
  let nrm = { x: -dir.y, y: dir.x };
  const flat = flattenPath(path).outline;
  const mid = lerp(S, E, 0.5);
  if (pointInPolygon(add(mid, mul(nrm, 1)), flat)) nrm = mul(nrm, -1);
  const total = kind === 'grown_on_placket' ? widthMm * 3.5 : widthMm;
  const S2 = rp(add(S, mul(nrm, total)));
  const E2 = rp(add(E, mul(nrm, total)));
  const before = path[(iS - 1 + n) % n]!.seg;
  const after = E.seg;
  const chain = run(path, iE, iS); // E … S (everything but the edge)
  const last = chain[chain.length - 1]!; // S
  last.out = null;
  last.seg = before || edge;
  chain[0]!.in = null;
  const ext: Node[] = [
    { x: S2.x, y: S2.y, in: null, out: null, smooth: false, seg: 'front_edge' },
    { x: E2.x, y: E2.y, in: null, out: null, smooth: false, seg: after || edge },
  ];
  const next = [...chain, ...ext];
  const lineAt = (d: number): Pt[] => [rp(add(S, mul(nrm, d))), rp(add(E, mul(nrm, d)))];
  const marks: PatternMarking[] = [
    {
      kind: 'line',
      points: [rp(S), rp(E)],
      label: /cb|back/.test(edge) ? 'centre back' : 'centre front',
    },
  ];
  if (kind === 'grown_on_placket') {
    marks.push({ kind: 'fold', points: lineAt(widthMm), label: 'fold' });
    marks.push({ kind: 'fold', points: lineAt(widthMm * 2), label: 'fold back (facing)' });
  }
  const onFold =
    piece.foldLine &&
    dist(piece.foldLine.from, nearestOnPath(path, piece.foldLine.from).point) < 1 &&
    segs.some(
      (i) =>
        nearestOnPath([path[i]!, path[(i + 1) % n]!, path[(i + 1) % n]!], piece.foldLine!.from).d <
        1,
    );
  const moved = withPath(piece, next);
  return {
    ...moved,
    markings: [...(piece.markings ?? []), ...marks].slice(0, 80),
    ...(onFold || piece.foldLine
      ? { foldLine: null, cutQuantity: Math.max(2, piece.cutQuantity), mirrored: true }
      : {}),
  };
}

/**
 * Ease: makes a seam longer (or shorter) without moving its ends, by letting the curve out (or in)
 * — e.g. a sleeve cap eased into the armhole.
 */
export function easeSeam(piece: Piece, edge: string, targetMm: number): Piece | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length) return null;
  const n = path.length;
  const flat = flattenPath(path).outline;
  const c = polygonCentroid(flat);
  const nodes = new Set<number>();
  for (const i of segs.slice(1)) nodes.add(i);
  const first = segs[0]!;
  const lastNode = (segs[segs.length - 1]! + 1) % n;
  // Straight runs get handles so they can bow.
  let base = path.map(clone);
  for (const i of segs)
    if (!segCubic(base, i)) {
      const a = base[i]!;
      const b = base[(i + 1) % n]!;
      base[i] = { ...a, out: rp(lerp(a, b, 1 / 3)) };
      base[(i + 1) % n] = { ...base[(i + 1) % n]!, in: rp(lerp(a, b, 2 / 3)) };
    }
  const S = base[first]!;
  const E = base[lastNode]!;
  const chordN = (() => {
    const d = norm(sub(E, S));
    let nn = { x: -d.y, y: d.x };
    if (dot(nn, sub(lerp(S, E, 0.5), c)) < 0) nn = mul(nn, -1);
    return nn;
  })();
  const shiftP = (p: Pt | null, t: number) => (p ? rp(add(p, mul(chordN, t))) : p);
  const apply = (t: number): Node[] =>
    base.map((x, i) => {
      if (nodes.has(i))
        return {
          ...x,
          x: r2(x.x + chordN.x * t),
          y: r2(x.y + chordN.y * t),
          in: shiftP(x.in, t),
          out: shiftP(x.out, t),
        };
      if (i === first) return { ...x, out: shiftP(x.out, t * 0.8) };
      if (i === lastNode) return { ...x, in: shiftP(x.in, t * 0.8) };
      return x;
    });
  const len = (t: number) => pathEdgeLength(apply(t), edge);
  const cur = len(0);
  const intake = piece.edges?.find((e) => e.name === edge)?.intakeMm ?? 0;
  const goal = targetMm + intake;
  if (Math.abs(goal - cur) < 0.1) return piece;
  let lo = goal > cur ? 0 : -dist(S, E) / 2;
  let hi = goal > cur ? dist(S, E) / 2 : 0;
  for (let it = 0; it < 50; it++) {
    const m = (lo + hi) / 2;
    if (len(m) < goal) lo = m;
    else hi = m;
  }
  base = apply((lo + hi) / 2);
  return withPath(piece, base);
}

// ── fold and unfold ─────────────────────────────────────────────────────────

const mirrorAcross = (a: Pt, b: Pt): Rot => {
  const d = norm(sub(b, a));
  return (p) => {
    const q = sub(p, a);
    const along = dot(q, d);
    return add(a, sub(mul(d, 2 * along), q));
  };
};

/**
 * Unfolds a piece cut on the fold into the whole piece (the other half mirrored). Its seams on the
 * mirrored half get `_mirror` names (“side mirror”); it is cut once, not on the fold.
 */
export function unfoldPiece(piece: Piece): Piece | null {
  const fl = piece.foldLine;
  if (!fl) return null;
  const path = ensurePath(piece);
  const n = path.length;
  const d = norm(sub(fl.to, fl.from));
  const onLine = (p: Pt) => Math.abs((p.x - fl.from.x) * d.y - (p.y - fl.from.y) * d.x) < 0.8;
  // The fold run: consecutive nodes on the line.
  let iF1 = -1;
  let iF0 = -1;
  for (let i = 0; i < n; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % n]!;
    if (onLine(a) && onLine(b) && !segCubic(path, i)) {
      // extend the run
      let s = i;
      while (
        onLine(path[(s - 1 + n) % n]!) &&
        !segCubic(path, (s - 1 + n) % n) &&
        (s - 1 + n) % n !== i
      )
        s = (s - 1 + n) % n;
      let e = (i + 1) % n;
      while (onLine(path[(e + 1) % n]!) && !segCubic(path, e) && (e + 1) % n !== s) e = (e + 1) % n;
      iF0 = s; // start of the fold run
      iF1 = e; // end of the fold run
      break;
    }
  }
  if (iF0 < 0) return null;
  const M = mirrorAcross(fl.from, fl.to);
  const chain = run(path, iF1, iF0); // F1 … F0, without the fold run
  if (chain.length < 2) return null;
  const sfx = (s: string) => (s ? `${s}_mirror`.slice(0, 40) : s);
  const m = chain.length;
  const mirrored: Node[] = [];
  for (let j = m - 2; j >= 1; j--) {
    const o = chain[j]!;
    mirrored.push({
      ...rotNode({ ...o, in: o.out, out: o.in }, M),
      seg: sfx(chain[j - 1]!.seg),
      smooth: o.smooth,
    });
  }
  const F0 = chain[m - 1]!;
  const F1 = chain[0]!;
  F0.out = F0.in ? rp(M(F0.in)) : null;
  F0.seg = sfx(chain[m - 2]!.seg);
  F1.in = F1.out ? rp(M(F1.out)) : null;
  const next = [...chain, ...mirrored];
  const edges = [
    ...(piece.edges ?? []),
    ...(piece.edges ?? []).map((e) => ({ ...e, name: sfx(e.name) })),
  ];
  const allowances = piece.allowances
    ? Object.fromEntries(
        Object.entries(piece.allowances).flatMap(([k, v]) => [
          [k, v],
          [sfx(k), v],
        ]),
      )
    : undefined;
  const base = withPath({ ...piece, edges, ...(allowances ? { allowances } : {}) }, next);
  const fresh = new Set(base.edges?.map((e) => e.name));
  return {
    ...base,
    ...(allowances
      ? { allowances: Object.fromEntries(Object.entries(allowances).filter(([k]) => fresh.has(k))) }
      : {}),
    foldLine: null,
    notches: [
      ...piece.notches,
      ...piece.notches.filter((p) => !onLine(p)).map((p) => rp(M(p))),
    ].slice(0, 60),
    markings: [
      ...(piece.markings ?? []),
      ...(piece.markings ?? [])
        .filter((mk) => !mk.points.every(onLine))
        .map((mk) => ({ ...mk, points: mk.points.map((p) => rp(M(p))) })),
    ].slice(0, 80),
  };
}

/**
 * A symmetric piece can be cut on the fold: the axis where its two halves match, if any (an
 * upright or level line through its middle).
 */
export function symmetryAxis(piece: Piece, tolMm = 1.5): { from: Pt; to: Pt } | null {
  const b = pieceBounds(piece);
  const flat = piece.outline;
  const nearest = (p: Pt) => {
    let m = Infinity;
    for (let i = 0; i < flat.length; i++) {
      const a = flat[i]!;
      const c = flat[(i + 1) % flat.length]!;
      const ab = sub(c, a);
      const L2 = dot(ab, ab) || 1;
      const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / L2));
      m = Math.min(m, dist(lerp(a, c, t), p));
    }
    return m;
  };
  for (const axis of ['vertical', 'horizontal'] as const) {
    const M =
      axis === 'vertical'
        ? (p: Pt) => ({ x: 2 * b.cx - p.x, y: p.y })
        : (p: Pt) => ({ x: p.x, y: 2 * b.cy - p.y });
    if (flat.every((p) => nearest(M(p)) <= tolMm))
      return axis === 'vertical'
        ? { from: { x: b.cx, y: b.y - 1 }, to: { x: b.cx, y: b.y + b.height + 1 } }
        : { from: { x: b.x - 1, y: b.cy }, to: { x: b.x + b.width + 1, y: b.cy } };
  }
  return null;
}

/** Cuts a symmetric piece in half and marks it "cut on fold" (half the outline to handle). */
export function foldPiece(piece: Piece): Piece | null {
  const axis = symmetryAxis(piece);
  if (!axis) return null;
  const path = ensurePath(piece);
  const flat = flattenPath(path).outline;
  const line = fitToOutline([axis.from, axis.to], flat, 10000);
  if (!line) return null;
  const a = line[0]!;
  const b = line[line.length - 1]!;
  // Keep the half on the left (or top), where the grain is if it is on one side.
  const { path: p2, idx } = (() => {
    let p = path.map(clone);
    for (const q of [a, b]) {
      const near = nearestOnPath(p, q);
      if (near.t > 1e-4 && near.t < 1 - 1e-4 && !p.some((x) => dist(x, near.point) < 0.05))
        p = insertNode(p, near.seg, near.t);
    }
    const find = (q: Pt) => p.reduce((bi, x, i) => (dist(x, q) < dist(p[bi]!, q) ? i : bi), 0);
    return { path: p, idx: [find(a), find(b)] };
  })();
  const [ia, ib] = idx as [number, number];
  const c1 = run(p2, ia, ib);
  const c2 = run(p2, ib, ia);
  const centre = (c: Node[]) => polygonCentroid(c.map((x) => ({ x: x.x, y: x.y })));
  const vertical = Math.abs(b.x - a.x) < Math.abs(b.y - a.y);
  const keepC1 = vertical ? centre(c1).x <= centre(c2).x : centre(c1).y <= centre(c2).y;
  const half = keepC1 ? c1 : c2;
  const lastN = half[half.length - 1]!;
  lastN.out = null;
  lastN.seg = 'fold';
  half[0]!.in = null;
  const strip = new Map<string, string>();
  for (const x of half) if (x.seg.endsWith('_mirror')) strip.set(x.seg, x.seg.slice(0, -7));
  const names = new Set(half.map((x) => x.seg));
  const renamed = half.map((x) =>
    strip.has(x.seg) && !names.has(strip.get(x.seg)!) ? { ...x, seg: strip.get(x.seg)! } : x,
  );
  const halfFlat = flattenPath(renamed).outline;
  const keep = (p: Pt) =>
    pointInPolygon(p, halfFlat) || dist(p, nearestOnPath(renamed, p).point) < 1.5;
  const moved = withPath(piece, renamed);
  return {
    ...moved,
    foldLine: { from: rp(a), to: rp(b) },
    notches: piece.notches.filter(keep),
    markings: piece.markings?.filter((m) => m.points.every(keep)),
  };
}
