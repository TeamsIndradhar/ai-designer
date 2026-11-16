import { add, dist, dot, mul, norm, type Pt, sub } from './geometry.js';

/**
 * Details of a garment flat built around the neck (ADR-075): collar stands, collars, hoods. They
 * are not laid flat on the body like the other pieces — a collar rolls over its stand, a hood rises
 * round the head — so they are drawn from their measurements around the neckline of the placed
 * body: stand height, collar width and point length, hood height and depth. Right half only, x ≥ 0
 * (centre line x = 0); the caller mirrors or unfolds.
 */

export interface NeckFrame {
  /** Neck seam of the front (or back) from the centre end to the shoulder (side neck point). */
  n: Pt[];
  /** How far the back neck sits below the side neck point (front view: the back neckline). */
  backDrop: number;
}

const last = <T>(xs: readonly T[]): T => xs[xs.length - 1]!;

/** Normal of the neck curve pointing away from the neck opening (onto the body). */
function outward(f: NeckFrame, i: number): Pt {
  const n = f.n;
  const a = n[Math.max(0, i - 1)]!;
  const b = n[Math.min(n.length - 1, i + 1)]!;
  const t = norm(sub(b, a));
  const cand = { x: -t.y, y: t.x };
  const ref = { x: 0, y: last(n).y };
  return dot(cand, sub(n[i]!, ref)) >= 0 ? cand : { x: t.y, y: -t.x };
}

/** The neck curve moved onto the body by d (each point along its own normal). */
export function offsetNeck(f: NeckFrame, d: number): Pt[] {
  return f.n.map((q, i) => {
    const o = add(q, mul(outward(f, i), d));
    // Points on the centre line stay on it (the shape is unfolded across it).
    return Math.abs(q.x) < 0.6 ? { x: 0, y: q.y + d } : o;
  });
}

const up = (ps: readonly Pt[], h: number) => ps.map((q) => ({ x: q.x, y: q.y - h }));

/** Quadratic curve sampled (centre line end → side), for the back neckline seen from the front. */
function curve(a: Pt, c: Pt, b: Pt, n = 10): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    };
  });
}

/** Back neckline seen through the neck opening: centre back → side neck point. */
export function backNeck(f: NeckFrame, lift = 0): Pt[] {
  const snp = last(f.n);
  const cb = { x: 0, y: snp.y + f.backDrop - lift };
  return curve(cb, { x: snp.x * 0.55, y: cb.y }, { x: snp.x, y: snp.y - lift });
}

/** Band of height h standing on the neck seam (a collar stand or mandarin collar), centre → side. */
export function standBand(f: NeckFrame, h: number): Pt[] {
  const top = up(f.n, h);
  return [...f.n, ...top.reverse()];
}

/** Inside of the collar (or stand) across the back neck, seen above the front neckline. */
export function backBand(f: NeckFrame, h: number): Pt[] {
  return [...backNeck(f, h), ...backNeck(f, 0).reverse()];
}

export type CollarStyle =
  /** Shirt collar on a stand: ends short of the centre, points falling down. */
  | 'shirt'
  /** One-piece collar rolling on the neckline (camp, convertible). */
  | 'roll'
  /** Flat collar lying on the body (Peter Pan): rounded fronts, no roll. */
  | 'flat'
  /** Top collar of a notched lapel: its front runs along the gorge to the notch. */
  | 'notched';

export interface CollarSpec {
  style: CollarStyle;
  /** Height of the collar at the centre back (mm). */
  height: number;
  /** Length of the collar's front edge (collar point / notch). */
  pointLength: number;
  /** Stand under the collar (shirt). */
  stand: number;
  /** Notched collar: the gorge line from the neck to the lapel, flat coordinates. */
  gorge?: [Pt, Pt];
}

export interface CollarDraw {
  /** Roll of the collar (or stand) seen across the back neck. */
  back: Pt[] | null;
  /** One side of the collar, from the side neck point round to the front. */
  wing: Pt[];
}

