import type { PatternEdge, PatternMarking, PatternPoint } from '@ai-designer/garment-model';

/** Geometry helpers for the pattern blocks (ADR-058). Millimetres, x right, y down. */

export type P = PatternPoint;

export const P = (x: number, y: number): P => ({ x, y });
export const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
export const lerp = (a: P, b: P, t: number): P => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function quadPts(a: P, c: P, b: P, steps = 10): P[] {
  const out: P[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push(
      P(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.y + 2 * u * t * c.y + t * t * b.y),
    );
  }
  return out;
}

export function cubicPts(a: P, c1: P, c2: P, b: P, steps = 14): P[] {
  const out: P[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push(
      P(
        u ** 3 * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * b.x,
        u ** 3 * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * b.y,
      ),
    );
  }
  return out;
}

export function polyLength(pts: readonly P[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1]!, pts[i]!);
  return s;
}

/** Length of a named edge walking the outline forward (wrapping). */
export function edgeLength(outline: readonly P[], edge: Pick<PatternEdge, 'from' | 'to'>): number {
  const n = outline.length;
  if (!n) return 0;
  let s = 0;
  let i = edge.from % n;
  for (let guard = 0; i !== edge.to % n && guard < n; guard++) {
    const j = (i + 1) % n;
    s += dist(outline[i]!, outline[j]!);
    i = j;
  }
  return s;
}

/** Points of a named edge (inclusive). */
export function edgePoints(outline: readonly P[], edge: Pick<PatternEdge, 'from' | 'to'>): P[] {
  const n = outline.length;
  const out: P[] = [outline[edge.from % n]!];
  let i = edge.from % n;
  for (let guard = 0; i !== edge.to % n && guard < n; guard++) {
    i = (i + 1) % n;
    out.push(outline[i]!);
  }
  return out;
}

/** A closed outline built segment by segment, recording named edges as index ranges. */
export class Outline {
  pts: P[] = [];
  edges: PatternEdge[] = [];

  constructor(start: P) {
    this.pts.push(start);
  }

  get last(): P {
    return this.pts[this.pts.length - 1]!;
  }

  private add(name: string, pts: readonly P[], intakeMm = 0): this {
    const from = this.pts.length - 1;
    for (const p of pts) if (dist(p, this.last) > 0.01) this.pts.push(p);
    const to = this.pts.length - 1;
    if (to === from) return this;
    const prev = this.edges[this.edges.length - 1];
    if (prev && prev.name === name && prev.to === from) {
      prev.to = to;
      prev.intakeMm += intakeMm;
    } else this.edges.push({ name, from, to, intakeMm });
    return this;
  }

  line(name: string, p: P, intakeMm = 0): this {
    return this.add(name, [p], intakeMm);
  }

  quad(name: string, c: P, p: P, steps = 10): this {
    return this.add(name, quadPts(this.last, c, p, steps));
  }

  cubic(name: string, c1: P, c2: P, p: P, steps = 14): this {
    return this.add(name, cubicPts(this.last, c1, c2, p, steps));
  }

  poly(name: string, pts: readonly P[], intakeMm = 0): this {
    return this.add(name, pts, intakeMm);
  }

  /** Closes back to the start; the closing segment is edge `name`. */
  close(name: string): { outline: P[]; edges: PatternEdge[] } {
    const first = this.pts[0]!;
    if (dist(this.last, first) < 0.01) this.pts.pop();
    const from = this.pts.length - 1;
    const prev = this.edges[this.edges.length - 1];
    if (prev && prev.name === name && prev.to === from) prev.to = 0;
    else this.edges.push({ name, from, to: 0, intakeMm: 0 });
    return { outline: this.pts, edges: this.edges };
  }

  /** Adds intake to an existing edge (darts sewn into it). */
  intake(name: string, mm: number): this {
    const e = this.edges.find((x) => x.name === name);
    if (e) e.intakeMm += mm;
    return this;
  }
}

