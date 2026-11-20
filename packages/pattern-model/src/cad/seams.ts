import type { PathNode, PatternPiece } from '@ai-designer/garment-model';

import { add, dist, dot, lerp, mul, norm, type Pt, sub } from './bezier.js';
import { polygonCentroid, polylineLength } from './ops.js';
import {
  edgeSegments,
  ensurePath,
  flattenPath,
  pathEdgeLength,
  pieceBounds,
  segCubic,
  segPoint,
  setEdgeLength,
  withPath,
} from './path.js';

/**
 * Linked editing (ADR-069): which seams sew together, which pieces belong together, walking one
 * seam along its partner, and the pattern-maker's finishing touches — square corners and curves
 * that run smoothly across a seam. Pure functions; piece coordinates in mm.
 */

type Piece = PatternPiece;
type Node = PathNode;

const r1 = (v: number) => Math.round(v * 10) / 10;

// ── which pieces and seams belong together ──────────────────────────────────

/** Template of a piece, or of the drafted piece it was cut from. */
export const templateOf = (p: Pick<Piece, 'draft' | 'partOf'>): string | null =>
  p.draft?.template ?? p.partOf ?? null;

const prefixOf = (t: string) => (t.includes('.') ? t.slice(0, t.indexOf('.') + 1) : '');
const baseOf = (t: string) => t.slice(t.lastIndexOf('.') + 1);

/** front ↔ back counterpart of a template (`bodice_front` → `bodice_back`), or null. */
export function counterpartTemplate(t: string): string | null {
  const b = baseOf(t);
  const swapped = b.includes('front')
    ? b.replace('front', 'back')
    : b.includes('back')
      ? b.replace('back', 'front')
      : null;
  return swapped ? prefixOf(t) + swapped : null;
}

/**
 * Pieces that change together when "Linked" is on: the front and back of the same part (bodice,
 * skirt, trouser leg…) and the parts cut from them.
 */
export function linkedPieces(pieces: readonly Piece[], pieceId: string): Piece[] {
  const me = pieces.find((p) => p.pieceId === pieceId);
  const t = me ? templateOf(me) : null;
  if (!me || !t) return [];
  const other = counterpartTemplate(t);
  return pieces.filter((p) => {
    if (p.pieceId === pieceId) return false;
    const pt = templateOf(p);
    return pt === other;
  });
}

export interface SeamRef {
  pieceId: string;
  edge: string;
}

export interface SeamPair {
  id: string;
  /** "Side seams" */
  label: string;
  a: SeamRef[];
  b: SeamRef[];
  lengthA: number;
  lengthB: number;
  /** b − a (mm). */
  difference: number;
  /** Acceptable b − a. */
  range: [number, number];
  status: 'ok' | 'warning' | 'error';
  /** Sewn to a seam made of several pieces (armhole → sleeve cap): shown, not auto-matched. */
  multi: boolean;
  hint: string;
}

interface PairDef {
  id: string;
  label: string;
  a: { t: string[]; edge: string }[];
  b: { t: string[]; edge: string }[];
  range: [number, number];
  hint: string;
}

