import { autoCorners, CORNER_DEG, type FitPt, turns } from './point-fit.js';

/**
 * Point pencil suggestions (owner request "Point pencil – required updates", ADR-099). After a
 * group of points is finished (or changed), this looks at what the designer most likely meant and
 * proposes small, concrete improvements — each one a new set of points the designer can apply with
 * one click from the Messages panel. Nothing is changed by itself. Pure.
 */

export type PointSuggestionKind = 'merge' | 'order' | 'close' | 'smooth' | 'symmetric' | 'corner';

export interface PointSuggestion {
  kind: PointSuggestionKind;
  /** Plain-language proposal, numbering points from 1. */
  text: string;
  /** The points after the suggestion (same coordinates as the input). */
  anchors: FitPt[];
  closed: boolean;
  /** Corner points set by hand after the suggestion (null: read automatically). */
  corners: number[] | null;
}

const dist = (a: FitPt, b: FitPt) => Math.hypot(a.x - b.x, a.y - b.y);
const r1 = (n: number) => Math.round(n * 10) / 10;
const round = (pts: readonly FitPt[]) => pts.map((p) => ({ x: r1(p.x), y: r1(p.y) }));

function length(pts: readonly FitPt[], closed: boolean): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1]!, pts[i]!);
  if (closed && pts.length > 2) s += dist(pts[pts.length - 1]!, pts[0]!);
  return s;
}

