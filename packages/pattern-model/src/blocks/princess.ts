import {
  clipBelow,
  type DraftPiece,
  edgePoints,
  lerp,
  mark,
  P,
  piece,
  quadPts,
  type Shape,
  segmentNames,
  shapeFromSegments,
} from './geom.js';

/**
 * Princess seams (G3 part 2, ADR-106). The darted half front / back is cut along a seam line from
 * the shoulder (or the armhole) through the bust point (back: the waist dart's apex) down the
 * waist dart's legs: the centre panel keeps the left leg, the side panel the right one, so the
 * waist dart becomes the seam. On the front the side bust dart is closed by turning the upper side
 * panel about the bust point: the bust shaping moves into the seam, whose two sides stay the same
 * length (a rigid turn).
 */

export interface PrincessInput {
  /** The half piece (CF / CB on x = 0, side at large x). */
  shape: Shape;
  /** Where the seam starts at the top. */
  start: P;
  /** `armhole`: everything above the start belongs to the centre panel. */
  from: 'shoulder' | 'armhole';
  /** Seam point at bust level (front) / dart apex (back). */
  apex: P;
  /** Waist dart at the waist line (x of its centre, width, y). */
  waist: { x: number; width: number; y: number };
  /** Length-ended pieces: where the fisheye dart closes again below the waist, and the hem y. */
  below?: { closeY: number; hemY: number };
  /** Front: the side bust dart legs on the side seam (upper, lower). */
  bustDart?: { upper: P; lower: P };
}

export interface PrincessResult {
  centre: Shape;
  side: Shape;
}

const BIG = 1e5;

/** Splits a half bodice into its centre and side panels along a princess seam. */
export function splitPrincess(i: PrincessInput): PrincessResult {
  const { start, apex, waist } = i;
  // Upper seam: a gentle curve from the start to the apex.
  const ctrl =
    i.from === 'shoulder'
      ? P(start.x - (start.x - apex.x) * 0.15, start.y + (apex.y - start.y) * 0.55)
      : P(apex.x + (start.x - apex.x) * 0.55, start.y + (apex.y - start.y) * 0.35);
  const upper = [start, ...quadPts(start, ctrl, apex, 10)];
  const leg = (side: -1 | 1): P[] => {
    const w = P(waist.x + (side * waist.width) / 2, waist.y);
    const pts = [...upper, w];
    if (i.below) {
      pts.push(P(waist.x, Math.max(waist.y + 1, i.below.closeY)));
      pts.push(P(waist.x, i.below.hemY + 50));
    } else pts.push(P(w.x, waist.y + 50));
    return pts;
  };
  /** x of the seam at height y (above the start: the whole width for armhole seams). */
  const seamX = (pts: P[]) => (y: number) => {
    if (y < pts[0]!.y) return i.from === 'armhole' ? BIG : pts[0]!.x;
    for (let k = 1; k < pts.length; k++)
      if (y <= pts[k]!.y) {
        const a = pts[k - 1]!;
        const b = pts[k]!;
        return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-9, b.y - a.y);
      }
    return pts[pts.length - 1]!.x;
  };
  const g1 = seamX(leg(-1));
  const g2 = seamX(leg(1));
  // Keep x ≤ g1(y): turn the shape so that y becomes the running axis (u = y, v = −x).
  const T1 = (p: P) => P(p.y, -p.x);
  const T1i = (p: P) => P(-p.y, p.x);
  const turned = (sh: Shape, f: (p: P) => P): Shape => ({
    outline: sh.outline.map(f),
    edges: sh.edges.map((e) => ({ ...e })),
  });
  const c = clipBelow(turned(i.shape, T1), (u) => -g1(u), 'princess');
  const centre = turned(c, T1i);
  // Keep x ≥ g2(y): u = y, v = x.
  const T2 = (p: P) => P(p.y, p.x);
  const s = clipBelow(turned(i.shape, T2), (u) => g2(u), 'princess');
  let side = turned(s, T2);
  // The waist dart is now the seam: no intake left on the waist.
  const noIntake = (sh: Shape, names: string[]) => ({
    ...sh,
    edges: sh.edges.map((e) => (names.includes(e.name) ? { ...e, intakeMm: 0 } : e)),
  });
  if (i.bustDart) side = closeBustDart(side, apex, i.bustDart.upper, i.bustDart.lower);
  return {
    centre: noIntake(centre, ['waist', 'hem']),
    side: noIntake(side, ['waist', 'hem', i.bustDart ? 'side' : '']),
  };
}