const F = ['bodice_front', 'front'];
const B = ['bodice_back', 'back'];
const DEFS: PairDef[] = [
  {
    id: 'side',
    label: 'Side seams',
    a: [{ t: F, edge: 'side' }],
    b: [{ t: B, edge: 'side' }],
    range: [-3, 3],
    hint: 'Front and back side seams are sewn together: same length.',
  },
  {
    id: 'shoulder',
    label: 'Shoulder seams',
    a: [{ t: F, edge: 'shoulder' }],
    b: [{ t: ['yoke', ...B], edge: 'shoulder' }],
    range: [-2, 6],
    hint: 'The back shoulder may be up to 6 mm longer (eased in).',
  },
  {
    id: 'underarm',
    label: 'Sleeve underarm',
    a: [{ t: ['sleeve'], edge: 'underarm_front' }],
    b: [{ t: ['sleeve'], edge: 'underarm_back' }],
    range: [-3, 3],
    hint: 'Both underarm edges of the sleeve are sewn together.',
  },
  {
    id: 'skirt_side',
    label: 'Skirt side seams',
    a: [{ t: ['skirt_front'], edge: 'side' }],
    b: [{ t: ['skirt_back'], edge: 'side' }],
    range: [-4, 4],
    hint: 'Front and back skirt side seams are sewn together.',
  },
  {
    id: 'waist_front',
    label: 'Front waist (bodice ↔ skirt)',
    a: [{ t: ['bodice_front'], edge: 'waist' }],
    b: [{ t: ['skirt_front'], edge: 'waist' }],
    range: [-6, 6],
    hint: 'Bodice and skirt waists match once darts and gathers are sewn.',
  },
  {
    id: 'waist_back',
    label: 'Back waist (bodice ↔ skirt)',
    a: [{ t: ['bodice_back'], edge: 'waist' }],
    b: [{ t: ['skirt_back'], edge: 'waist' }],
    range: [-6, 6],
    hint: 'Bodice and skirt waists match once darts and gathers are sewn.',
  },
  {
    id: 'inseam',
    label: 'Inseams',
    a: [{ t: ['trouser_front'], edge: 'inseam' }],
    b: [{ t: ['trouser_back'], edge: 'inseam' }],
    range: [-15, 3],
    hint: 'The back inseam may be slightly shorter (stretched when sewing).',
  },
  {
    id: 'outseam',
    label: 'Outseams',
    a: [{ t: ['trouser_front'], edge: 'outseam' }],
    b: [{ t: ['trouser_back'], edge: 'outseam' }],
    range: [-5, 5],
    hint: 'Front and back side seams must match.',
  },
  {
    id: 'cap',
    label: 'Armhole ↔ sleeve cap',
    a: [
      { t: F, edge: 'armhole' },
      { t: B, edge: 'armhole' },
    ],
    b: [{ t: ['sleeve'], edge: 'cap' }],
    range: [0, 45],
    hint: 'The sleeve cap is a little longer than the armhole (ease).',
  },
  {
    id: 'cuff',
    label: 'Sleeve hem ↔ cuff',
    a: [{ t: ['sleeve'], edge: 'hem' }],
    b: [{ t: ['cuff', 'sleeve_band'], edge: 'top' }],
    range: [-3, 25],
    hint: 'The cuff or band goes round the sleeve hem (a shirt cuff overlaps up to 2.5 cm).',
  },
  {
    id: 'collar',
    label: 'Neckline ↔ collar',
    a: [
      { t: F, edge: 'neck' },
      { t: B, edge: 'neck' },
    ],
    b: [{ t: ['collar_stand', 'collar_band', 'collar'], edge: 'neck' }],
    range: [-8, 4],
    hint: 'The collar neck edge equals the half neckline.',
  },
];

/** Length of a seam (seam line, minus what darts and gathers take up). */
export function seamLength(piece: Piece, edge: string): number {
  const path = ensurePath(piece);
  const intake = piece.edges?.find((e) => e.name === edge)?.intakeMm ?? 0;
  return pathEdgeLength(path, edge) - intake;
}

const hasEdge = (p: Piece, edge: string) => ensurePath(p).some((n) => n.seg === edge);

