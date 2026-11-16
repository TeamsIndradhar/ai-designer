/** Small geometry helpers for the flat engine (ADR-065). Millimetres, x right, y down. */

export type Pt = { x: number; y: number };
export type Warp = (p: Pt) => Pt;

export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const len = (a: Pt): number => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a: Pt): Pt => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const mirrorX = (p: Pt): Pt => ({ x: -p.x, y: p.y });
export const compose =
  (...ws: Warp[]): Warp =>
  (p) =>
    ws.reduce((q, w) => w(q), p);

/** Length of an open polyline. */
export function polyLength(pts: readonly Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1]!, pts[i]!);
  return l;
}

/** Keep the part of a closed polygon on the side `x >= at` (Sutherland–Hodgman, one plane). */
export function clipX(poly: readonly Pt[], at: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ain = a.x >= at;
    const bin = b.x >= at;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (at - a.x) / (b.x - a.x);
      out.push({ x: at, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** Horizontal extent of a set of polygons at height y (min/max x of the crossings). */
export function spanAt(
  polys: readonly (readonly Pt[])[],
  y: number,
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const poly of polys)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) {
        if (a.y === y) {
          min = Math.min(min, a.x);
          max = Math.max(max, a.x);
        }
        continue;
      }
      const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
  return Number.isFinite(min) ? { min, max } : null;
}

export function boundsOf(polys: readonly (readonly Pt[])[]): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const poly of polys)
    for (const p of poly) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Distance from p to segment ab. */
export function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return dist(p, add(a, mul(ab, t)));
}

export function distToPoly(p: Pt, poly: readonly Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++)
    d = Math.min(d, distToSeg(p, poly[i]!, poly[(i + 1) % poly.length]!));
  return d;
}

/** First crossing of the ray p + t·dir (t > 0.5 mm) with a closed polygon. */
export function rayHit(p: Pt, dir: Pt, poly: readonly Pt[]): Pt | null {
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const e = sub(b, a);
    const den = dir.x * e.y - dir.y * e.x;
    if (Math.abs(den) < 1e-9) continue;
    const w = sub(a, p);
    const t = (w.x * e.y - w.y * e.x) / den;
    const u = (w.x * dir.y - w.y * dir.x) / den;
    if (t > 0.5 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best === null ? null : add(p, mul(dir, best));
}

/** Keep the part of a closed polygon on one side of the line a→b (side = sign of the cross product). */
export function clipSide(poly: readonly Pt[], a: Pt, b: Pt, side: number): Pt[] {
  const f = (p: Pt) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) * side;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) out.push(p);
    if (fp >= 0 !== fq >= 0) out.push(add(p, mul(sub(q, p), fp / (fp - fq))));
  }
  return out;
}

/** p mirrored across the line through a and b. */
export function reflect(p: Pt, a: Pt, b: Pt): Pt {
  const d = norm(sub(b, a));
  const v = sub(p, a);
  const k = dot(v, d);
  return { x: a.x + 2 * d.x * k - v.x, y: a.y + 2 * d.y * k - v.y };
}

/** Which side of the line a→b a point is on (+1 / −1 / 0). */
export const sideOfLine = (p: Pt, a: Pt, b: Pt): number =>
  Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
