import type { PathNode, PatternPiece } from '@ai-designer/garment-model';

import { add, dist, mul, norm, type Pt, sub } from './bezier.js';
import {
  fitToOutline,
  flattenOpen,
  nodesFromPolyline,
  parallelLine,
  pointInPolygon,
  polygonArea,
  polylineLength,
  reshapePiece,
  splitPiece,
  trimToOutline,
  uniqueName,
} from './ops.js';
import { ensurePath, flattenPath, nearestOnPath, node } from './path.js';

/**
 * Smart drawing (ADR-068): what the pencil and pen understand. A hand-drawn stroke is cleaned up
 * (a shaky straight line becomes straight, a rough circle a circle) and its ends are pulled onto
 * nearby seams; then the editor guesses what the drawing is for and offers it first — cut the
 * piece, add or cut away an area, a line at an even distance from a seam, a pocket — with the
 * other sensible choices after it. Nothing changes until the user picks one.
 */

type Node = PathNode;
type Piece = PatternPiece;

const r1 = (v: number) => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });

export type ShapeKind = 'line' | 'curve' | 'circle' | 'rectangle' | 'shape';

export interface CleanStroke {
  kind: ShapeKind;
  closed: boolean;
  nodes: Node[];
  /** "Straight line · 24.5 cm", "Circle · ⌀ 8 cm" (lengths in mm; the UI formats). */
  label: string;
  lengthMm: number;
  /** Width × height for closed shapes. */
  sizeMm?: { w: number; h: number };
  /** The line was turned to an exact angle (0 / 45 / 90°). */
  straightened?: number;
}