/** Every pair of seams the editor knows sew together, with their lengths and whether they fit. */
export function seamPairs(pieces: readonly Piece[]): SeamPair[] {
  const out: SeamPair[] = [];
  const prefixes = new Set(
    pieces
      .map((p) => templateOf(p))
      .filter((t): t is string => !!t)
      .map(prefixOf),
  );
  for (const pre of prefixes) {
    const resolveSide = (terms: PairDef['a']): SeamRef[] | null => {
      const refs: SeamRef[] = [];
      for (const term of terms) {
        const tpl = term.t
          .map((x) => pre + x)
          .find((x) => pieces.some((p) => p.draft?.template === x));
        if (!tpl) return null;
        let own = pieces.filter((p) => templateOf(p) === tpl && hasEdge(p, term.edge));
        // A split pair (ADR-086): each side sews to its own half; check the left one.
        if (own.some((p) => p.side)) own = own.filter((p) => p.side !== 'right');
        if (!own.length) return null;
        refs.push(...own.map((p) => ({ pieceId: p.pieceId, edge: term.edge })));
      }
      return refs;
    };
    for (const d of DEFS) {
      const a = resolveSide(d.a);
      const b = resolveSide(d.b);
      if (!a || !b) continue;
      out.push(
        pairOf(
          pieces,
          `${pre}${d.id}`,
          d.label,
          a,
          b,
          d.range,
          d.hint,
          d.a.length > 1 || d.b.length > 1,
        ),
      );
    }
  }
  // Seams made by cutting a piece (ADR-068): the same name on exactly two pieces.
  const byName = new Map<string, SeamRef[]>();
  for (const p of pieces)
    for (const n of new Set(ensurePath(p).map((x) => x.seg)))
      if (/^style_seam_\d+$/.test(n))
        byName.set(n, [...(byName.get(n) ?? []), { pieceId: p.pieceId, edge: n }]);
  for (const [name, refs] of byName)
    if (refs.length === 2)
      out.push(
        pairOf(
          pieces,
          name,
          `Style seam ${name.slice(11)}`,
          [refs[0]!],
          [refs[1]!],
          [-2, 2],
          'The two parts of a cut piece sew back together.',
          false,
        ),
      );
  return out;
}

function pairOf(
  pieces: readonly Piece[],
  id: string,
  label: string,
  a: SeamRef[],
  b: SeamRef[],
  range: [number, number],
  hint: string,
  multi: boolean,
): SeamPair {
  const len = (refs: SeamRef[]) =>
    refs.reduce(
      (s, r) =>
        s +
        seamLength(
          pieces.find((p) => p.pieceId === r.pieceId)!,
          r.edge,
        ),
      0,
    );
  const la = len(a);
  const lb = len(b);
  const d = lb - la;
  const span = Math.max(4, range[1] - range[0]);
  const status =
    d >= range[0] && d <= range[1]
      ? 'ok'
      : d >= range[0] - span && d <= range[1] + span
        ? 'warning'
        : 'error';
  return {
    id,
    label,
    a,
    b,
    lengthA: r1(la),
    lengthB: r1(lb),
    difference: r1(d),
    range,
    status,
    multi: multi || a.length > 1 || b.length > 1,
    hint,
  };
}

/** Pairs a seam of a piece belongs to. */
export function pairsOf(pairs: readonly SeamPair[], ref: SeamRef): SeamPair[] {
  const same = (r: SeamRef) => r.pieceId === ref.pieceId && r.edge === ref.edge;
  return pairs.filter((p) => p.a.some(same) || p.b.some(same));
}

// ── seam geometry: ends, walking, notches ───────────────────────────────────

/** Which side of the piece its centre line (fold, centre front/back) is on. */
export function centreSide(piece: Piece): 'left' | 'right' {
  const b = pieceBounds(piece);
  if (piece.foldLine)
    return (piece.foldLine.from.x + piece.foldLine.to.x) / 2 < b.cx ? 'left' : 'right';
  const path = ensurePath(piece);
  const xs: number[] = [];
  path.forEach((n, i) => {
    if (/centre|center|cf|cb|fold/.test(n.seg)) xs.push(n.x, path[(i + 1) % path.length]!.x);
  });
  if (xs.length) return xs.reduce((s, x) => s + x, 0) / xs.length < b.cx ? 'left' : 'right';
  return 'left';
}

/**
 * Points along a seam (seam line), from its "first" end: the upper end of an up-and-down seam, the
 * end nearer the centre line of a crosswise one. Matching seams start at matching ends.
 */
