/**
 * Point pencil shape fitting (owner request R6, ADR-095). The designer clicks the points a line
 * must pass through; this works out the shape they describe — not straight lines between them.
 *
 * Every point is read as a **corner** (a sharp change of direction: more than 35°, and clearly
 * sharper than its neighbours, or more than 100°) or **smooth**. Between corners the points are a
 * straight line when they lie on one, a circular arc when they lie on a circle, otherwise a smooth
 * centripetal Catmull-Rom curve (no loops or cusps). The result is named after the common garment
 * shapes it matches — V, U / scoop, S-curve, arc. Pure.
 */

export type FitPt = { x: number; y: number };
export type FitMode = 'fitted' | 'lines' | 'smooth';
export type FitShape = 'V' | 'U' | 'S' | 'arc' | 'straight' | 'curve' | 'mixed' | 'point';

export interface FitResult {
  /** The drawn line, densely sampled (mm). */
  points: FitPt[];
  /** Indices of the anchors read (or set) as corners. */
  corners: number[];
  shape: FitShape;
}

export const FIT_SHAPE_LABELS: Record<FitShape, string> = {
  V: 'V shape',
  U: 'U / scoop',
  S: 'S-curve',
  arc: 'Arc',
  straight: 'Straight lines',
  curve: 'Smooth curve',
  mixed: 'Lines and curves',
  point: 'One point',
};

/** Corner: a turn of more than this (degrees)… */
export const CORNER_DEG = 35;
/** …that is at least this many times sharper than the turns next to it, or more than ALWAYS_DEG. */
const SHARPER = 2;
const ALWAYS_DEG = 100;

const r1 = (n: number) => Math.round(n * 10) / 10;
const dist = (a: FitPt, b: FitPt) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (r: number) => (r * 180) / Math.PI;

/** Signed turn at b (degrees, −180…180) going a → b → c. */
function turn(a: FitPt, b: FitPt, c: FitPt): number {
  const a1 = Math.atan2(b.y - a.y, b.x - a.x);
  const a2 = Math.atan2(c.y - b.y, c.x - b.x);
  let d = deg(a2 - a1);
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function dedupe(pts: readonly FitPt[], closed: boolean): FitPt[] {
  const out: FitPt[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1]!, p) > 0.3) out.push(p);
  if (closed && out.length > 2 && dist(out[0]!, out[out.length - 1]!) <= 0.3) out.pop();
  return out;
}

/** The turn at every anchor (0 at the ends of an open line). */
export function turns(anchors: readonly FitPt[], closed: boolean): number[] {
  const n = anchors.length;
  return anchors.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return 0;
    return turn(anchors[(i - 1 + n) % n]!, p, anchors[(i + 1) % n]!);
  });
}

/** The anchors read as corners (see module comment). */
export function autoCorners(anchors: readonly FitPt[], closed: boolean): number[] {
  const n = anchors.length;
  if (n < 3) return [];
  const t = turns(anchors, closed).map(Math.abs);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    const prev = closed || i > 1 ? t[(i - 1 + n) % n]! : 0;
    const next = closed || i < n - 2 ? t[(i + 1) % n]! : 0;
    if (t[i]! >= ALWAYS_DEG || (t[i]! > CORNER_DEG && t[i]! > SHARPER * Math.max(prev, next)))
      out.push(i);
  }
  return out;
}

/** Largest distance of the points from the chord first → last (mm). */
function deviation(pts: readonly FitPt[]): number {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const L = dist(a, b);
  if (L < 1e-6) return Math.max(...pts.map((p) => dist(p, a)));
  return Math.max(
    ...pts.map((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L),
  );
}

const isStraight = (pts: readonly FitPt[]) =>
  pts.length <= 2 || deviation(pts) <= Math.max(1, 0.03 * dist(pts[0]!, pts[pts.length - 1]!));

/** Least-squares circle (Kåsa); null when the points are (nearly) on a line. */
function circleFit(pts: readonly FitPt[]): { cx: number; cy: number; r: number } | null {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const b1 = 0.5 * (suuu + suvv);
  const b2 = 0.5 * (svvv + svuu);
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (suu * b2 - suv * b1) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  return { cx: uc + mx, cy: vc + my, r };
}

/** A circular arc through the run when its points lie on a circle (within 0.6% of the chord). */
function arcThrough(pts: readonly FitPt[]): FitPt[] | null {
  if (pts.length < 3) return null;
  const t = turns(pts, false).slice(1, -1);
  if (!(t.every((x) => x > 0) || t.every((x) => x < 0))) return null;
  const c = circleFit(pts);
  if (!c) return null;
  const chord = dist(pts[0]!, pts[pts.length - 1]!);
  const worst = Math.max(...pts.map((p) => Math.abs(dist(p, { x: c.cx, y: c.cy }) - c.r)));
  // Only when it still passes (almost) through every clicked point.
  if (worst > Math.max(0.5, 0.006 * chord) || c.r > 20 * chord) return null;
  const ang = (p: FitPt) => Math.atan2(p.y - c.cy, p.x - c.cx);
  // Walk in the direction the points go round (sum of the angle steps).
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    let d = ang(pts[i]!) - ang(pts[i - 1]!);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    total += d;
  }
  const a0 = ang(pts[0]!);
  const steps = Math.max(4, Math.ceil(Math.abs(deg(total)) / 6));
  const out: FitPt[] = [];
  for (let k = 0; k <= steps; k++) {
    const a = a0 + (total * k) / steps;
    out.push({ x: c.cx + c.r * Math.cos(a), y: c.cy + c.r * Math.sin(a) });
  }
  // End exactly on the clicked points.
  out[0] = pts[0]!;
  out[out.length - 1] = pts[pts.length - 1]!;
  return out;
}

