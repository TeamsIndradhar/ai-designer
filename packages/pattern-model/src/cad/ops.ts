import type { PathNode, PatternPiece } from '@ai-designer/garment-model';

import {
  add,
  arcLength,
  bez,
  type Cubic,
  dist,
  dot,
  lerp,
  mul,
  norm,
  type Pt,
  sub,
} from './bezier.js';
import { fitCurve } from './fit.js';
import {
  edgeSegments,
  ensurePath,
  flattenPath,
  insertNode,
  nearestOnPath,
  node,
  pathEdgeLength,
  pieceBounds,
  segCubic,
  segLength,
  segPoint,
  withPath,
} from './path.js';

/**
 * Shape editing (ADR-068): cut a piece along a drawn line, join two pieces along a seam, redraw a
 * part of the outline (add or cut away an area), make a new piece from a drawn shape and keep a
 * drawn line as a marking. All pure functions in piece coordinates (mm). A drawn line is an open
 * list of path nodes (`in`/`out` handles, no handles = straight).
 */

type Node = PathNode;
type Piece = PatternPiece;

const r2 = (v: number) => Math.round(v * 100) / 100;
const rp = (p: Pt): Pt => ({ x: r2(p.x), y: r2(p.y) });
const clone = (n: Node): Node => ({
  ...n,
  in: n.in ? { ...n.in } : null,
  out: n.out ? { ...n.out } : null,
});

// ── basic geometry ──────────────────────────────────────────────────────────

export function polygonArea(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-12) + a.x)
      inside = !inside;
  }
  return inside;
}

export function polygonCentroid(pts: readonly Pt[]): Pt {
  const A = polygonArea(pts);
  if (Math.abs(A) < 1e-9) {
    const s = pts.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return mul(s, 1 / Math.max(1, pts.length));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * A), y: cy / (6 * A) };
}

/** Points along an open node list (the drawn line), first and last included. */
export function flattenOpen(nodes: readonly Node[], maxSegMm = 3): Pt[] {
  if (!nodes.length) return [];
  const out: Pt[] = [{ x: nodes[0]!.x, y: nodes[0]!.y }];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i]!;
    const b = nodes[i + 1]!;
    if (!a.out && !b.in) {
      const n = Math.max(1, Math.min(200, Math.ceil(dist(a, b) / maxSegMm)));
      for (let q = 1; q <= n; q++) out.push(lerp(a, b, q / n));
      continue;
    }
    const c: Cubic = [a, a.out ?? a, b.in ?? b, b];
    const n = Math.max(2, Math.min(64, Math.ceil(arcLength(c) / maxSegMm)));
    for (let k = 1; k <= n; k++) out.push(bez(c, k / n));
  }
  return out;
}

export function polylineLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1]!, pts[i]!);
  return s;
}

/** Point at a fraction of the length of a polyline. */
export function alongPolyline(pts: readonly Pt[], f: number): Pt {
  const L = polylineLength(pts) * Math.min(1, Math.max(0, f));
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1]!, pts[i]!);
    if (s + d >= L) return lerp(pts[i - 1]!, pts[i]!, d ? (L - s) / d : 0);
    s += d;
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
}

/** Polyline → editable nodes (straight runs stay straight, curves are fitted). */
export function nodesFromPolyline(pts: readonly Pt[], tolerance = 0.8, seg = ''): Node[] {
  const clean: Pt[] = [];
  for (const p of pts) if (!clean.length || dist(clean[clean.length - 1]!, p) > 0.05) clean.push(p);
  if (clean.length < 2) return clean.map((p) => node(rp(p), seg));
  const a = clean[0]!;
  const b = clean[clean.length - 1]!;
  const L = dist(a, b);
  const dev = Math.max(
    ...clean.map((p) =>
      L < 1e-9
        ? dist(p, a)
        : Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / L,
    ),
  );
  if (dev <= tolerance) return [node(rp(a), seg), node(rp(b), seg)];
  const curves = fitCurve(clean, tolerance);
  const out: Node[] = [node(rp(curves[0]![0]), seg, { out: rp(curves[0]![1]) })];
  curves.forEach((c, i) => {
    const last = i === curves.length - 1;
    out.push(
      node(rp(c[3]), seg, {
        in: rp(c[2]),
        out: last ? null : rp(curves[i + 1]![1]),
        smooth: !last,
      }),
    );
  });
  return out;
}