/** Drops points closer than `minMm` and smooths jitter with a small moving average. */
function tidy(points: readonly Pt[], minMm: number): Pt[] {
  const out: Pt[] = [];
  for (const p of points) if (!out.length || dist(out[out.length - 1]!, p) >= minMm) out.push(p);
  if (out.length < 5) return out;
  return out.map((p, i) => {
    if (i === 0 || i === out.length - 1) return p;
    const a = out[i - 1]!;
    const b = out[i + 1]!;
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

function chordDeviation(pts: readonly Pt[]): number {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const L = dist(a, b);
  let m = 0;
  for (const p of pts) {
    const d =
      L < 1e-9
        ? dist(p, a)
        : Math.abs((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / L;
    m = Math.max(m, d);
  }
  return m;
}

/** Least-squares circle (Kåsa): centre, radius and the RMS of the radial error. */
function fitCircle(pts: readonly Pt[]): { c: Pt; r: number; rms: number } {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let suu = 0,
    suv = 0,
    svv = 0,
    suuu = 0,
    svvv = 0,
    suvv = 0,
    svuu = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv || 1e-12;
  const b1 = (suuu + suvv) / 2;
  const b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (suu * b2 - suv * b1) / det;
  const c = { x: mx + uc, y: my + vc };
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  const rms = Math.sqrt(pts.reduce((s, p) => s + (dist(p, c) - r) ** 2, 0) / n);
  return { c, r, rms };
}

const K = 0.5522847498;
function circleNodes(c: Pt, r: number): Node[] {
  const pts = [
    { x: c.x, y: c.y - r },
    { x: c.x + r, y: c.y },
    { x: c.x, y: c.y + r },
    { x: c.x - r, y: c.y },
  ];
  return pts.map((p, i) => {
    const t = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 0, y: -1 },
    ][i]!;
    return node(rp(p), '', {
      in: rp(sub(p, mul(t, r * K))),
      out: rp(add(p, mul(t, r * K))),
      smooth: true,
    });
  });
}

/** Rectangle that best encloses the points, at the angle of their main direction. */
function fitRectangle(pts: readonly Pt[]): {
  corners: Pt[];
  err: number;
  w: number;
  h: number;
  angle: number;
} {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let best: { corners: Pt[]; err: number; w: number; h: number; angle: number } | null = null;
  for (let deg = 0; deg < 90; deg += 1) {
    const a = (deg * Math.PI) / 180;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    const v = { x: -u.y, y: u.x };
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (const p of pts) {
      const pu = (p.x - mx) * u.x + (p.y - my) * u.y;
      const pv = (p.x - mx) * v.x + (p.y - my) * v.y;
      u0 = Math.min(u0, pu);
      u1 = Math.max(u1, pu);
      v0 = Math.min(v0, pv);
      v1 = Math.max(v1, pv);
    }
    let e = 0;
    for (const p of pts) {
      const pu = (p.x - mx) * u.x + (p.y - my) * u.y;
      const pv = (p.x - mx) * v.x + (p.y - my) * v.y;
      e +=
        Math.min(Math.abs(pu - u0), Math.abs(pu - u1), Math.abs(pv - v0), Math.abs(pv - v1)) ** 2;
    }
    const err = Math.sqrt(e / n);
    if (!best || err < best.err) {
      const at = (pu: number, pv: number) => ({
        x: mx + u.x * pu + v.x * pv,
        y: my + u.y * pu + v.y * pv,
      });
      best = {
        corners: [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)],
        err,
        w: u1 - u0,
        h: v1 - v0,
        angle: deg,
      };
    }
  }
  return best!;
}

/**
 * Cleans up a hand-drawn stroke (canvas mm). `zoom` is screen px per mm, so tolerances follow what
 * the user can see.
 */
export function cleanStroke(points: readonly Pt[], zoom = 1): CleanStroke | null {
  const px = 1 / Math.max(0.05, zoom);
  const pts = tidy(points, Math.max(0.3, 2 * px));
  if (pts.length < 2) return null;
  const length = polylineLength(pts);
  if (length < Math.max(3, 8 * px)) return null;
  const gap = dist(pts[0]!, pts[pts.length - 1]!);
  const closed = pts.length > 8 && gap < Math.max(14 * px, length * 0.12) && length > 30 * px;
  if (!closed) {
    const chord = dist(pts[0]!, pts[pts.length - 1]!);
    if (chordDeviation(pts) <= Math.max(3 * px, chord * 0.035)) {
      const a = pts[0]!;
      let b = pts[pts.length - 1]!;
      const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const snapTo = Math.round(ang / 45) * 45;
      let straightened: number | undefined;
      if (Math.abs(ang - snapTo) <= 5) {
        const rad = (snapTo * Math.PI) / 180;
        b = { x: a.x + Math.cos(rad) * chord, y: a.y + Math.sin(rad) * chord };
        straightened = ((snapTo % 180) + 180) % 180;
      }
      return {
        kind: 'line',
        closed: false,
        nodes: [node(rp(a), ''), node(rp(b), '')],
        label:
          straightened === 0
            ? 'Level line'
            : straightened === 90
              ? 'Upright line'
              : straightened === 45 || straightened === 135
                ? '45° line'
                : 'Straight line',
        lengthMm: r1(chord),
        ...(straightened !== undefined ? { straightened } : {}),
      };
    }
    const nodes = nodesFromPolyline(pts, Math.max(0.6, 2.5 * px));
    return {
      kind: 'curve',
      closed: false,
      nodes,
      label: 'Smooth curve',
      lengthMm: r1(polylineLength(flattenOpen(nodes))),
    };
  }
  const loop = pts
    .slice(0, -1)
    .concat(dist(pts[0]!, pts[pts.length - 1]!) > 0.5 ? [pts[pts.length - 1]!] : []);
  const circ = fitCircle(loop);
  const rect = fitRectangle(loop);
  if (circ.rms < circ.r * 0.07 && circ.rms < rect.err) {
    const r = r1(circ.r);
    return {
      kind: 'circle',
      closed: true,
      nodes: circleNodes(rp(circ.c), r),
      label: 'Circle',
      lengthMm: r1(2 * Math.PI * r),
      sizeMm: { w: 2 * r, h: 2 * r },
    };
  }
  if (rect.err < Math.min(rect.w, rect.h) * 0.07) {
    // Square to the page when nearly upright.
    let corners = rect.corners;
    if (rect.angle <= 6 || rect.angle >= 84) {
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      corners = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
    }
    const w = r1(dist(corners[0]!, corners[1]!));
    const h = r1(dist(corners[1]!, corners[2]!));
    return {
      kind: 'rectangle',
      closed: true,
      nodes: corners.map((c) => node(rp(c), '')),
      label: 'Rectangle',
      lengthMm: r1(2 * (w + h)),
      sizeMm: { w, h },
    };
  }
  const open = nodesFromPolyline([...loop, loop[0]!], Math.max(0.8, 3 * px));
  const nodes = open.slice(0, -1);
  if (nodes.length >= 2) nodes[0] = { ...nodes[0]!, in: open[open.length - 1]!.in };
  const flat = flattenPath(
    nodes.length >= 3 ? nodes : [...nodes, node(loop[Math.floor(loop.length / 2)]!, '')],
  ).outline;
  const xs = flat.map((p) => p.x);
  const ys = flat.map((p) => p.y);
  return {
    kind: 'shape',
    closed: true,
    nodes: nodes.length >= 3 ? nodes : nodesFromPolyline(loop, 0.5),
    label: 'Shape',
    lengthMm: r1(polylineLength(flat)),
    sizeMm: { w: r1(Math.max(...xs) - Math.min(...xs)), h: r1(Math.max(...ys) - Math.min(...ys)) },
  };
}

// ── what is the drawing for? ────────────────────────────────────────────────

export type DrawAction =
  | 'cut'
  | 'cut-away'
  | 'add'
  | 'extend-cut'
  | 'parallel-line'
  | 'facing'
  | 'style-line'
  | 'pocket-mark'
  | 'pocket-piece'
  | 'new-piece';

export interface DrawSuggestion {
  action: DrawAction;
  /** "Cut into two pieces". */
  title: string;
  /** One line on what will happen. */
  detail: string;
  pieceId: string | null;
  /** The line or shape the action uses (canvas mm) — may differ from what was drawn (extended, made parallel). */
  nodes: Node[];
  closed: boolean;
  /** Extra numbers the UI can show or let the user type (distance from the seam, …). */
  meta?: { edge?: string; distanceMm?: number; areaChangeMm2?: number };
}

export interface DrawContext {
  pieces: readonly { piece: Piece; offset: Pt }[];
  /** Pick distance (mm) for pulling ends onto seams. */
  snapMm: number;
  /** Prefer this piece when the drawing touches several. */
  selectedId?: string | null;
  /** Human seam names (`hem` → "hem"). */
  edgeLabel?: (name: string) => string;
}

export interface DrawReading {
  stroke: CleanStroke;
  /** The stroke with its ends pulled onto seams (canvas mm). */
  nodes: Node[];
  pieceId: string | null;
  /** Ends that landed on a seam, with the seam's name. */
  ends: { start: string | null; end: string | null };
  suggestions: DrawSuggestion[];
}

const shiftNodes = (nodes: readonly Node[], d: Pt): Node[] =>
  nodes.map((n) => ({
    ...n,
    x: n.x + d.x,
    y: n.y + d.y,
    in: n.in ? add(n.in, d) : null,
    out: n.out ? add(n.out, d) : null,
  }));

function moveEnd(nodes: Node[], which: 0 | -1, p: Pt): Node[] {
  const out = nodes.map((n) => ({ ...n }));
  const i = which === 0 ? 0 : out.length - 1;
  const n = out[i]!;
  const d = sub(p, n);
  out[i] = {
    ...n,
    x: p.x,
    y: p.y,
    in: n.in ? add(n.in, d) : null,
    out: n.out ? add(n.out, d) : null,
  };
  return out;
}

const pct = (n: number) => Math.round(n * 100);

/**
 * Reads a cleaned stroke against the pieces on the canvas and ranks what it could be for. The first
 * suggestion is the editor's best guess.
 */
export function readDrawing(stroke: CleanStroke, ctx: DrawContext): DrawReading {
  const label = ctx.edgeLabel ?? ((n: string) => n.replaceAll('_', ' '));
  const pts = stroke.closed ? flattenPath(stroke.nodes).outline : flattenOpen(stroke.nodes);
  // The piece the drawing is about: most points inside (or the touched / selected one).
  type Cand = {
    piece: Piece;
    offset: Pt;
    flat: Pt[];
    inside: number;
    startD: number;
    endD: number;
  };
  const cands: Cand[] = ctx.pieces.map(({ piece, offset }) => {
    const flat = piece.outline.map((p) => add(p, offset));
    const path = ensurePath(piece);
    const local = (p: Pt) => sub(p, offset);
    return {
      piece,
      offset,
      flat,
      inside: pts.filter((p) => pointInPolygon(p, flat)).length / Math.max(1, pts.length),
      startD: nearestOnPath(path, local(pts[0]!)).d,
      endD: nearestOnPath(path, local(pts[pts.length - 1]!)).d,
    };
  });
  const touching = (c: Cand) => c.inside > 0.02 || c.startD <= ctx.snapMm || c.endD <= ctx.snapMm;
  const ranked = cands
    .filter(touching)
    .sort(
      (a, b) =>
        Number(b.piece.pieceId === ctx.selectedId) - Number(a.piece.pieceId === ctx.selectedId) ||
        b.inside - a.inside ||
        Math.min(a.startD, a.endD) - Math.min(b.startD, b.endD),
    );
  const target = ranked[0] ?? null;
  const suggestions: DrawSuggestion[] = [];
  let nodes = stroke.nodes.map((n) => ({ ...n }));
  const ends = { start: null as string | null, end: null as string | null };

  if (!target) {
    if (stroke.closed)
      suggestions.push({
        action: 'new-piece',
        title: 'Make a new piece from this shape',
        detail: 'A patch pocket, appliqué or extra panel, with seam allowance.',
        pieceId: null,
        nodes,
        closed: true,
      });
    return { stroke, nodes, pieceId: null, ends, suggestions };
  }
  const { piece, offset, flat } = target;
  const id = piece.pieceId;
  const path = ensurePath(piece);
  const local = (ns: readonly Node[]) => shiftNodes(ns, mul(offset, -1));
  const canvas = (ns: readonly Node[]) => shiftNodes(ns, offset);

  if (stroke.closed) {
    if (target.inside > 0.9) {
      suggestions.push(
        {
          action: 'pocket-mark',
          title: 'Mark a pocket position',
          detail: `Keep the ${stroke.label.toLowerCase()} as a placement mark on ${piece.name}.`,
          pieceId: id,
          nodes,
          closed: true,
        },
        {
          action: 'pocket-piece',
          title: 'Make a pocket piece from it',
          detail: 'A new patch-pocket piece of this shape, plus the placement mark.',
          pieceId: id,
          nodes,
          closed: true,
        },
        {
          action: 'style-line',
          title: 'Keep as a drawn line',
          detail: 'A marking only; the piece does not change.',
          pieceId: id,
          nodes,
          closed: true,
        },
      );
    } else {
      suggestions.push({
        action: 'new-piece',
        title: 'Make a new piece from this shape',
        detail: 'A separate piece with seam allowance.',
        pieceId: null,
        nodes,
        closed: true,
      });
    }
    return { stroke, nodes, pieceId: id, ends, suggestions };
  }

  // Drawing past the edge is normal: ends beyond the outline are trimmed back to it.
  {
    const loc = flattenOpen(nodes).map((p) => sub(p, offset));
    const outside = (p: Pt) =>
      !pointInPolygon(p, piece.outline) && nearestOnPath(path, p).d > ctx.snapMm;
    const outS = outside(loc[0]!);
    const outE = outside(loc[loc.length - 1]!);
    if ((outS || outE) && loc.some((p) => pointInPolygon(p, piece.outline))) {
      const trimmed = trimToOutline(loc, piece.outline, outS, outE);
      if (trimmed && polylineLength(trimmed) > 2)
        nodes = shiftNodes(nodesFromPolyline(trimmed, 0.4), offset);
    }
  }
  // Pull the ends onto the seam line when close.
  const first = nodes[0]!;
  const last = nodes[nodes.length - 1]!;
  const sNear = nearestOnPath(path, sub(first, offset));
  const eNear = nearestOnPath(path, sub(last, offset));
  const pull = (near: typeof sNear) => {
    // Prefer a corner when one is close.
    const corner = path.findIndex((n) => dist(n, near.point) <= ctx.snapMm * 0.8);
    return corner >= 0 ? { x: path[corner]!.x, y: path[corner]!.y } : near.point;
  };
  const startOn = sNear.d <= ctx.snapMm;
  const endOn = eNear.d <= ctx.snapMm;
  if (startOn) {
    nodes = moveEnd(nodes, 0, add(pull(sNear), offset));
    ends.start = path[sNear.seg]?.seg || null;
  }
  if (endOn) {
    nodes = moveEnd(nodes, -1, add(pull(eNear), offset));
    ends.end = path[eNear.seg]?.seg || null;
  }
  const line = flattenOpen(nodes);
  const mid = line.slice(Math.floor(line.length * 0.15), Math.ceil(line.length * 0.85) + 1);
  const midInside = mid.filter((p) => pointInPolygon(p, flat)).length / Math.max(1, mid.length);

  if (startOn && endOn && dist(nodes[0]!, nodes[nodes.length - 1]!) > 2) {
    if (midInside >= 0.6) {
      const trial = splitPiece(piece, local(nodes), {
        seamName: 'style_seam_0',
        newPieceId: 'pat_trial00000',
      });
      const total = Math.abs(polygonArea(piece.outline));
      const smallShare = trial
        ? Math.abs(polygonArea(trial.added.outline)) / Math.max(1, total)
        : 0;
      const sameSeam = ends.start && ends.start === ends.end;
      const cut: DrawSuggestion = {
        action: 'cut',
        title: 'Cut into two pieces',
        detail: trial
          ? `New seam ${(trial.seamLengthMm / 10).toFixed(1)} cm; the smaller part becomes “${uniqueName(
              trial.added.name,
              ctx.pieces.map((x) => x.piece),
            )}”. Matching notches added.`
          : 'Split the piece along the line.',
        pieceId: id,
        nodes,
        closed: false,
      };
      const away: DrawSuggestion = {
        action: 'cut-away',
        title: sameSeam ? `Reshape the ${label(ends.start!)}` : 'Cut this part away',
        detail: `Remove the smaller side (${pct(smallShare)} % of the piece) and keep the rest.`,
        pieceId: id,
        nodes,
        closed: false,
      };
      const style: DrawSuggestion = {
        action: 'style-line',
        title: 'Keep as a style line',
        detail: 'A marking (topstitching, design line); the piece does not change.',
        pieceId: id,
        nodes,
        closed: false,
      };
      if (trial)
        suggestions.push(...(sameSeam || smallShare < 0.12 ? [away, cut] : [cut, away]), style);
      else suggestions.push(style);
    } else {
      const res = reshapePiece(piece, local(nodes));
      suggestions.push(
        {
          action: 'add',
          title:
            ends.start && ends.start === ends.end
              ? `Extend the ${label(ends.start)}`
              : 'Add this shape to the piece',
          detail: res
            ? `Adds ${(res.areaChangeMm2 / 100).toFixed(0)} cm² — the outline follows your line.`
            : 'The outline follows your line.',
          pieceId: id,
          nodes,
          closed: false,
          meta: res ? { areaChangeMm2: res.areaChangeMm2 } : {},
        },
        {
          action: 'style-line',
          title: 'Keep as a drawn line',
          detail: 'A marking only.',
          pieceId: id,
          nodes,
          closed: false,
        },
      );
    }
    return { stroke, nodes, pieceId: id, ends, suggestions };
  }

  // Inside the piece, not from seam to seam: an even distance from a seam?
  const locals = line.map((p) => sub(p, offset));
  const samples = locals.filter((_, i) => i % Math.max(1, Math.floor(locals.length / 24)) === 0);
  const near = samples.map((p) => {
    const n = nearestOnPath(path, p);
    return { edge: path[n.seg]?.seg ?? '', d: n.d };
  });
  const counts = new Map<string, number>();
  for (const n of near) counts.set(n.edge, (counts.get(n.edge) ?? 0) + 1);
  const [topEdge, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const ds = near.filter((n) => n.edge === topEdge).map((n) => n.d);
  const mean = ds.reduce((s, d) => s + d, 0) / Math.max(1, ds.length);
  const sd = Math.sqrt(ds.reduce((s, d) => s + (d - mean) ** 2, 0) / Math.max(1, ds.length));
  const parallel =
    topEdge &&
    midInside > 0.8 &&
    topCount / Math.max(1, near.length) >= 0.75 &&
    mean >= 3 &&
    mean <= 200 &&
    sd <= Math.max(2.5, mean * 0.18);
  if (parallel) {
    const distance = mean < 20 ? Math.round(mean) : Math.round(mean / 5) * 5;
    const exact = parallelLine(piece, topEdge, distance);
    if (exact) {
      const ns = canvas(exact);
      const facing =
        topEdge === 'hem' || /neck|armhole|front_edge|centre_front|waist/.test(topEdge);
      suggestions.push(
        {
          action: 'parallel-line',
          title: `Stitch line ${(distance / 10).toFixed(1)} cm from the ${label(topEdge)}`,
          detail: 'Made exactly even along the whole seam; kept as a marking.',
          pieceId: id,
          nodes: ns,
          closed: false,
          meta: { edge: topEdge, distanceMm: distance },
        },
        {
          action: 'facing',
          title: `Make a ${label(topEdge)} facing`,
          detail: `A new facing piece ${(distance / 10).toFixed(1)} cm deep, shaped like the ${label(topEdge)}; this piece stays as it is.`,
          pieceId: id,
          nodes: ns,
          closed: false,
          meta: { edge: topEdge, distanceMm: distance },
        },
        {
          action: 'extend-cut',
          title: 'Cut the piece along it',
          detail: `Split into two pieces ${(distance / 10).toFixed(1)} cm from the ${label(topEdge)}.`,
          pieceId: id,
          nodes: ns,
          closed: false,
          meta: { edge: topEdge, distanceMm: distance },
        },
      );
      if (facing) [suggestions[0], suggestions[1]] = [suggestions[1]!, suggestions[0]!];
      suggestions.push({
        action: 'style-line',
        title: 'Keep the line as I drew it',
        detail: 'A marking only.',
        pieceId: id,
        nodes,
        closed: false,
      });
      return { stroke, nodes, pieceId: id, ends, suggestions };
    }
  }

  // Nearly across: offer to finish the line to the seams and cut.
  const extended =
    midInside > 0.6
      ? fitToOutline(locals, piece.outline, Math.max(40, polylineLength(locals) * 0.6))
      : null;
  const ext = extended ? canvas(nodesFromPolyline(extended, 0.6)) : null;
  const gapStart = extended ? dist(extended[0]!, locals[0]!) : Infinity;
  const gapEnd = extended
    ? dist(extended[extended.length - 1]!, locals[locals.length - 1]!)
    : Infinity;
  const nearlyAcross =
    ext && Math.max(gapStart, gapEnd) <= Math.max(25, polylineLength(locals) * 0.25);
  const style: DrawSuggestion = {
    action: 'style-line',
    title: 'Keep as a style line',
    detail: 'A marking (topstitching, design line, placement); the piece does not change.',
    pieceId: id,
    nodes,
    closed: false,
  };
  if (ext) {
    const cut: DrawSuggestion = {
      action: 'extend-cut',
      title: 'Finish the line to the seams and cut',
      detail: `The line is extended to the edges (${((gapStart + gapEnd) / 10).toFixed(1)} cm added) and the piece is split along it.`,
      pieceId: id,
      nodes: ext,
      closed: false,
    };
    suggestions.push(...(nearlyAcross ? [cut, style] : [style, cut]));
  } else suggestions.push(style);
  return { stroke, nodes, pieceId: id, ends, suggestions };
}

/** A straight cut across a piece: the part of the line inside the piece, seam to seam (canvas mm). */
export function cutAcross(piece: Piece, offset: Pt, a: Pt, b: Pt): Node[] | null {
  const flat = piece.outline;
  const la = sub(a, offset);
  const lb = sub(b, offset);
  const d = norm(sub(lb, la));
  const far = 100000;
  const clipped = fitToOutline([sub(la, mul(d, 0)), lb], flat, far);
  if (!clipped) return null;
  return [
    node(rp(add(clipped[0]!, offset)), ''),
    node(rp(add(clipped[clipped.length - 1]!, offset)), ''),
  ];
}
