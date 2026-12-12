import type { PatternPiece } from '@ai-designer/garment-model';

import { type Pt, spanAt } from './geometry.js';

/**
 * Trouser legs in a garment flat (ADR-076). Above the crotch the seat runs from the centre line
 * (fly / crotch seam, x = 0) to the side: (front + back width from the centre line to the outseam)
 * / 2 at every height, waist pleats and darts taken out at the waist and let out towards the hip.
 * Below the crotch each leg runs straight down to its hem, which is exactly half the leg opening
 * ((front hem + back hem) / 2); the inseams part a little at the hem. (Laid flat a thigh is wider
 * than half the hip, so a literal flat bulges at the crotch; flats draw the outseam running on.)
 *
 * `warp` maps any point of the front (or back) leg piece into the flat — by its height and its
 * place between the inseam/crotch side and the outseam — so pockets, pleats, darts and the fly land
 * where the pattern puts them, and follow every edit.
 */

export interface LegBuild {
  /** Right-half leg (x ≥ 0), waist at y = 0. */
  poly: Pt[];
  /** Leg piece coordinates → flat. */
  warp: (p: Pt) => Pt;
  /** Waist width of the half (finished). */
  waist: number;
  crotchY: number;
  hemY: number;
}

const edgePts = (p: PatternPiece, name: string): Pt[] => {
  const e = p.edges?.find((x) => x.name === name);
  if (!e) return [];
  const n = p.outline.length;
  const out: Pt[] = [p.outline[e.from]!];
  for (let i = e.from, g = 0; i !== e.to && g < n; g++) {
    i = (i + 1) % n;
    out.push(p.outline[i]!);
  }
  return out;
};

const intake = (p: PatternPiece, name: string) =>
  p.edges?.find((e) => e.name === name)?.intakeMm ?? 0;

export function buildLegs(
  front: PatternPiece,
  back: PatternPiece,
  extra: readonly PatternPiece[],
  view: 'front' | 'back',
): LegBuild | null {
  const fPolys = [front.outline, ...extra.map((p) => p.outline)];
  const bPolys = [back.outline];
  const crotch = edgePts(front, 'crotch');
  const hem = edgePts(front, 'hem');
  if (!crotch.length || !hem.length) return null;
  const crotchY = Math.max(...crotch.map((q) => q.y));
  const hemY = Math.max(...hem.map((q) => q.y));
  const span = (polys: (typeof fPolys)[number][], y: number) =>
    spanAt(polys, Math.max(0.5, Math.min(hemY - 0.5, y)));
  // Seat (above the crotch): from the centre line to the side, without the crotch extension.
  const centre = (p: PatternPiece) => {
    const c = edgePts(p, 'crotch');
    return c.length ? c.reduce((m, q) => (q.y < m.y ? q : m)).x : 0;
  };
  const cF = centre(front);
  const cB = centre(back);
  // Finished waist: pleats and darts out at the waist, let out by half the crotch depth.
  const took = (intake(front, 'waist') + intake(back, 'waist')) / 2;
  const seat = (y: number) => {
    const f = span(fPolys, y);
    const b = span(bPolys, y);
    if (!f || !b) return 0;
    const w = (cF - f.min + (cB - b.min)) / 2;
    return w - took * Math.max(0, 1 - y / (0.5 * crotchY));
  };
  // Leg (below the crotch): half the leg's circumference, front + back across the pieces.
  const leg = (y: number) => {
    const f = span(fPolys, y);
    const b = span(bPolys, y);
    return f && b ? (f.max - f.min + (b.max - b.min)) / 2 : 0;
  };
  // Below the crotch each leg runs straight from the seat to its hem, which is exactly half the leg
  // opening wide; the inseams part a little at the hem (more for wide openings: shorts flare out).
  const top = seat(crotchY);
  const crease = top / 2;
  const hemW = leg(hemY);
  const innerHem = Math.max(0.1 * hemW, crease - hemW / 2);
  const centreHem = innerHem + hemW / 2;
  // A gathered hem (harem trousers into an ankle band, G7) closes in over the last stretch: the leg
  // balloons, then pulls in to the finished opening.
  const gathered = (intake(front, 'hem') + intake(back, 'hem')) / 2;
  const hemFinished = Math.max(hemW * 0.3, hemW - gathered);
  const width = (y: number) => {
    if (y <= crotchY) return seat(y);
    const t = Math.min(1, (y - crotchY) / (hemY - crotchY));
    const w = top + (hemW - top) * t;
    if (gathered <= 0 || t <= 0.8) return w;
    return w - (hemW - hemFinished) * ((t - 0.8) / 0.2) ** 1.6;
  };
  const edges = (y: number): [number, number] => {
    const w = width(y);
    if (y <= crotchY) return [0, w];
    const t = Math.min(1, (y - crotchY) / (hemY - crotchY));
    const c = crease + (centreHem - crease) * t;
    return [Math.max(0, c - w / 2), c + w / 2];
  };
  const ys: number[] = [];
  const n = 40;
  for (let i = 0; i <= n; i++) ys.push((hemY * i) / n);
  ys.push(crotchY);
  ys.sort((a, b) => a - b);
  const outer = ys.map((y) => ({ x: edges(y)[1], y }));
  const inner = ys
    .filter((y) => y >= crotchY)
    .reverse()
    .map((y) => ({ x: edges(y)[0], y }));
  const poly = [{ x: 0, y: 0 }, ...outer, ...inner];
  const own = view === 'front' ? fPolys : bPolys;
  const warp = (p: Pt): Pt => {
    const s = span(own, p.y);
    const [i, o] = edges(Math.max(0, p.y));
    if (!s || s.max - s.min < 1) return { x: i, y: p.y };
    // Centre / inseam side (max x) → inner edge, outseam side (min x) → outer edge.
    const t = (s.max - p.x) / (s.max - s.min);
    return { x: i + t * (o - i), y: Math.max(0, p.y) };
  };
  return { poly, warp, waist: width(0), crotchY, hemY };
}