/** Moves the end node of a drawn line onto a point, carrying its handle. */
function pinEnds(stroke: readonly Node[], a: Pt, b: Pt): Node[] {
  const s = stroke.map(clone);
  const shift = (n: Node, p: Pt) => {
    const d = sub(p, n);
    n.x = p.x;
    n.y = p.y;
    if (n.in) n.in = add(n.in, d);
    if (n.out) n.out = add(n.out, d);
  };
  shift(s[0]!, a);
  shift(s[s.length - 1]!, b);
  return s;
}

function reversed(stroke: readonly Node[]): Node[] {
  return [...stroke].reverse().map((n) => ({ ...clone(n), in: n.out, out: n.in }));
}

/** Reverses a closed path, keeping each segment's seam name. */
export function reversePath(path: readonly Node[]): Node[] {
  const n = path.length;
  return path.map((_, j) => {
    const o = path[(n - j) % n]!;
    const segFrom = path[(n - j - 1 + n) % n]!;
    return { ...clone(o), in: o.out, out: o.in, seg: segFrom.seg };
  });
}

// ── locating a point on the outline ─────────────────────────────────────────

export interface PathLoc {
  seg: number;
  t: number;
}

const atNode = (path: readonly Node[], l: PathLoc): number | null =>
  l.t < 1e-4 ? l.seg : l.t > 1 - 1e-4 ? (l.seg + 1) % path.length : null;