/** One side of a collar around the neck (front view). */
export function collarFront(f: NeckFrame, c: CollarSpec): CollarDraw {
  const snp = last(f.n);
  const roll =
    c.style === 'flat'
      ? 0
      : c.style === 'shirt'
        ? c.stand
        : c.height * (c.style === 'notched' ? 0.3 : 0.25);
  // How far the collar reaches below the neck seam on the body.
  const below =
    c.style === 'flat'
      ? c.height
      : c.style === 'shirt'
        ? Math.max(12, c.height - c.stand)
        : Math.max(12, c.height - 2 * roll);
  const seam = c.style === 'shirt' ? up(f.n, c.stand) : f.n;
  const outer = offsetNeck(f, below);
  const top = { x: snp.x, y: snp.y - roll };
  let inner: Pt[];
  let point: Pt[];
  if (c.style === 'notched' && c.gorge) {
    const [g0, g1] = c.gorge;
    const q = add(g0, mul(norm(sub(g1, g0)), Math.min(c.pointLength, dist(g0, g1))));
    inner = [...seam].reverse();
    inner.push(g0);
    point = [q];
  } else if (c.style === 'flat') {
    const gap = 3;
    inner = [...seam].reverse().filter((q) => q.x >= gap);
    const start = inner.at(-1) ?? seam[0]!;
    const r = below * 0.9;
    point = Array.from({ length: 9 }, (_, i) => {
      const a = Math.PI - (Math.PI / 2) * (i / 8);
      return { x: start.x + r + r * Math.cos(a), y: start.y + r * Math.sin(a) };
    });
  } else {
    const x0 = c.style === 'shirt' ? 14 : 2;
    inner = [...seam].reverse().filter((q) => q.x >= x0);
    const end = inner.at(-1) ?? seam[0]!;
    const deg = c.style === 'shirt' ? 18 : 38;
    const r = (deg * Math.PI) / 180;
    point = [add(end, mul({ x: Math.sin(r), y: Math.cos(r) }, c.pointLength))];
  }
  const tip = last(point);
  const out = outer.filter((q) => q.x > tip.x + 3);
  const wing = [top, ...(roll ? inner : inner.slice(1)), ...point, ...out];
  return { back: roll > 0 ? backBand(f, roll) : null, wing };
}

/** Collar seen from the back: from its roll down over the back neck, centre → side. */
export function collarBack(f: NeckFrame, c: CollarSpec): Pt[] {
  const roll =
    c.style === 'flat'
      ? 0
      : c.style === 'shirt'
        ? c.stand
        : c.height * (c.style === 'notched' ? 0.3 : 0.25);
  const below =
    c.style === 'flat'
      ? c.height
      : c.style === 'shirt'
        ? Math.max(12, c.height - c.stand)
        : Math.max(12, c.height - 2 * roll);
  const top = up(f.n, roll);
  const outer = offsetNeck(f, below);
  return [...top, ...outer.reverse()];
}

export interface HoodSpec {
  /** Length of the face opening edge (neck to crown). */
  height: number;
  /** Depth of the hood piece (front edge to back seam). */
  depth: number;
}

/** Hood standing up round the head: outer silhouette (centre → side → down behind the shoulder). */
export function hoodOuter(f: NeckFrame, h: HoodSpec, view: 'front' | 'back'): Pt[] {
  const snp = last(f.n);
  const crown = snp.y - h.height * 0.55 - 35;
  const w = Math.max(h.depth * 0.62, snp.x + 30);
  const mid = (crown + snp.y) / 2;
  const ry = mid - crown;
  const arc = Array.from({ length: 13 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / 12);
    return { x: w * Math.cos(a), y: mid + ry * Math.sin(a) };
  });
  const base = view === 'front' ? snp.y + 25 : f.n[0]!.y + 12;
  return [...arc, { x: snp.x + 15, y: snp.y + 20 }, { x: snp.x * 0.5, y: base }, { x: 0, y: base }];
}

/** Face opening of the hood (front view): from the crown down to the centre front neck. */
export function hoodFace(f: NeckFrame, h: HoodSpec): Pt[] {
  const snp = last(f.n);
  const cf = f.n[0]!;
  const top = snp.y - h.height * 0.55;
  const a = h.height * 0.26;
  const cy = (top + cf.y) / 2;
  const ry = (cf.y - top) / 2;
  return Array.from({ length: 17 }, (_, i) => {
    const t = -Math.PI / 2 + Math.PI * (i / 16);
    return { x: a * Math.cos(t), y: cy + ry * Math.sin(t) };
  });
}

/** Polygon inset by d (miter joins), for topstitching. */
export function inset(poly: readonly Pt[], d: number): Pt[] {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y;
  }
  const s = area > 0 ? 1 : -1;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i - 1 + n) % n]!;
    const q = poly[i]!;
    const r = poly[(i + 1) % n]!;
    const t1 = norm(sub(q, p));
    const t2 = norm(sub(r, q));
    // Inward normals (y down: for a positive-area polygon the inside is to the right).
    const n1 = { x: -t1.y * s, y: t1.x * s };
    const n2 = { x: -t2.y * s, y: t2.x * s };
    const m = norm(add(n1, n2));
    const k = dot(m, n1);
    out.push(add(q, mul(m, k > 0.2 ? d / k : d)));
  }
  return out;
}