export function seamPoints(piece: Piece, edge: string): { points: Pt[]; reversed: boolean } | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  if (!segs.length) return null;
  const pts: Pt[] = [];
  for (const i of segs) {
    const c = segCubic(path, i);
    const n = c ? 24 : 1;
    for (let k = pts.length ? 1 : 0; k <= n; k++) pts.push(segPoint(path, i, k / n));
  }
  const s = pts[0]!;
  const e = pts[pts.length - 1]!;
  const upright = Math.abs(e.y - s.y) >= Math.abs(e.x - s.x);
  let first: 'start' | 'end';
  if (upright) first = s.y <= e.y ? 'start' : 'end';
  else {
    const left = centreSide(piece) === 'left';
    first = (left ? s.x <= e.x : s.x >= e.x) ? 'start' : 'end';
  }
  return first === 'start'
    ? { points: pts, reversed: false }
    : { points: [...pts].reverse(), reversed: true };
}

function atLength(pts: readonly Pt[], s: number): { p: Pt; t: Pt } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1]!, pts[i]!);
    if (acc + d >= s || i === pts.length - 1) {
      const f = d ? Math.min(1, Math.max(0, (s - acc) / d)) : 0;
      return { p: lerp(pts[i - 1]!, pts[i]!, f), t: norm(sub(pts[i]!, pts[i - 1]!)) };
    }
    acc += d;
  }
  return { p: pts[0]!, t: { x: 1, y: 0 } };
}

/** Distance along a seam (from its first end) of each notch on it. */
export function notchesAlong(piece: Piece, edge: string, tolMm = 2.5): number[] {
  const sp = seamPoints(piece, edge);
  if (!sp) return [];
  const out: number[] = [];
  for (const n of piece.notches) {
    let acc = 0;
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < sp.points.length; i++) {
      const a = sp.points[i - 1]!;
      const b = sp.points[i]!;
      const ab = sub(b, a);
      const L = Math.hypot(ab.x, ab.y) || 1;
      const t = Math.min(1, Math.max(0, dot(sub(n, a), ab) / (L * L)));
      const d = dist(lerp(a, b, t), n);
      if (d < best.d) best = { d, s: acc + t * L };
      acc += L;
    }
    if (best.d <= tolMm) out.push(r1(best.s));
  }
  return out.sort((x, y) => x - y);
}

export type Xform = (p: Pt) => Pt;

/**
 * Walking a seam: where piece B sits when its seam is laid along piece A's, matched at `s` mm from
 * the first end of both (B is turned to follow A's seam there, and flipped to lie on the far side).
 */
export function walkTransform(
  a: Piece,
  edgeA: string,
  b: Piece,
  edgeB: string,
  s: number,
): Xform | null {
  const sa = seamPoints(a, edgeA);
  const sb = seamPoints(b, edgeB);
  if (!sa || !sb) return null;
  const la = polylineLength(sa.points);
  const lb = polylineLength(sb.points);
  const pa = atLength(sa.points, Math.min(la, s));
  const pb = atLength(sb.points, Math.min(lb, s));
  const ang = Math.atan2(pa.t.y, pa.t.x) - Math.atan2(pb.t.y, pb.t.x);
  const c = Math.cos(ang);
  const si = Math.sin(ang);
  const rot: Xform = (p) => {
    const q = sub(p, pb.p);
    return add(pa.p, { x: q.x * c - q.y * si, y: q.x * si + q.y * c });
  };
  const side = (p: Pt) => pa.t.x * (p.y - pa.p.y) - pa.t.y * (p.x - pa.p.x);
  const ca = polygonCentroid(a.outline);
  const cb = polygonCentroid(b.outline.map(rot));
  if (Math.sign(side(ca)) !== Math.sign(side(cb))) return rot;
  return (p) => {
    const q = sub(rot(p), pa.p);
    const along = dot(q, pa.t);
    return add(pa.p, sub(mul(pa.t, 2 * along), q));
  };
}

// ── making seams match ──────────────────────────────────────────────────────