/**
 * Closes the side bust dart on the side panel: the part above the dart's upper leg turns about
 * the apex until the upper leg lies on the lower one.
 */
function closeBustDart(sh: Shape, apex: P, upper: P, lower: P): Shape {
  const names = segmentNames(sh);
  const theta =
    Math.atan2(lower.y - apex.y, lower.x - apex.x) - Math.atan2(upper.y - apex.y, upper.x - apex.x);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const rot = (q: P) =>
    P(
      apex.x + (q.x - apex.x) * c - (q.y - apex.y) * s,
      apex.y + (q.x - apex.x) * s + (q.y - apex.y) * c,
    );
  // Above the line apex → upper leg (on the side of smaller y).
  const ux = upper.x - apex.x;
  const uy = upper.y - apex.y;
  const above = (q: P) => ux * (q.y - apex.y) - uy * (q.x - apex.x) < 0;
  const pts: P[] = [];
  const segs: string[] = [];
  const n = sh.outline.length;
  for (let k = 0; k < n; k++) {
    const a = sh.outline[k]!;
    const b = sh.outline[(k + 1) % n]!;
    const name = names[k] ?? 'edge';
    pts.push(above(a) ? rot(a) : a);
    segs.push(name);
    // The side seam crosses the dart: insert the (closed) dart point.
    if (name === 'side' && above(a) !== above(b)) {
      pts.push(lower);
      segs.push('side');
    }
  }
  const intake: Record<string, number> = {};
  for (const e of sh.edges) intake[e.name] = e.intakeMm;
  return shapeFromSegments(pts, segs, intake);
}

/** Marks that fall on a panel (all their points inside its x range at their height). */
export function marksOn(sh: Shape, marks: DraftPiece['markings']): DraftPiece['markings'] {
  const xs = sh.outline.map((q) => q.x);
  const lo = Math.min(...xs) - 1;
  const hi = Math.max(...xs) + 1;
  return marks.filter(
    (m) =>
      m.kind !== 'dart' &&
      !/fisheye/.test(m.label ?? '') &&
      m.points.every((q) => q.x >= lo && q.x <= hi),
  );
}

/** Boning channels along a panel's seams, from the top down to the waist (corsets). */
export function boningMarks(sh: Shape, edges: string[], waistY: number): DraftPiece['markings'] {
  const out: DraftPiece['markings'] = [];
  for (const e of sh.edges) {
    if (!edges.includes(e.name)) continue;
    const pts = edgePoints(sh.outline, e)
      .filter((q) => q.y <= waistY + 1)
      .sort((a, b) => a.y - b.y);
    if (pts.length < 2 || pts[pts.length - 1]!.y - pts[0]!.y < 40) continue;
    // 10 mm in from the seam line.
    const inset = pts.map((q) =>
      lerp(q, P(q.x + (e.name === 'cf' || e.name === 'cb' ? 12 : 0), q.y), 1),
    );
    out.push(mark('line', inset, `boning channel (${e.name.replace('_', ' ')})`));
  }
  return out;
}

/** The modesty panel behind a lace-up back. */
export function modestyPanel(length: number, kids: boolean): DraftPiece {
  const w = kids ? 70 : 100;
  const o: Shape = {
    outline: [P(0, 0), P(w, 0), P(w, length), P(0, length)],
    edges: [
      { name: 'top', from: 0, to: 1, intakeMm: 0 },
      { name: 'side', from: 1, to: 2, intakeMm: 0 },
      { name: 'bottom', from: 2, to: 3, intakeMm: 0 },
      { name: 'side_b', from: 3, to: 0, intakeMm: 0 },
    ],
  };
  return piece('modesty_panel', 'Modesty panel', o, {
    cutQuantity: 2,
    grainline: { from: P(w / 2, 20), to: P(w / 2, length - 20) },
    notes: ['Cut 2 (outer + lining); sewn under one side of the lacing, boned'],
  });
}