/** Inserts nodes at two outline locations; returns their indices (no node is duplicated). */
export function insertTwo(
  path: readonly Node[],
  a: PathLoc,
  b: PathLoc,
): { path: Node[]; ia: number; ib: number } | null {
  const later = (x: PathLoc, y: PathLoc) => x.seg > y.seg || (x.seg === y.seg && x.t > y.t);
  const aFirst = !later(a, b);
  const lo = aFirst ? a : b;
  const hi = aFirst ? b : a;
  let p = path.map(clone);
  let iHi = atNode(p, hi);
  let hiInserted = false;
  if (iHi === null) {
    p = insertNode(p, hi.seg, hi.t);
    iHi = hi.seg + 1;
    hiInserted = true;
  }
  let loT = lo.t;
  if (hiInserted && lo.seg === hi.seg) loT = hi.t > 1e-9 ? lo.t / hi.t : 0;
  let iLo = atNode(p, { seg: lo.seg, t: loT });
  if (iLo === null) {
    p = insertNode(p, lo.seg, loT);
    iLo = lo.seg + 1;
    if (iHi >= iLo) iHi += 1;
  }
  if (iLo === iHi) return null;
  return aFirst ? { path: p, ia: iLo, ib: iHi } : { path: p, ia: iHi, ib: iLo };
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

/**
 * The two closed outlines made by a line from outline point A to outline point B: X = the outline
 * from A to B then back along the line; Y = the outline from B to A then along the line.
 */
function bothSides(
  path: readonly Node[],
  a: PathLoc,
  b: PathLoc,
  stroke: readonly Node[],
  seamName: string,
): { x: Node[]; y: Node[] } | null {
  const ins = insertTwo(path, a, b);
  if (!ins) return null;
  const { path: p, ia, ib } = ins;
  const s = pinEnds(stroke, p[ia]!, p[ib]!);
  const inner = s.slice(1, -1);
  // X: A … B (outline), then the line back from B to A.
  const arc1 = run(p, ia, ib);
  const last1 = arc1[arc1.length - 1]!;
  last1.out = s[s.length - 1]!.in;
  last1.seg = seamName;
  last1.smooth = false;
  arc1[0]!.in = s[0]!.out;
  arc1[0]!.smooth = false;
  const x = [...arc1, ...reversed(inner).map((n) => ({ ...n, seg: seamName }))];
  // Y: B … A (outline), then the line from A to B.
  const arc2 = run(p, ib, ia);
  const last2 = arc2[arc2.length - 1]!;
  last2.out = s[0]!.out;
  last2.seg = seamName;
  last2.smooth = false;
  arc2[0]!.in = s[s.length - 1]!.in;
  arc2[0]!.smooth = false;
  const y = [...arc2, ...inner.map((n) => ({ ...clone(n), seg: seamName }))];
  if (x.length < 3 && !x.some((n) => n.out || n.in)) return null;
  if (y.length < 3 && !y.some((n) => n.out || n.in)) return null;
  return { x: ensureThree(x), y: ensureThree(y) };
}

/** A path needs 3 nodes; a two-node loop (a curve and a line) gets a midpoint on its curve. */
function ensureThree(path: Node[]): Node[] {
  if (path.length >= 3) return path;
  for (let i = 0; i < path.length; i++) if (segCubic(path, i)) return insertNode(path, i, 0.5);
  return insertNode(path, 0, 0.5);
}

const area = (path: readonly Node[]) => polygonArea(flattenPath(path).outline);

/** Locates where a drawn line starts and ends on the outline (piece coordinates). */
export function strokeEnds(
  piece: Pick<Piece, 'outline' | 'edges' | 'path'>,
  stroke: readonly Node[],
): { a: PathLoc & { d: number; point: Pt }; b: PathLoc & { d: number; point: Pt } } {
  const path = ensurePath(piece);
  const first = stroke[0]!;
  const last = stroke[stroke.length - 1]!;
  return { a: nearestOnPath(path, first), b: nearestOnPath(path, last) };
}

// ── cut along a line ────────────────────────────────────────────────────────

export interface SplitOptions {
  /** Name of the new seam on both pieces (e.g. `style_seam_1`). */
  seamName: string;
  /** Id for the new (smaller) piece. */
  newPieceId: string;
  /** Name of the new piece (default: from its position, e.g. "Bodice front — top"). */
  newName?: string;
  /** Gap left between the two pieces on the canvas (mm). */
  gapMm?: number;
}

export interface SplitResult {
  /** The bigger part: keeps the piece id, name and draft. */
  kept: Piece;
  /** The smaller part: a new piece drawn by hand. */
  added: Piece;
  seamLengthMm: number;
}

/** Name for the part of a piece that was cut off, from where it sits. */
export function partName(
  base: string,
  part: { cx: number; cy: number },
  whole: { cx: number; cy: number; width: number; height: number },
): string {
  const dx = (part.cx - whole.cx) / Math.max(1, whole.width);
  const dy = (part.cy - whole.cy) / Math.max(1, whole.height);
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? `${base} yoke` : `${base} lower panel`;
  return `${base} side panel`;
}

/**
 * Cuts a piece in two along a drawn line from one seam to another (a yoke from a bodice, a panel
 * from a leg). Both parts get the new seam (default seam allowance) and a matching notch at its
 * middle; notches, markings, grain and fold go to the part they are on.
 */
export function splitPiece(
  piece: Piece,
  stroke: readonly Node[],
  opts: SplitOptions,
): SplitResult | null {
  if (stroke.length < 2) return null;
  const path = ensurePath(piece);
  const { a, b } = strokeEnds(piece, stroke);
  const sides = bothSides(path, a, b, stroke, opts.seamName);
  if (!sides) return null;
  const ax = Math.abs(area(sides.x));
  const ay = Math.abs(area(sides.y));
  if (Math.min(ax, ay) < 25) return null; // under 5 × 5 mm: not a real piece
  const [big, small] = ax >= ay ? [sides.x, sides.y] : [sides.y, sides.x];
  const line = flattenOpen(pinEnds(stroke, a.point, b.point));
  const notch = rp(alongPolyline(line, 0.5));
  const bigFlat = flattenPath(big).outline;
  const smallFlat = flattenPath(small).outline;
  const onSmall = (p: Pt) => pointInPolygon(p, smallFlat) && !pointInPolygon(p, bigFlat);
  const whole = pieceBounds(piece);
  const smallBox = pieceBounds({ outline: smallFlat });
  const name = opts.newName ?? partName(piece.name, smallBox, whole);
  const markings = piece.markings ?? [];
  const share = (forSmall: boolean, pathNodes: Node[], flat: Pt[], base: Piece): Piece => {
    const next = withPath(base, pathNodes);
    const own = (p: Pt) => (forSmall ? onSmall(p) : !onSmall(p));
    const ms = markings.filter((m) =>
      own(polygonCentroid(m.points.length > 2 ? m.points : [...m.points])),
    );
    return {
      ...next,
      notches: [...piece.notches.filter(own), notch],
      markings: ms.length ? ms : undefined,
      grainline: grainFor(piece, flat, forSmall ? onSmall : (p) => !onSmall(p)),
      foldLine: foldFor(piece, flat),
    };
  };
  const kept = share(false, big, bigFlat, piece);
  const gap = opts.gapMm ?? 30;
  const dir = norm(sub({ x: smallBox.cx, y: smallBox.cy }, { x: whole.cx, y: whole.cy }));
  const canvas = piece.canvas ?? { x: 0, y: 0 };
  const added: Piece = {
    ...share(true, small, smallFlat, piece),
    pieceId: opts.newPieceId,
    name,
    draft: null,
    replaces: undefined,
    canvas: { x: r2(canvas.x + dir.x * gap), y: r2(canvas.y + dir.y * gap) },
  };
  const from = piece.partOf ?? piece.draft?.template;
  if (from) added.partOf = from;
  else delete added.partOf;
  if (!kept.markings) delete kept.markings;
  if (!added.markings) delete added.markings;
  delete added.replaces;
  return { kept, added, seamLengthMm: r2(polylineLength(line)) };
}

/** The grainline for one part: the original where it lies, else a parallel one through the part. */
function grainFor(piece: Piece, flat: Pt[], own: (p: Pt) => boolean) {
  const g = piece.grainline;
  if (!g) return null;
  const mid = lerp(g.from, g.to, 0.5);
  if (own(mid) && pointInPolygon(mid, flat)) return g;
  const c = polygonCentroid(flat);
  const d = norm(sub(g.to, g.from));
  const box = pieceBounds({ outline: flat });
  const extent = Math.abs(d.x) * box.width + Math.abs(d.y) * box.height;
  const half = Math.max(10, Math.min(dist(g.from, g.to), extent * 0.6) / 2);
  return { from: rp(sub(c, mul(d, half))), to: rp(add(c, mul(d, half))) };
}

/** The part of the fold line that is still on this part's outline (or none). */
function foldFor(piece: Piece, flat: Pt[]) {
  const f = piece.foldLine;
  if (!f) return null;
  const d = norm(sub(f.to, f.from));
  const L = dist(f.from, f.to);
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of flat) {
    const t = dot(sub(p, f.from), d);
    const off = Math.abs((p.x - f.from.x) * d.y - (p.y - f.from.y) * d.x);
    // (The outline's centre edge can run a little past the fold line's ends.)
    if (off < 0.6 && t > -15 && t < L + 15) {
      lo = Math.min(lo, Math.max(0, t));
      hi = Math.max(hi, Math.min(L, t));
    }
  }
  if (!(hi - lo > 5)) return null;
  return { from: rp(add(f.from, mul(d, lo))), to: rp(add(f.from, mul(d, hi))) };
}