export interface DraftPiece {
  /** Stable key (redrafts keep the piece id), e.g. `bodice_front`. */
  template: string;
  name: string;
  outline: P[];
  edges: PatternEdge[];
  markings: PatternMarking[];
  grainline: { from: P; to: P } | null;
  foldLine: { from: P; to: P } | null;
  notches: P[];
  cutQuantity: number;
  mirrored: boolean;
  fabricRole: string;
  notes: string[];
  /** Drafting inputs worth keeping on the piece (mm). */
  inputs: Record<string, number>;
  /** Seam allowance per edge where it differs (elastic casings, turn-ups…), mm. */
  allowances?: Record<string, number>;
  /** G5: a part cut from a drafted piece by a recipe step (its seams count with that piece). */
  partOf?: string;
  /** G6: pieces that are approximate by nature (drapes, sculptural trims) start as needs_review. */
  status?: 'needs_review';
}

export function piece(
  template: string,
  name: string,
  shape: { outline: P[]; edges: PatternEdge[] },
  extra: Partial<Omit<DraftPiece, 'template' | 'name' | 'outline' | 'edges'>> = {},
): DraftPiece {
  return {
    template,
    name,
    outline: shape.outline,
    edges: shape.edges,
    markings: extra.markings ?? [],
    grainline: extra.grainline ?? null,
    foldLine: extra.foldLine ?? null,
    notches: extra.notches ?? [],
    cutQuantity: extra.cutQuantity ?? 1,
    mirrored: extra.mirrored ?? false,
    fabricRole: extra.fabricRole ?? 'main',
    notes: extra.notes ?? [],
    inputs: extra.inputs ?? {},
    ...(extra.allowances ? { allowances: extra.allowances } : {}),
    ...(extra.partOf ? { partOf: extra.partOf } : {}),
    ...(extra.status ? { status: extra.status } : {}),
  };
}

export const mark = (
  kind: PatternMarking['kind'],
  points: P[],
  label: string | null = null,
): PatternMarking => ({ kind, points, label });

/** A dart drawn as a marking: two legs from the edge to the apex. */
export const dart = (a: P, apex: P, b: P, label = 'dart'): PatternMarking =>
  mark('dart', [a, apex, b], label);

/** Rounds every coordinate to 0.1 mm (stable hashes, readable numbers). */
export function roundPiece(p: DraftPiece): DraftPiece {
  const r = (q: P) => P(Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10);
  return {
    ...p,
    outline: p.outline.map(r),
    markings: p.markings.map((m) => ({ ...m, points: m.points.map(r) })),
    grainline: p.grainline ? { from: r(p.grainline.from), to: r(p.grainline.to) } : null,
    foldLine: p.foldLine ? { from: r(p.foldLine.from), to: r(p.foldLine.to) } : null,
    notches: p.notches.map(r),
    edges: p.edges.map((e) => ({ ...e, intakeMm: Math.round(e.intakeMm * 10) / 10 })),
    inputs: Object.fromEntries(
      Object.entries(p.inputs).map(([k, v]) => [k, Math.round(v * 10) / 10]),
    ),
  };
}

/** A point along a polyline at a distance from its start. */
export function pointAlong(pts: readonly P[], d: number): P {
  let left = d;
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1]!, pts[i]!);
    if (left <= seg) return lerp(pts[i - 1]!, pts[i]!, seg ? left / seg : 0);
    left -= seg;
  }
  return pts[pts.length - 1]!;
}

/** Bisection on a monotonic function f(x) = target. */
export function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  const inc = f(hi) > f(lo);
  for (let i = 0; i < 60; i++) {
    const m = (a + b) / 2;
    const v = f(m);
    if (v < target === inc) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

export type Shape = { outline: P[]; edges: PatternEdge[] };

/** Edge name of every outline segment i → i+1 (null when unnamed). */
export function segmentNames(shape: Shape): (string | null)[] {
  const n = shape.outline.length;
  const names: (string | null)[] = Array.from({ length: n }, () => null);
  for (const e of shape.edges) {
    let i = e.from;
    for (let guard = 0; guard < n && i !== e.to; guard++) {
      names[i] = e.name;
      i = (i + 1) % n;
    }
  }
  return names;
}

/**
 * A shape from points with the edge name of each segment (i → i+1, the last closing back to the
 * first). Consecutive segments with the same name become one edge. Intake is kept per edge name.
 */
export function shapeFromSegments(
  pts: readonly P[],
  names: readonly string[],
  intake: Record<string, number> = {},
): Shape {
  const outline = [...pts];
  const n = outline.length;
  // Start the edge list where the name changes so an edge never wraps around index 0 twice.
  let start = 0;
  for (let i = 0; i < n; i++)
    if (names[i] !== names[(i - 1 + n) % n]) {
      start = i;
      break;
    }
  const edges: PatternEdge[] = [];
  const used = new Set<string>();
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    const name = names[i]!;
    const last = edges[edges.length - 1];
    if (last && last.name === name && last.to === i) last.to = (i + 1) % n;
    else {
      edges.push({
        name,
        from: i,
        to: (i + 1) % n,
        intakeMm: used.has(name) ? 0 : (intake[name] ?? 0),
      });
      used.add(name);
    }
  }
  return { outline, edges };
}