/**
 * Centripetal Catmull-Rom through the points (Barry–Goldman), `per` samples per span. With
 * `closed`, the curve runs back to the first point.
 */
export function catmullRom(pts: readonly FitPt[], closed: boolean, per = 12): FitPt[] {
  const n = pts.length;
  if (n < 3 && !closed) return [...pts];
  const at = (i: number): FitPt => {
    if (closed) return pts[((i % n) + n) % n]!;
    if (i < 0) return { x: 2 * pts[0]!.x - pts[1]!.x, y: 2 * pts[0]!.y - pts[1]!.y };
    if (i >= n)
      return { x: 2 * pts[n - 1]!.x - pts[n - 2]!.x, y: 2 * pts[n - 1]!.y - pts[n - 2]!.y };
    return pts[i]!;
  };
  const out: FitPt[] = [];
  const spans = closed ? n : n - 1;
  const knot = (a: FitPt, b: FitPt) => Math.max(1e-4, Math.sqrt(dist(a, b)));
  for (let i = 0; i < spans; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const t0 = 0;
    const t1 = t0 + knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const lerp = (a: FitPt, b: FitPt, ta: number, tb: number, t: number): FitPt => {
      const w = (t - ta) / (tb - ta);
      return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
    };
    for (let k = 0; k < per; k++) {
      const t = t1 + ((t2 - t1) * k) / per;
      const a1 = lerp(p0, p1, t0, t1, t);
      const a2 = lerp(p1, p2, t1, t2, t);
      const a3 = lerp(p2, p3, t2, t3, t);
      const b1 = lerp(a1, a2, t0, t2, t);
      const b2 = lerp(a2, a3, t1, t3, t);
      out.push(lerp(b1, b2, t1, t2, t));
    }
  }
  out.push(closed ? pts[0]! : pts[n - 1]!);
  return out;
}

function runShape(run: readonly FitPt[]): { pts: FitPt[]; kind: 'line' | 'arc' | 'curve' } {
  if (isStraight(run)) return { pts: [run[0]!, run[run.length - 1]!], kind: 'line' };
  const arc = arcThrough(run);
  if (arc) return { pts: arc, kind: 'arc' };
  return { pts: catmullRom(run, false), kind: 'curve' };
}

/**
 * The shape through the anchors. `mode`: `fitted` (corners and runs as above), `lines` (straight
 * between every point) or `smooth` (one smooth curve through all). `corners` overrides the
 * automatic reading (the designer toggled points).
 */
export function fitPoints(
  input: readonly FitPt[],
  opts: { closed?: boolean; mode?: FitMode; corners?: readonly number[] | null } = {},
): FitResult {
  const closed = !!opts.closed;
  const anchors = dedupe(input, closed);
  const n = anchors.length;
  const mode = opts.mode ?? 'fitted';
  const round = (pts: readonly FitPt[]) => pts.map((p) => ({ x: r1(p.x), y: r1(p.y) }));
  if (n === 0) return { points: [], corners: [], shape: 'point' };
  if (n === 1) return { points: round(anchors), corners: [], shape: 'point' };
  if (mode === 'lines' || n === 2) {
    const pts = closed ? [...anchors, anchors[0]!] : anchors;
    return {
      points: round(pts),
      corners: anchors.map((_, i) => i).filter((i) => closed || (i > 0 && i < n - 1)),
      shape: 'straight',
    };
  }
  if (mode === 'smooth') {
    return { points: round(catmullRom(anchors, closed)), corners: [], shape: 'curve' };
  }
  const corners = [
    ...new Set((opts.corners ?? autoCorners(anchors, closed)).filter((i) => i >= 0 && i < n)),
  ].sort((a, b) => a - b);
  if (closed && !corners.length)
    return { points: round(catmullRom(anchors, true)), corners, shape: 'curve' };

  // Runs between corners (an open line also breaks at its ends).
  const breaks = closed ? corners : [...new Set([0, ...corners, n - 1])].sort((a, b) => a - b);
  const runs: FitPt[][] = [];
  for (let k = 0; k < breaks.length - (closed ? 0 : 1); k++) {
    const from = breaks[k]!;
    const to = closed ? breaks[(k + 1) % breaks.length]! : breaks[k + 1]!;
    const run: FitPt[] = [];
    for (let i = from; ; i = (i + 1) % n) {
      run.push(anchors[i]!);
      if (i === to && run.length > 1) break;
      if (run.length > n + 1) break;
    }
    runs.push(run);
  }
  const shaped = runs.map(runShape);
  const points: FitPt[] = [];
  for (const s of shaped) for (const p of points.length ? s.pts.slice(1) : s.pts) points.push(p);

  // Name the shape.
  const t = turns(anchors, closed);
  const inner = closed ? t : t.slice(1, -1);
  const total = Math.abs(inner.reduce((s, x) => s + x, 0));
  const signs = inner.filter((x) => Math.abs(x) > 3).map(Math.sign);
  const flips = signs.reduce((c, s, i) => (i && s !== signs[i - 1] ? c + 1 : c), 0);
  let shape: FitShape;
  if (shaped.every((s) => s.kind === 'line'))
    shape = !closed && corners.length === 1 ? 'V' : 'straight';
  else if (corners.length) shape = 'mixed';
  else if (flips === 0) shape = total >= 120 ? 'U' : 'arc';
  else if (flips === 1) shape = 'S';
  else shape = 'curve';
  return { points: round(points), corners, shape };
}