// ── redraw a part of the outline ────────────────────────────────────────────

/**
 * Redraws the part of the outline between where the line starts and ends: a line drawn outside the
 * piece adds an area (extension, flare), a line drawn inside cuts one away (scooped neckline,
 * curved hem). The bigger of the two possible outlines is kept. The redrawn part takes the seam
 * name of the outline it replaces (where both ends are on the same seam).
 */
export function reshapePiece(
  piece: Piece,
  stroke: readonly Node[],
): { piece: Piece; areaChangeMm2: number } | null {
  if (stroke.length < 2) return null;
  const path = ensurePath(piece);
  const { a, b } = strokeEnds(piece, stroke);
  const ea = path[a.seg]?.seg ?? '';
  const eb = path[b.seg]?.seg ?? '';
  const seam = ea === eb ? ea : ea || eb;
  const sides = bothSides(path, a, b, stroke, seam);
  if (!sides) return null;
  const before = Math.abs(area(path));
  const ax = Math.abs(area(sides.x));
  const ay = Math.abs(area(sides.y));
  const keep = ax >= ay ? sides.x : sides.y;
  const next = withPath(piece, keep);
  const flat = next.outline;
  const inside = (p: Pt) => pointInPolygon(p, flat) || nearPolyline(p, flat, 1);
  const ms = (piece.markings ?? []).filter((m) => m.points.every(inside));
  return {
    piece: {
      ...next,
      notches: piece.notches.filter((p) => nearPolyline(p, flat, 1.5)),
      ...(piece.markings ? { markings: ms } : {}),
    },
    areaChangeMm2: Math.round(Math.max(ax, ay) - before),
  };
}