/** The end of a seam to move when changing its length: the lower end, or the end away from the centre. */
export function freeEnd(piece: Piece, edge: string): 'start' | 'end' {
  const sp = seamPoints(piece, edge);
  // The "first" end stays (top / centre); the other one moves.
  return !sp || !sp.reversed ? 'end' : 'start';
}

/** Sets a seam to a length by moving its free end along the seam. */
export function matchSeamLength(piece: Piece, edge: string, targetMm: number): Piece {
  const intake = piece.edges?.find((e) => e.name === edge)?.intakeMm ?? 0;
  return setEdgeLength(piece, edge, targetMm + intake, freeEnd(piece, edge));
}

/** The length seam B should have to fit seam A (middle of the pair's allowed range). */
export const fitLength = (pair: SeamPair, side: 'a' | 'b'): number =>
  side === 'b'
    ? pair.lengthA + (pair.range[0] + pair.range[1]) / 2
    : pair.lengthB - (pair.range[0] + pair.range[1]) / 2;

/** Puts notches on seam B where seam A has them (in proportion when the lengths differ). */
export function copyNotches(
  a: Piece,
  edgeA: string,
  b: Piece,
  edgeB: string,
): { piece: Piece; added: number } {
  const sa = seamPoints(a, edgeA);
  const sb = seamPoints(b, edgeB);
  if (!sa || !sb) return { piece: b, added: 0 };
  const la = polylineLength(sa.points);
  const lb = polylineLength(sb.points);
  const k = Math.abs(la - lb) > 3 ? lb / la : 1;
  const have = notchesAlong(b, edgeB);
  const add_: Pt[] = [];
  for (const s of notchesAlong(a, edgeA)) {
    const target = Math.min(lb, s * k);
    if (have.some((h) => Math.abs(h - target) < 3)) continue;
    const p = atLength(sb.points, target).p;
    add_.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
  }
  if (!add_.length) return { piece: b, added: 0 };
  return { piece: { ...b, notches: [...b.notches, ...add_].slice(0, 60) }, added: add_.length };
}

// ── corners: square them, blend curves across a seam ───────────────────────

/** Where a pattern maker squares a curve to a seam (curve, straight seam). */
const SQUARE_RULES: [RegExp, RegExp][] = [
  [/^(armhole|hem|sleeve_hem|cap)$/, /^(side|underarm_front|underarm_back)$/],
  [
    /^(neck|hem|waist|front_neck|back_neck)$/,
    /^(cf|cb|centre_front|centre_back|center_front|center_back|fold)$/,
  ],
  [/^crotch$/, /^inseam$/],
  [/^hem$/, /^(inseam|outseam)$/],
];
const squareRule = (curve: string, line: string) =>
  SQUARE_RULES.some(([c, l]) => c.test(curve) && l.test(line));

export interface CornerInfo {
  /** Node index on the piece's path. */
  index: number;
  point: Pt;
  /** Seam the curve belongs to and the straight seam it meets. */
  curve: string;
  line: string;
  /** Angle between them now (degrees). */
  angle: number;
}

function segDir(path: readonly Node[], i: number, atStart: boolean): Pt {
  const n = path.length;
  const a = path[i]!;
  const b = path[(i + 1) % n]!;
  if (atStart) return norm(sub(a.out ?? b.in ?? b, a));
  return norm(sub(b.in ?? a.out ?? a, b));
}