/**
 * Splits a shape with the horizontal line y = `y`: the part above (smaller y) and below, the cut
 * edge named `cutName` on both. Used for yokes (frocks, jeans) and bib/body splits.
 */
export function splitAtY(shape: Shape, y: number, cutName: string): { top: Shape; bottom: Shape } {
  const names = segmentNames(shape);
  const intake: Record<string, number> = {};
  for (const e of shape.edges) intake[e.name] = (intake[e.name] ?? 0) + e.intakeMm;
  const keep = (above: boolean) => {
    const pts: P[] = [];
    const segs: string[] = [];
    const n = shape.outline.length;
    const inside = (p: P) => (above ? p.y <= y + 1e-6 : p.y >= y - 1e-6);
    for (let i = 0; i < n; i++) {
      const a = shape.outline[i]!;
      const b = shape.outline[(i + 1) % n]!;
      const name = names[i] ?? 'edge';
      const ia = inside(a);
      const ib = inside(b);
      if (ia) {
        pts.push(a);
        segs.push(name);
      }
      if (ia !== ib && Math.abs(b.y - a.y) > 1e-9) {
        const t = (y - a.y) / (b.y - a.y);
        const x = P(a.x + (b.x - a.x) * t, y);
        if (!pts.length || dist(pts[pts.length - 1]!, x) > 0.01) {
          pts.push(x);
          // Leaving the kept side starts the cut edge; entering continues the original edge.
          segs.push(ia ? cutName : name);
        } else if (ia) segs[segs.length - 1] = cutName;
      }
    }
    // Segments ending on the cut line that run along it belong to the cut.
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (Math.abs(a.y - y) < 0.01 && Math.abs(b.y - y) < 0.01) segs[i] = cutName;
    }
    return shapeFromSegments(pts, segs, intake);
  };
  return { top: keep(true), bottom: keep(false) };
}

/** Moves every point of a shape (and returns a new one). */
export function translateShape(shape: Shape, dx: number, dy: number): Shape {
  return { outline: shape.outline.map((p) => P(p.x + dx, p.y + dy)), edges: shape.edges };
}

/** A rectangle w × h with named edges top, right side, bottom, left side (clockwise on screen). */
export function rect(
  w: number,
  h: number,
  names: [string, string, string, string] = ['top', 'side', 'bottom', 'side_b'],
): Shape {
  return new Outline(P(0, 0))
    .line(names[0], P(w, 0))
    .line(names[1], P(w, h))
    .line(names[2], P(0, h))
    .close(names[3]);
}

/**
 * Cuts a shape along a top line y = `top(x)` (G3, ADR-105) and keeps the part below it (y ≥ top).
 * The new edge follows the line and is named `cutName`; other edges keep their names and intakes.
 * Used for strapless, sweetheart, off-shoulder and halter bodices and for top-line facings.
 */