function nearPolyline(p: Pt, poly: readonly Pt[], tol: number): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ab = sub(b, a);
    const L2 = dot(ab, ab) || 1;
    const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / L2));
    if (dist(lerp(a, b, t), p) <= tol) return true;
  }
  return false;
}

// ── join two pieces ─────────────────────────────────────────────────────────

export interface JoinCandidate {
  edgeA: string;
  edgeB: string;
  lengthA: number;
  lengthB: number;
  /** Lower is better. */
  score: number;
}

/**
 * Seams along which two pieces could be joined, best first: seams with the same new-seam name (a
 * piece cut in two) first, then seams of about the same length.
 */
export function joinCandidates(a: Piece, b: Piece): JoinCandidate[] {
  const pa = ensurePath(a);
  const pb = ensurePath(b);
  const names = (p: Node[]) => [...new Set(p.map((n) => n.seg).filter(Boolean))];
  const out: JoinCandidate[] = [];
  for (const ea of names(pa))
    for (const eb of names(pb)) {
      const la = pathEdgeLength(pa, ea);
      const lb = pathEdgeLength(pb, eb);
      if (la < 5 || lb < 5) continue;
      const diff = Math.abs(la - lb) / Math.max(la, lb);
      if (diff > 0.15 && !(ea === eb && ea.startsWith('style_seam'))) continue;
      const same = ea === eb ? (ea.startsWith('style_seam') ? -10 : -0.05) : 0;
      out.push({ edgeA: ea, edgeB: eb, lengthA: r2(la), lengthB: r2(lb), score: diff + same });
    }
  out.sort((x, y) => x.score - y.score);
  // Only the seams that fit about as well as the best one (a cut seam leaves no doubt).
  const best = out[0]?.score ?? 0;
  return out.filter((c) => c.score <= (best < -1 ? best : best + 0.04)).slice(0, 3);
}

type Xf = (p: Pt) => Pt;
const xfNode = (n: Node, f: Xf): Node => ({
  ...n,
  ...rp(f(n)),
  in: n.in ? rp(f(n.in)) : null,
  out: n.out ? rp(f(n.out)) : null,
});

function edgeEnds(path: readonly Node[], name: string): { s: number; e: number } | null {
  const segs = edgeSegments(path, name);
  if (!segs.length) return null;
  return { s: segs[0]!, e: (segs[segs.length - 1]! + 1) % path.length };
}

export interface JoinResult {
  piece: Piece;
  /** The piece that was absorbed (remove it). */
  removedId: string;
  lengthDiffMm: number;
}

/**
 * Joins piece B onto piece A along a seam of each (a yoke back into the bodice): B is turned and
 * moved so its seam lies on A's, the seam disappears and the outlines become one. The bigger of
 * the two keeps its id, name and grain, and remembers the drafted pieces it replaces.
 */