/** Whether segments ab and cd cross (touching ends do not count). */
function crosses(a: FitPt, b: FitPt, c: FitPt, d: FitPt): boolean {
  const o = (p: FitPt, q: FitPt, r: FitPt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(a, b, c);
  const d2 = o(a, b, d);
  const d3 = o(c, d, a);
  const d4 = o(c, d, b);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** The first pair of crossing segments (i, j: segment k runs from point k to k+1). */
export function firstCrossing(pts: readonly FitPt[], closed: boolean): [number, number] | null {
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++)
    for (let j = i + 2; j < segs; j++) {
      if (closed && i === 0 && j === n - 1) continue;
      if (crosses(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return [i, j];
    }
  return null;
}

/**
 * The same points in an order that does not cross itself: 2-opt (reverse the stretch between two
 * crossing segments) until nothing crosses. Point 1 stays first. Returns the new order (indices).
 */
export function untangle(pts: readonly FitPt[], closed: boolean): number[] {
  const order = pts.map((_, i) => i);
  const at = () => order.map((i) => pts[i]!);
  for (let guard = 0; guard < pts.length * pts.length; guard++) {
    const c = firstCrossing(at(), closed);
    if (!c) break;
    const [i, j] = c;
    const mid = order.slice(i + 1, j + 1).reverse();
    order.splice(i + 1, mid.length, ...mid);
  }
  return order;
}

/** Corners re-indexed after the points were re-ordered / removed (old index → new index). */
const remap = (corners: readonly number[] | null, map: (i: number) => number | null) =>
  corners
    ? [...new Set(corners.map(map).filter((i): i is number => i !== null))].sort((a, b) => a - b)
    : null;

/**
 * Suggestions for the points of one mark, most useful first (at most `max`). `corners` are the
 * corners set by hand (null: read automatically).
 */
export function pointSuggestions(
  anchors: readonly FitPt[],
  opts: { closed?: boolean; corners?: readonly number[] | null; max?: number } = {},
): PointSuggestion[] {
  const closed = !!opts.closed;
  const corners = opts.corners ? [...opts.corners] : null;
  const n = anchors.length;
  const out: PointSuggestion[] = [];
  if (n < 2) return out;
  const total = length(anchors, closed);

  // 1 · Points out of order: the line crosses itself.
  if (n >= 4 && firstCrossing(anchors, closed)) {
    const order = untangle(anchors, closed);
    if (
      !firstCrossing(
        order.map((i) => anchors[i]!),
        closed,
      )
    ) {
      const changed = order.map((o, i) => (o !== i ? i + 1 : 0)).filter(Boolean);
      out.push({
        kind: 'order',
        text: `The line crosses itself — put the points in order (points ${changed.join(', ')} are renumbered).`,
        anchors: round(order.map((i) => anchors[i]!)),
        closed,
        corners: remap(corners, (old) => order.indexOf(old)),
      });
    }
  }

  // 2 · Points almost on top of each other.
  const tight = Math.max(2, 0.03 * total);
  for (let i = 0; i < (closed ? n : n - 1) && n > 2; i++) {
    const j = (i + 1) % n;
    if (dist(anchors[i]!, anchors[j]!) >= tight) continue;
    const merged = anchors.filter((_, k) => k !== j);
    merged[j < i ? i - 1 : i] = {
      x: (anchors[i]!.x + anchors[j]!.x) / 2,
      y: (anchors[i]!.y + anchors[j]!.y) / 2,
    };
    out.push({
      kind: 'merge',
      text: `Points ${i + 1} and ${j + 1} are almost on top of each other — merge them into one.`,
      anchors: round(merged),
      closed,
      corners: remap(corners, (old) => (old === j ? null : old > j ? old - 1 : old)),
    });
    break;
  }

  // 3 · The ends almost meet: close the shape.
  if (!closed && n >= 4) {
    const gap = dist(anchors[0]!, anchors[n - 1]!);
    if (gap < Math.max(4, 0.08 * total)) {
      const pts = gap < tight ? anchors.slice(0, -1) : [...anchors];
      out.push({
        kind: 'close',
        text: `The ends of the line almost meet — close the shape${gap < tight ? ` (point ${n} joins point 1)` : ''}.`,
        anchors: round(pts),
        closed: true,
        corners: remap(corners, (old) => (old >= pts.length ? null : old)),
      });
    }
  }

  // 4 · A wobble: a point that bends the curve back between two points turning the other way.
  const t = turns(anchors, closed);
  const auto = new Set(corners ?? autoCorners(anchors, closed));
  for (let i = 0; i < n; i++) {
    if (!closed && (i < 2 || i > n - 3)) continue;
    if (auto.has(i)) continue;
    const prev = t[(i - 1 + n) % n]!;
    const next = t[(i + 1) % n]!;
    const here = t[i]!;
    if (Math.abs(here) < 12 || Math.sign(prev) === Math.sign(here)) continue;
    if (Math.sign(next) === Math.sign(here)) continue;
    // The neighbours agree with each other, this one goes against both: a wobble.
    const a = anchors[(i - 1 + n) % n]!;
    const b = anchors[(i + 1) % n]!;
    const p = anchors[i]!;
    const moved = [...anchors];
    moved[i] = { x: 0.5 * p.x + 0.25 * (a.x + b.x), y: 0.5 * p.y + 0.25 * (a.y + b.y) };
    out.push({
      kind: 'smooth',
      text: `Point ${i + 1} makes the curve wobble — move it in line with its neighbours for a smoother curve.`,
      anchors: round(moved),
      closed,
      corners,
    });
    break;
  }

  // 5 · Almost symmetric (a neckline, a scoop, a V): make it exactly symmetric.
  if (!closed && n >= 3) {
    const a = anchors[0]!;
    const b = anchors[n - 1]!;
    const L = dist(a, b);
    if (L > 1) {
      // Mirror across the perpendicular bisector of the ends.
      const ux = (b.x - a.x) / L;
      const uy = (b.y - a.y) / L;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const mirror = (p: FitPt) => {
        const s = (p.x - mx) * ux + (p.y - my) * uy;
        return { x: p.x - 2 * s * ux, y: p.y - 2 * s * uy };
      };
      let worst = 0;
      for (let i = 0; i < n; i++)
        worst = Math.max(worst, dist(anchors[i]!, mirror(anchors[n - 1 - i]!)));
      if (worst > 0.8 && worst < Math.max(3, 0.08 * total)) {
        const sym = anchors.map((p, i) => {
          const q = mirror(anchors[n - 1 - i]!);
          return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        });
        out.push({
          kind: 'symmetric',
          text: 'The shape is almost symmetric — make both sides exactly the same.',
          anchors: round(sym),
          closed,
          corners,
        });
      }
    }
  }

  // 6 · A point that is nearly a corner.
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    if (auto.has(i)) continue;
    const deg = Math.abs(t[i]!);
    if (deg < 0.7 * CORNER_DEG || deg > CORNER_DEG * 1.6) continue;
    const prev = Math.abs(t[(i - 1 + n) % n]!);
    const next = Math.abs(t[(i + 1) % n]!);
    if (deg < 1.5 * Math.max(prev, next)) continue;
    const set = [...auto, i].sort((x, y) => x - y);
    out.push({
      kind: 'corner',
      text: `Point ${i + 1} looks like a sharp corner — make it a corner instead of a curve.`,
      anchors: round(anchors),
      closed,
      corners: set,
    });
    break;
  }

  const rank: Record<PointSuggestionKind, number> = {
    order: 0,
    merge: 1,
    close: 2,
    smooth: 3,
    corner: 4,
    symmetric: 5,
  };
  return out.sort((x, y) => rank[x.kind] - rank[y.kind]).slice(0, opts.max ?? 4);
}