export function clipBelow(shape: Shape, top: (x: number) => number, cutName: string): Shape {
  const names = segmentNames(shape);
  const intake: Record<string, number> = {};
  for (const e of shape.edges) intake[e.name] = (intake[e.name] ?? 0) + e.intakeMm;
  const n = shape.outline.length;
  const inside = (p: P) => p.y >= top(p.x) - 1e-6;
  const g = (a: P, b: P, t: number) => {
    const q = lerp(a, b, t);
    return q.y - top(q.x);
  };
  const cross = (a: P, b: P) => {
    let lo = 0;
    let hi = 1;
    const sa = g(a, b, 0) >= 0;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (g(a, b, mid) >= 0 === sa) lo = mid;
      else hi = mid;
    }
    return lerp(a, b, (lo + hi) / 2);
  };
  // The line between two crossing points, sampled every ~8 mm.
  const along = (from: P, to: P) => {
    const steps = Math.max(1, Math.ceil(Math.abs(to.x - from.x) / 8));
    const out: P[] = [];
    for (let i = 1; i < steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps;
      out.push(P(x, top(x)));
    }
    return out;
  };
  // Start from a kept point so every exit is followed by an entry.
  const start = shape.outline.findIndex(inside);
  if (start < 0) return { outline: [], edges: [] };
  const pts: P[] = [];
  const segs: string[] = [];
  let exitAt: P | null = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    const a = shape.outline[i]!;
    const b = shape.outline[(i + 1) % n]!;
    const name = names[i] ?? 'edge';
    const ia = inside(a);
    const ib = inside(b);
    if (ia) {
      pts.push(a);
      segs.push(name);
    }
    if (ia && !ib) {
      exitAt = cross(a, b);
      pts.push(exitAt);
      segs.push(cutName);
    } else if (!ia && ib) {
      const entry = cross(a, b);
      for (const q of exitAt ? along(exitAt, entry) : []) {
        pts.push(q);
        segs.push(cutName);
      }
      pts.push(entry);
      segs.push(name);
      exitAt = null;
    }
  }
  // Drop near-duplicate points (keeping the name of the segment that starts there).
  const outPts: P[] = [];
  const outSegs: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (outPts.length && dist(outPts[outPts.length - 1]!, pts[i]!) < 0.05) {
      outSegs[outSegs.length - 1] = segs[i]!;
      continue;
    }
    outPts.push(pts[i]!);
    outSegs.push(segs[i]!);
  }
  return shapeFromSegments(outPts, outSegs, intake);
}

/** A top line through points (x ascending), linear between them and flat beyond the ends. */
export function lineThrough(pts: readonly P[]): (x: number) => number {
  const s = [...pts].sort((a, b) => a.x - b.x);
  return (x) => {
    if (x <= s[0]!.x) return s[0]!.y;
    for (let i = 1; i < s.length; i++)
      if (x <= s[i]!.x) {
        const a = s[i - 1]!;
        const b = s[i]!;
        return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(1e-9, b.x - a.x);
      }
    return s[s.length - 1]!.y;
  };
}

/**
 * A half piece drawn whole (G3 part 2, one-shoulder): mirrored across x = 0 along its fold edge.
 * The half that keeps the original edge names is chosen by `keep` (`original`: x ≥ 0, else the
 * mirrored half); the other half's edges get the suffix `_m`. The fold edge disappears.
 */
export function unfoldShape(shape: Shape, fold: string, keep: 'original' | 'mirrored'): Shape {
  const e = shape.edges.find((x) => x.name === fold);
  if (!e) return shape;
  const names = segmentNames(shape);
  const n = shape.outline.length;
  // Walk from the fold edge's end round to its start: the open half outline (both ends on x = 0).
  const half: P[] = [];
  const segs: string[] = [];
  for (let i = e.to; ; i = (i + 1) % n) {
    half.push(shape.outline[i]!);
    if (i === e.from) break;
    segs.push(names[i] ?? 'edge');
  }
  const mirrored = [...half].reverse().map((q) => P(-q.x, q.y));
  const mSegs = [...segs].reverse();
  const tag = (s: string, own: boolean) => (own ? s : `${s}_m`);
  const pts = [...half, ...mirrored.slice(1, -1)];
  const allSegs = [
    ...segs.map((s) => tag(s, keep === 'original')),
    // the segment from the last original point (on x = 0) to the first mirrored one
    ...mSegs.map((s) => tag(s, keep === 'mirrored')),
  ];
  // The closing segment (mirrored end → original start) is part of the last mirrored edge.
  const intake: Record<string, number> = {};
  for (const x of shape.edges) {
    intake[x.name] = x.intakeMm;
    intake[`${x.name}_m`] = x.intakeMm;
  }
  return shapeFromSegments(pts, allSegs.slice(0, pts.length), intake);
}