export function joinPieces(a: Piece, b: Piece, edgeA: string, edgeB: string): JoinResult | null {
  // The bigger piece stays (its id, name, grain and draft); the smaller one is joined onto it.
  if (Math.abs(polygonArea(b.outline)) > Math.abs(polygonArea(a.outline)) * 1.0001)
    return joinPieces(b, a, edgeB, edgeA);
  let pa = ensurePath(a);
  let pb = ensurePath(b);
  if (Math.sign(area(pa)) !== Math.sign(area(pb))) pb = reversePath(pb);
  const ea = edgeEnds(pa, edgeA);
  let eb = edgeEnds(pb, edgeB);
  if (!ea || !eb) return null;
  const A0 = pa[ea.s]!;
  const A1 = pa[ea.e]!;
  const fit = (path: Node[], e: { s: number; e: number }, mirror: boolean): Xf => {
    // B's seam runs the other way: its start goes to A's end.
    const B0 = path[e.s]!;
    const B1 = path[e.e]!;
    const ang = Math.atan2(A0.y - A1.y, A0.x - A1.x) - Math.atan2(B1.y - B0.y, B1.x - B0.x);
    const mb = lerp(B0, B1, 0.5);
    const ma = lerp(A0, A1, 0.5);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const rot: Xf = (p) => {
      const q = sub(p, mb);
      return add(ma, { x: q.x * c - q.y * s, y: q.x * s + q.y * c });
    };
    if (!mirror) return rot;
    const d = norm(sub(A1, A0));
    return (p) => {
      const q = sub(rot(p), ma);
      const along = dot(q, d);
      return add(ma, sub(mul(d, 2 * along), q));
    };
  };
  const side = (p: Pt) => (A1.x - A0.x) * (p.y - A0.y) - (A1.y - A0.y) * (p.x - A0.x);
  const ca = polygonCentroid(flattenPath(pa).outline);
  let f = fit(pb, eb, false);
  let moved = pb.map((n) => xfNode(n, f));
  const cb = polygonCentroid(flattenPath(moved).outline);
  if (Math.sign(side(cb)) === Math.sign(side(ca))) {
    // B is the mirror image of what fits: flip it across the seam (and keep the winding).
    f = fit(pb, eb, true);
    moved = reversePath(pb.map((n) => xfNode(n, f)));
    eb = edgeEnds(moved, edgeB);
    if (!eb) return null;
  }
  // Average the seam ends so the outline closes exactly.
  const bS = moved[eb.s]!;
  const bE = moved[eb.e]!;
  const j1 = rp(lerp(A1, bS, 0.5));
  const j0 = rp(lerp(A0, bE, 0.5));
  const chainA = run(pa, ea.e, ea.s);
  const chainB = run(moved, eb.e, eb.s);
  const startA = chainA[0]!;
  const endA = chainA[chainA.length - 1]!;
  const startB = chainB[0]!;
  const endB = chainB[chainB.length - 1]!;
  const shiftTo = (n: Node, p: Pt): Node => {
    const d = sub(p, n);
    return {
      ...n,
      x: p.x,
      y: p.y,
      in: n.in ? rp(add(n.in, d)) : null,
      out: n.out ? rp(add(n.out, d)) : null,
    };
  };
  const m1 = shiftTo(
    { ...startA, in: endB.in ? add(endB.in, sub(A1, bS)) : null, smooth: false },
    j1,
  );
  const m0 = shiftTo(
    {
      ...endA,
      out: startB.out ? add(startB.out, sub(A0, bE)) : null,
      seg: startB.seg,
      smooth: false,
    },
    j0,
  );
  const merged = [m1, ...chainA.slice(1, -1), m0, ...chainB.slice(1, -1)];
  if (merged.length < 3) return null;
  const seamLine = flattenOpen(
    edgeSegments(pa, edgeA)
      .map((i) => pa[i]!)
      .concat([pa[ea.e]!]),
  );
  const offSeam = (p: Pt) => !nearPolyline(p, seamLine, 1.5);
  pa = merged;
  const next = withPath(a, pa);
  const replaces = [
    ...new Set([
      ...(a.replaces ?? []),
      ...(b.replaces ?? []),
      ...(b.draft?.template ? [b.draft.template] : []),
    ]),
  ].slice(0, 20);
  const markings = [
    ...(a.markings ?? []),
    ...(b.markings ?? []).map((m) => ({ ...m, points: m.points.map((p) => rp(f(p))) })),
  ].slice(0, 80);
  return {
    piece: {
      ...next,
      notches: [
        ...a.notches.filter(offSeam),
        ...b.notches.map((p) => rp(f(p))).filter(offSeam),
      ].slice(0, 60),
      ...(markings.length ? { markings } : {}),
      ...(replaces.length ? { replaces } : {}),
    },
    removedId: b.pieceId,
    lengthDiffMm: r2(
      Math.abs(pathEdgeLength(ensurePath(a), edgeA) - pathEdgeLength(ensurePath(b), edgeB)),
    ),
  };
}