const angleBetween = (u: Pt, v: Pt) =>
  (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI;

/**
 * Corners where a curve (armhole, neckline, hem, waist) meets a straight seam (side, centre,
 * shoulder) and is not square: a pattern maker trues these to 90° so the curve runs smoothly when
 * the seam is sewn.
 */
export function cornersToSquare(piece: Piece, tolDeg = 2.5): CornerInfo[] {
  const path = ensurePath(piece);
  const n = path.length;
  const out: CornerInfo[] = [];
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    const inSeg = path[prev]!.seg;
    const outSeg = path[i]!.seg;
    if (inSeg === outSeg) continue;
    const inCurved = !!segCubic(path, prev);
    const outCurved = !!segCubic(path, i);
    if (inCurved === outCurved) continue;
    const curve = inCurved ? inSeg : outSeg;
    const line = inCurved ? outSeg : inSeg;
    if (!squareRule(curve, line)) continue;
    const dIn = segDir(path, prev, false); // from node i back along the incoming segment
    const dOut = segDir(path, i, true);
    const angle = angleBetween(dIn, dOut);
    if (Math.abs(angle - 90) > tolDeg && Math.abs(angle - 90) < 40)
      out.push({
        index: i,
        point: { x: path[i]!.x, y: path[i]!.y },
        curve,
        line,
        angle: r1(angle),
      });
  }
  return out;
}

/** Turns the curve's handle at a corner so it meets the straight seam at `targetDeg` (default 90°). */
export function squareCorner(piece: Piece, index: number, targetDeg = 90): Piece | null {
  const path = ensurePath(piece);
  const n = path.length;
  const prev = (index - 1 + n) % n;
  const inCurved = !!segCubic(path, prev);
  const outCurved = !!segCubic(path, index);
  if (inCurved === outCurved) return null;
  const node = path[index]!;
  const lineDir = inCurved ? segDir(path, index, true) : segDir(path, prev, false);
  const curveDir = inCurved ? segDir(path, prev, false) : segDir(path, index, true);
  const other = inCurved ? path[prev]! : path[(index + 1) % n]!;
  const handle = inCurved ? node.in : node.out;
  const L = handle ? dist(handle, node) : dist(node, other) / 3;
  const sign = Math.sign(lineDir.x * curveDir.y - lineDir.y * curveDir.x) || 1;
  const a = (sign * targetDeg * Math.PI) / 180;
  const dir = {
    x: lineDir.x * Math.cos(a) - lineDir.y * Math.sin(a),
    y: lineDir.x * Math.sin(a) + lineDir.y * Math.cos(a),
  };
  const h = {
    x: Math.round((node.x + dir.x * L) * 100) / 100,
    y: Math.round((node.y + dir.y * L) * 100) / 100,
  };
  const next = path.map((p, k) =>
    k === index ? { ...p, smooth: false, ...(inCurved ? { in: h } : { out: h }) } : p,
  );
  return withPath(piece, next);
}

/** Squares the same corner (same two seams meeting) on another piece, e.g. the back's. */
export function matchingCorner(
  piece: Piece,
  corner: Pick<CornerInfo, 'curve' | 'line'>,
): number | null {
  const path = ensurePath(piece);
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const a = path[(i - 1 + n) % n]!.seg;
    const b = path[i]!.seg;
    if ((a === corner.curve && b === corner.line) || (a === corner.line && b === corner.curve))
      return i;
  }
  return null;
}

export interface BlendSpot {
  pairId: string;
  label: string;
  a: { pieceId: string; index: number; curve: string; angle: number };
  b: { pieceId: string; index: number; curve: string; angle: number };
  /** How far the joined curve is from running straight through the seam (degrees). */
  kink: number;
}

/** Path index of the end node of a seam at its "first" or "last" end. */
function seamEndNode(piece: Piece, edge: string, which: 'first' | 'last'): number | null {
  const path = ensurePath(piece);
  const segs = edgeSegments(path, edge);
  const sp = seamPoints(piece, edge);
  if (!segs.length || !sp) return null;
  const startNode = segs[0]!;
  const endNode = (segs[segs.length - 1]! + 1) % path.length;
  const firstIsStart = !sp.reversed;
  return which === 'first'
    ? firstIsStart
      ? startNode
      : endNode
    : firstIsStart
      ? endNode
      : startNode;
}