// ── new piece · marking · parallel line ─────────────────────────────────────

/** A closed drawn shape → a new pattern piece (patch pocket, appliqué, extra panel). */
export function pieceFromShape(
  shape: readonly Node[],
  opts: {
    pieceId: string;
    componentId: string;
    name: string;
    seamAllowanceMm?: number;
    canvas?: Pt;
    fabricRole?: string;
  },
): Piece {
  let path = shape.map((n, i) => ({
    ...clone(n),
    seg: shape.length === 4 && !n.out ? ['top', 'right', 'bottom', 'left'][i]! : `edge_${i + 1}`,
  }));
  if (polygonArea(flattenPath(path).outline) < 0) path = reversePath(path);
  const flat = flattenPath(path);
  const box = pieceBounds(flat);
  const base: Piece = {
    pieceId: opts.pieceId,
    componentId: opts.componentId,
    name: opts.name,
    outline: flat.outline,
    seamAllowanceMm: opts.seamAllowanceMm ?? 10,
    grainline: {
      from: rp({ x: box.cx, y: box.y + box.height * 0.2 }),
      to: rp({ x: box.cx, y: box.y + box.height * 0.8 }),
    },
    foldLine: null,
    notches: [],
    cutQuantity: 1,
    mirrored: false,
    fabricRole: opts.fabricRole ?? 'main',
    source: 'user',
    status: 'needs_review',
    draft: null,
    notes: [],
    ...(opts.canvas ? { canvas: opts.canvas } : {}),
  };
  return withPath(base, path);
}

/** Keeps a drawn line (or shape) as a marking on the piece: style line, pocket position… */
export function addMarking(
  piece: Piece,
  stroke: readonly Node[],
  kind: 'line' | 'placement' | 'fold' | 'pleat' | 'gather',
  label: string | null,
  closed = false,
): Piece {
  let pts = closed
    ? flattenPath(stroke.length >= 3 ? [...stroke] : [...stroke]).outline
    : flattenOpen(stroke, 4);
  if (closed && pts.length) pts = [...pts, pts[0]!];
  if (pts.length > 80) {
    const step = (pts.length - 1) / 79;
    pts = Array.from({ length: 80 }, (_, i) => pts[Math.round(i * step)]!);
  }
  return {
    ...piece,
    source: 'user',
    status: 'needs_review',
    markings: [...(piece.markings ?? []), { kind, points: pts.map(rp), label }].slice(-80),
  };
}

/**
 * A line at a set distance inside a seam (facing edge, topstitching, hem line), running from
 * outline to outline. `distanceMm` > 0 is measured into the piece.
 */
export function parallelLine(piece: Piece, edge: string, distanceMm: number): Node[] | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length || !(distanceMm > 0)) return null;
  const pts: Pt[] = [];
  for (const i of segs) {
    const L = segLength(path, i);
    const n = Math.max(2, Math.ceil(L / 3));
    for (let k = pts.length ? 1 : 0; k <= n; k++) pts.push(segPoint(path, i, k / n));
  }
  const flat = flattenPath(path).outline;
  const offset = (sign: number) =>
    pts.map((p, k) => {
      const a = pts[Math.max(0, k - 1)]!;
      const b = pts[Math.min(pts.length - 1, k + 1)]!;
      const t = norm(sub(b, a));
      return add(p, mul({ x: -t.y, y: t.x }, sign * distanceMm));
    });
  let line = offset(1);
  const mid = line[Math.floor(line.length / 2)]!;
  if (!pointInPolygon(mid, flat)) line = offset(-1);
  const fitted = fitToOutline(line, flat);
  return fitted ? nodesFromPolyline(fitted, 0.4) : null;
}

/**
 * Makes a drawn line run exactly from outline to outline: ends inside the piece are extended along
 * the line's direction, ends outside are trimmed back to the outline.
 */
export function fitToOutline(
  line: readonly Pt[],
  poly: readonly Pt[],
  maxExtendMm = 400,
): Pt[] | null {
  if (line.length < 2) return null;
  const pts = [...line];
  const hit = (p: Pt, q: Pt): { t: number; point: Pt } | null => {
    let best: { t: number; point: Pt } | null = null;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const r = sub(q, p);
      const s = sub(b, a);
      const den = r.x * s.y - r.y * s.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * s.y - (a.y - p.y) * s.x) / den;
      const u = ((a.x - p.x) * r.y - (a.y - p.y) * r.x) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (!best || t < best.t))
        best = { t, point: lerp(p, q, t) };
    }
    return best;
  };
  const fixStart = (ps: Pt[]): Pt[] | null => {
    if (pointInPolygon(ps[0]!, poly)) {
      const d = norm(sub(ps[0]!, ps[Math.min(3, ps.length - 1)]!));
      const h = hit(ps[0]!, add(ps[0]!, mul(d, maxExtendMm)));
      return h ? [h.point, ...ps] : null;
    }
    for (let i = 0; i < ps.length - 1; i++) {
      const h = hit(ps[i]!, ps[i + 1]!);
      if (h) return [h.point, ...ps.slice(i + 1)];
    }
    return null;
  };
  const a = fixStart(pts);
  if (!a) return null;
  const b = fixStart([...a].reverse());
  if (!b) return null;
  return b.reverse();
}

/** Next free `style_seam_N` name across pieces. */
export function nextSeamName(pieces: readonly Pick<Piece, 'path' | 'edges'>[]): string {
  let max = 0;
  for (const p of pieces)
    for (const e of p.edges ?? []) {
      const m = /^style_seam_(\d+)$/.exec(e.name);
      if (m) max = Math.max(max, Number(m[1]));
    }
  return `style_seam_${max + 1}`;
}

/**
 * A facing (ADR-068): the part of the piece between a seam and a line drawn parallel to it, as a
 * new piece; the original piece is unchanged.
 */
export function facingPiece(
  piece: Piece,
  stroke: readonly Node[],
  edge: string,
  opts: { newPieceId: string; name?: string },
): Piece | null {
  const split = splitPiece(piece, stroke, { seamName: 'facing_edge', newPieceId: opts.newPieceId });
  if (!split) return null;
  const hasEdge = (p: Piece) => (p.path ?? []).some((n) => n.seg === edge);
  const part = hasEdge(split.added) || !hasEdge(split.kept) ? split.added : split.kept;
  const { partOf: _partOf, ...rest } = part;
  return {
    ...rest,
    pieceId: opts.newPieceId,
    name: opts.name ?? `${piece.name} — ${edge.replaceAll('_', ' ')} facing`,
    draft: null,
    notches: part.notches,
    fabricRole: piece.fabricRole,
    cutQuantity: piece.cutQuantity,
  };
}

/** Cuts the ends of a line that lie outside a polygon back to where the line crosses it. */
export function trimToOutline(
  line: readonly Pt[],
  poly: readonly Pt[],
  start: boolean,
  end: boolean,
): Pt[] | null {
  const cross = (p: Pt, q: Pt): Pt | null => {
    let best: { t: number; point: Pt } | null = null;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const r = sub(q, p);
      const s = sub(b, a);
      const den = r.x * s.y - r.y * s.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * s.y - (a.y - p.y) * s.x) / den;
      const u = ((a.x - p.x) * r.y - (a.y - p.y) * r.x) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (!best || t < best.t))
        best = { t, point: lerp(p, q, t) };
    }
    return best?.point ?? null;
  };
  const fromStart = (pts: Pt[]): Pt[] | null => {
    for (let i = 0; i < pts.length - 1; i++) {
      const h = cross(pts[i]!, pts[i + 1]!);
      if (h) return [h, ...pts.slice(i + 1)];
    }
    return null;
  };
  let pts: Pt[] | null = [...line];
  if (start) pts = fromStart(pts);
  if (pts && end) pts = fromStart([...pts].reverse())?.reverse() ?? null;
  return pts;
}

/** A name no other piece has ("Back yoke" taken → "Back upper panel" → "Back upper panel 2"). */
export function uniqueName(name: string, pieces: readonly { name: string }[]): string {
  const taken = new Set(pieces.map((p) => p.name.toLowerCase()));
  const tries = [name, name.replace(/ yoke$/, ' upper panel')];
  for (const t of tries) if (!taken.has(t.toLowerCase())) return t;
  const base = tries[tries.length - 1]!;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  return base;
}