/** Angle between a seam and the curve leaving it at a node (degrees), and the curve's name. */
function curveAt(
  piece: Piece,
  index: number,
  seam: string,
): { angle: number; curve: string; curveIn: boolean } | null {
  const path = ensurePath(piece);
  const n = path.length;
  const prev = (index - 1 + n) % n;
  const seamIsOut = path[index]!.seg === seam;
  const seamIsIn = path[prev]!.seg === seam;
  if (seamIsOut === seamIsIn) return null;
  const curveIn = seamIsOut;
  const curveSeg = curveIn ? prev : index;
  if (!segCubic(path, curveSeg)) return null;
  const sDir = seamIsOut ? segDir(path, index, true) : segDir(path, prev, false);
  const cDir = curveIn ? segDir(path, prev, false) : segDir(path, index, true);
  return {
    angle: angleBetween(sDir, cDir),
    curve: curveIn ? path[prev]!.seg : path[index]!.seg,
    curveIn,
  };
}

/**
 * Where a curve crosses a seam between two pieces (armhole at the side seam, hem at the side seam,
 * neckline at the shoulder): sewn together, the two curves should run on without a kink.
 */
export function blendSpots(
  pieces: readonly Piece[],
  pairs: readonly SeamPair[],
  tolDeg = 4,
): BlendSpot[] {
  const out: BlendSpot[] = [];
  for (const pair of pairs) {
    if (pair.a.length !== 1 || pair.b.length !== 1) continue;
    const A = pieces.find((p) => p.pieceId === pair.a[0]!.pieceId);
    const B = pieces.find((p) => p.pieceId === pair.b[0]!.pieceId);
    if (!A || !B || A === B) continue;
    for (const which of ['first', 'last'] as const) {
      const ia = seamEndNode(A, pair.a[0]!.edge, which);
      const ib = seamEndNode(B, pair.b[0]!.edge, which);
      if (ia === null || ib === null) continue;
      const ca = curveAt(A, ia, pair.a[0]!.edge);
      const cb = curveAt(B, ib, pair.b[0]!.edge);
      if (!ca || !cb || ca.curve !== cb.curve) continue;
      const kink = Math.abs(ca.angle + cb.angle - 180);
      if (kink > tolDeg && kink < 60)
        out.push({
          pairId: pair.id,
          label: `${cap(ca.curve.replaceAll('_', ' '))} across the ${pair.label.toLowerCase().replace(/s$/, '')}`,
          a: { pieceId: A.pieceId, index: ia, curve: ca.curve, angle: r1(ca.angle) },
          b: { pieceId: B.pieceId, index: ib, curve: cb.curve, angle: r1(cb.angle) },
          kink: r1(kink),
        });
    }
  }
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns both curves at a blend spot so they run on smoothly (angles adding up to 180°). */
export function blendAcross(
  pieces: readonly Piece[],
  spot: BlendSpot,
): { a: Piece; b: Piece } | null {
  const A = pieces.find((p) => p.pieceId === spot.a.pieceId);
  const B = pieces.find((p) => p.pieceId === spot.b.pieceId);
  if (!A || !B) return null;
  const ta = (spot.a.angle + (180 - spot.b.angle)) / 2;
  const tb = 180 - ta;
  const a = squareCorner(A, spot.a.index, ta);
  const b = squareCorner(B, spot.b.index, tb);
  return a && b ? { a, b } : null;
}

/** For previews: the outline of a piece moved by a transform. */
export const movedOutline = (piece: Piece, f: Xform): Pt[] =>
  flattenPath(ensurePath(piece)).outline.map(f);

/**
 * The same place on another piece (linked editing): the same fraction of its width and height,
 * mirrored when the two pieces face opposite ways (centre line on the other side).
 */
export function mapAcross(a: Piece, b: Piece, p: Pt): Pt {
  const ba = pieceBounds(a);
  const bb = pieceBounds(b);
  let fx = (p.x - ba.x) / Math.max(1, ba.width);
  const fy = (p.y - ba.y) / Math.max(1, ba.height);
  if (centreSide(a) !== centreSide(b)) fx = 1 - fx;
  return { x: bb.x + fx * bb.width, y: bb.y + fy * bb.height };
}
