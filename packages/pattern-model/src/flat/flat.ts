import type { PatternEdge, PatternMarking, PatternPiece } from '@ai-designer/garment-model';

import { edgePoints as geomEdgePoints } from '../blocks/geom.js';

import {
  backBand,
  type CollarSpec,
  type CollarStyle,
  collarBack,
  collarFront,
  hoodFace,
  hoodOuter,
  type HoodSpec,
  inset,
  type NeckFrame,
  standBand,
} from './details.js';
import {
  add,
  boundsOf,
  clipSide,
  clipX,
  compose,
  dist,
  distToPoly,
  dot,
  mirrorX,
  mul,
  norm,
  polyLength,
  type Pt,
  rayHit,
  reflect,
  sideOfLine,
  spanAt,
  sub,
  type Warp,
} from './geometry.js';
import { buildLegs, type LegBuild } from './legs.js';
import { type Attach, baseTemplate, type FlatRole, type FlatView, recipeOf } from './recipes.js';

/**
 * Garment flats drawn from the pattern pieces (ADR-065, `docs/plan/11-pattern-flats.md`): front
 * and back technical flats assembled from the seam lines — no AI, every line a measurement of the
 * pieces, so the drawing follows every edit. Coordinates are mm; x = 0 is the centre front/back,
 * y grows downwards from the top of the root piece (the neck point, or the waist of a skirt).
 *
 * Pipeline per view: group the pieces by template → prepare each piece (cut away a grown-on facing,
 * close waist darts) → place the root body piece and attach the others seam to seam (gathers and
 * pleats eased in) → bands along seams → sleeves hung from the armhole (angle solved from the
 * underarm seam length) with their cuffs → pockets on their placement marks → markings → mirror the
 * right half to the left.
 */

export type { FlatRole, FlatView } from './recipes.js';

export interface FlatShape {
  pieceId: string;
  name: string;
  template: string;
  role: FlatRole;
  /** Closed polygon, flat coordinates. */
  points: Pt[];
}

export type FlatLineKind = 'seam' | 'dart' | 'stitch' | 'fold' | 'pleat' | 'gather' | 'zip';

export interface FlatLine {
  kind: FlatLineKind;
  points: Pt[];
  /** Drawn after this many shapes (pieces laid on top later cover it). */
  over: number;
}

export interface FlatMark {
  kind: 'button' | 'buttonhole';
  at: Pt;
  /** Button radius / buttonhole half length (mm). */
  size: number;
  over: number;
}

export interface NotDrawn {
  pieceId: string;
  name: string;
  /** `later`: drawn in a later session of the flats plan; `unknown`: no drafting template. */
  reason: 'later' | 'unknown';
}

export interface FlatDrawing {
  view: FlatView;
  /** Filled shapes in drawing order (later ones cover earlier ones). */
  shapes: FlatShape[];
  lines: FlatLine[];
  marks: FlatMark[];
  bounds: { x: number; y: number; width: number; height: number };
  /** Pieces drawn in this view. */
  drawn: string[];
  /** Sleeve angle from the vertical (degrees), when there are sleeves. */
  sleeveAngle: number | null;
}

export interface FlatOptions {
  /** Which front goes on top: the wearer's `right` (men's) or `left` (women's). */
  overlap?: 'left' | 'right';
  /** Fixed sleeve angle from the vertical (degrees); default: solved from the underarm seam. */
  sleeveAngle?: number;
}

/** `men`/`boys` button right over left, everyone else left over right. */
export const overlapFor = (audience: string | null | undefined): 'left' | 'right' =>
  audience === 'men' || audience === 'boys' ? 'right' : 'left';

// ── pieces ──────────────────────────────────────────────────────────────────

interface Prepared {
  piece: PatternPiece;
  /** Outline after cutting away grown-on facings / lapels (piece coordinates). */
  outline: Pt[];
  /** Darts closed (piece coordinates → piece coordinates). */
  darts: Warp;
  /** Intake taken by closed darts per edge name. */
  closed: Map<string, number>;
  /** Edges with darts on them (open or closed). */
  darted: Set<string>;
  /** x where a grown-on facing was cut away (front edge), or null. */
  clipAt: number | null;
  /** Half of a symmetric piece (cut on fold or as a mirrored pair): drawn twice. */
  half: boolean;
  /** Cut on a fold along the centre line. */
  fold: boolean;
  /** Lapel turned back along the roll line (piece coordinates), drawn over the front. */
  lapel: Pt[] | null;
  /** Roll line of a lapel, or null. */
  roll: [Pt, Pt] | null;
}

const templateKey = (p: PatternPiece): string | null => {
  // (A recipe part has its own template and the piece it was cut from, G5: grouped with that.)
  const t = p.partOf ?? p.draft?.template ?? null;
  return t ? baseTemplate(t) : null;
};

const edgePoints = (piece: Pick<PatternPiece, 'outline'>, e: PatternEdge): Pt[] =>
  geomEdgePoints(piece.outline, e);

const edgeOf = (p: PatternPiece, name: string) => p.edges?.find((e) => e.name === name) ?? null;

function prepare(piece: PatternPiece): Prepared {
  let outline: Pt[] = piece.outline.map((q) => ({ x: q.x, y: q.y }));
  // A grown-on facing (shirt) or lapel (blazer) folds back: keep the piece up to the extension.
  let clipAt: number | null = null;
  // A lapel turns back along its roll line: the part beyond it is mirrored onto the front.
  let lapel: Pt[] | null = null;
  let roll: [Pt, Pt] | null = null;
  const rollMark = (piece.markings ?? []).find(
    (m) => m.kind === 'fold' && /roll/i.test(m.label ?? '') && m.points.length >= 2,
  );
  if (rollMark) {
    const a = rollMark.points[0]!;
    const b = rollMark.points[rollMark.points.length - 1]!;
    const c = mul(
      outline.reduce((m, q) => add(m, q), { x: 0, y: 0 }),
      1 / outline.length,
    );
    const side = sideOfLine(c, a, b) || 1;
    const body = clipSide(outline, a, b, side);
    const far = clipSide(outline, a, b, -side);
    if (body.length >= 3 && far.length >= 3) {
      outline = body;
      lapel = far.map((q) => reflect(q, a, b));
      roll = [a, b];
    }
  }
  const ext = edgeOf(piece, 'neck_ext') ?? edgeOf(piece, 'hem_ext');
  if (!roll && ext && Math.min(...outline.map((q) => q.x)) < -1) {
    const pts = edgePoints(piece, ext);
    const w = Math.max(...pts.map((q) => Math.abs(q.x)));
    if (w > 1 && Math.min(...outline.map((q) => q.x)) < -w - 1) {
      clipAt = -w;
      outline = clipX(outline, -w);
    }
  }
  // Close darts whose legs sit on a horizontal-ish seam (waist, hem, shoulder): the side moves in.
  const closed = new Map<string, number>();
  const darted = new Set<string>();
  const warps: Warp[] = [];
  for (const m of piece.markings ?? []) {
    if (m.kind !== 'dart' || m.points.length !== 3) continue;
    const [l1, apex, l2] = m.points as [Pt, Pt, Pt];
    // Every seam with a dart on it takes its intake up in the dart, not in gathers.
    const on = (piece.edges ?? []).find(
      (x) => distToPoly(mul(add(l1, l2), 0.5), edgePoints(piece, x)) < 3.5,
    );
    if (on) darted.add(on.name);
    if (Math.abs(l1.y - l2.y) > Math.abs(l1.x - l2.x)) continue;
    if (distToPoly(l1, piece.outline) > 3 || distToPoly(l2, piece.outline) > 3) continue;
    const [lf, lm] = Math.abs(l1.x) < Math.abs(l2.x) ? [l1, l2] : [l2, l1];
    const mid = mul(add(l1, l2), 0.5);
    const u = norm(sub(mid, apex));
    const d = dist(mid, apex);
    if (d < 5) continue;
    const v = { x: -u.y, y: u.x };
    const sideM = Math.sign(dot(sub(lm, apex), v));
    const dx = lf.x - lm.x;
    warps.push((p) => {
      const q = sub(p, apex);
      if (Math.sign(dot(q, v)) !== sideM) return p;
      const w = Math.max(0, Math.min(1, dot(q, u) / d));
      return w ? { x: p.x + dx * w, y: p.y } : p;
    });
    const e = (piece.edges ?? []).find((x) => distToPoly(mid, edgePoints(piece, x)) < 3.5);
    if (e) closed.set(e.name, (closed.get(e.name) ?? 0) + Math.abs(dx));
  }
  return {
    piece,
    outline,
    darts: compose(...warps),
    closed,
    darted,
    clipAt,
    half: !!piece.foldLine || piece.mirrored,
    fold:
      !!piece.foldLine && Math.abs(piece.foldLine.from.x) < 1 && Math.abs(piece.foldLine.to.x) < 1,
    lapel,
    roll,
  };
}

// ── groups and placement ────────────────────────────────────────────────────

interface Group {
  key: string;
  parts: Prepared[];
  /** Local (darts closed) → flat right half. */
  place: Warp | null;
}

function groupEdge(
  g: Group,
  name: string,
): { part: Prepared; edge: PatternEdge; pts: Pt[] } | null {
  const runs: { part: Prepared; edge: PatternEdge; pts: Pt[] }[] = [];
  for (const part of g.parts) {
    const e = edgeOf(part.piece, name);
    if (e) runs.push({ part, edge: e, pts: edgePoints(part.piece, e).map(part.darts) });
  }
  if (runs.length < 2) return runs[0] ?? null;
  // G5: a seam cut across by a style line lies on several parts — chain them end to end.
  let pts = [...runs[0]!.pts];
  const rest = runs.slice(1);
  while (rest.length) {
    let best = 0;
    let how = { d: Infinity, rev: false, front: false };
    rest.forEach((r, i) => {
      const a = r.pts[0]!;
      const z = r.pts[r.pts.length - 1]!;
      const head = pts[0]!;
      const tail = pts[pts.length - 1]!;
      for (const [d, rev, front] of [
        [dist(tail, a), false, false],
        [dist(tail, z), true, false],
        [dist(head, z), false, true],
        [dist(head, a), true, true],
      ] as const)
        if (d < how.d) {
          how = { d, rev, front };
          best = i;
        }
    });
    const r = rest.splice(best, 1)[0]!;
    const seg = how.rev ? [...r.pts].reverse() : r.pts;
    pts = how.front ? [...seg, ...pts.slice(1)] : [...pts, ...seg.slice(1)];
  }
  const intake = runs.reduce((t, r) => t + r.edge.intakeMm, 0);
  return { part: runs[0]!.part, edge: { ...runs[0]!.edge, intakeMm: intake }, pts };
}

/** Edge of a placed group in flat coordinates. */
function flatEdge(g: Group, name: string): Pt[] | null {
  const e = groupEdge(g, name);
  return e && g.place ? e.pts.map(g.place) : null;
}

const maxX = (pts: readonly Pt[]) => Math.max(...pts.map((q) => q.x));

/**
 * Ease a gathered or pleated seam in: x is scaled towards the centre line, fully at the seam and
 * less and less across the piece (the fabric flares out below the gathers).
 */
function easeIn(g: Group, edgePts: Pt[], k0: number): Warp {
  if (k0 > 0.995) return (p) => p;
  const a = edgePts[0]!;
  const b = edgePts[edgePts.length - 1]!;
  const n = norm({ x: -(b.y - a.y), y: b.x - a.x });
  const off = (p: Pt) => Math.abs(dot(sub(p, a), n));
  let h = 1;
  for (const part of g.parts) for (const q of part.outline) h = Math.max(h, off(part.darts(q)));
  const kFar = Math.min(1, k0 * 1.4);
  return (p) => {
    const t = Math.min(1, off(p) / h);
    return { x: p.x * (k0 + (kFar - k0) * t), y: p.y };
  };
}

/** Intake of an edge not taken up by closed darts (gathers, pleats). */
function openIntake(g: Group, name: string): number {
  const e = groupEdge(g, name);
  if (!e || e.part.darted.has(name)) return 0;
  const a = e.pts[0]!;
  const b = e.pts[e.pts.length - 1]!;
  if (Math.abs(b.y - a.y) > Math.abs(b.x - a.x)) return 0;
  return Math.max(0, e.edge.intakeMm - (e.part.closed.get(name) ?? 0));
}

function placeRoot(g: Group): void {
  // Ease in the root's own gathers (a pleated skirt's waist) to the finished width.
  for (const part of g.parts)
    for (const e of part.piece.edges ?? []) {
      const extra = openIntake(g, e.name);
      if (extra < 2) continue;
      const pts = edgePoints(part.piece, e).map(part.darts);
      const w = maxX(pts);
      if (w <= extra) continue;
      g.place = easeIn(g, pts, (w - extra) / w);
      return;
    }
  g.place = (p) => p;
}

/** Side pieces placed on a centre piece's seam: [side, centre, side's edge, centre's edge]. */
const SIDE_PANELS = [
  ['skirt_side_front', 'skirt_front', 'side_b', 'side'],
  ['skirt_side_back', 'skirt_back', 'side_b', 'side'],
  ['bodice_side_front', 'bodice_front', 'princess', 'princess'],
  ['bodice_side_back', 'bodice_back', 'princess', 'princess'],
  ['front_side', 'front', 'princess', 'princess'],
  ['back_side', 'back', 'princess', 'princess'],
] as const;

function attachTo(g: Group, a: Attach, parent: Group, groups: Map<string, Group>): boolean {
  const mine = groupEdge(g, a.edge);
  const theirs = flatEdge(parent, a.toEdge);
  if (!mine || !theirs) return false;
  const w = maxX(mine.pts);
  const extra = openIntake(g, a.edge);
  // A centre panel with a side panel is only part of the width the piece below joins.
  const split = SIDE_PANELS.some(([side, centre]) => centre === parent.key && groups.has(side));
  // (A whole piece, one-shoulder, may have its seam on the x < 0 side: measure from the centre.)
  const theirsW = Math.max(...theirs.map((q) => Math.abs(q.x)));
  const target = split ? w - extra : Math.min(theirsW, w - extra);
  const ease =
    w > 1 && target < w - 1 ? easeIn(g, mine.pts, Math.max(0.05, target / w)) : (p: Pt) => p;
  const centre = (pts: Pt[]) => pts.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
  const t = sub(centre(theirs), ease(centre(mine.pts)));
  g.place = (p) => add(ease(p), t);
  return true;
}

/**
 * G4: polar frame of a kali (a cone slice, symmetric about x = 0; a centre kali is its right half):
 * `polar` gives a point's place across the panel (−1 … 1) and its depth below the waist; `hw` the
 * half width the flat draws at a depth (waist as is, flare × 0.6).
 */
function kaliFrame(g: Group) {
  const e = groupEdge(g, 'side');
  if (!e || e.pts.length < 2) return null;
  const a = e.pts[0]!;
  const b = e.pts[e.pts.length - 1]!;
  const [s0, s1] = a.y <= b.y ? [a, b] : [b, a];
  if (Math.abs(s1.x - s0.x) < 0.5 || s0.x < 1) return null;
  const apexY = s0.y - (s0.x * (s1.y - s0.y)) / (s1.x - s0.x);
  const R1 = Math.hypot(s0.x, s0.y - apexY);
  const half = Math.atan2(s0.x, s0.y - apexY);
  return {
    polar: (p: Pt) => ({
      u: Math.atan2(p.x, p.y - apexY) / half,
      d: Math.hypot(p.x, p.y - apexY) - R1,
    }),
    hw: (d: number) => half * (R1 + 0.6 * d),
  };
}

// ── sleeves ─────────────────────────────────────────────────────────────────

interface SleeveBuild {
  poly: Pt[];
  hem: [Pt, Pt];
  dir: Pt;
  angle: number;
}

/** Armhole of the placed body pieces, from the shoulder point down to the underarm. */
function armholeChain(groups: Group[]): Pt[] | null {
  const parts: Pt[][] = [];
  for (const g of groups) {
    const pts = g.place ? flatEdge(g, 'armhole') : null;
    if (!pts || pts.length < 2) continue;
    parts.push(pts[0]!.y <= pts[pts.length - 1]!.y ? pts : [...pts].reverse());
  }
  if (!parts.length) return null;
  parts.sort((p, q) => p[0]!.y - q[0]!.y);
  return parts.flat();
}

function buildSleeve(
  sleeve: PatternPiece,
  chain: Pt[],
  view: FlatView,
  fixed?: number,
  cuff?: PatternPiece,
  /** G7: the under sleeve of a two-piece sleeve (its hem adds to the width). */
  underSleeve?: PatternPiece,
): SleeveBuild | null {
  const cap = edgeOf(sleeve, 'cap');
  const hem = edgeOf(sleeve, 'hem');
  const under = edgeOf(sleeve, view === 'front' ? 'underarm_front' : 'underarm_back');
  if (!cap || !hem) return null;
  const capPts = edgePoints(sleeve, cap);
  const crown = capPts.reduce((m, q) => (q.y < m.y ? q : m));
  const hemPts = edgePoints(sleeve, hem);
  const hemMid = mul(add(hemPts[0]!, hemPts[hemPts.length - 1]!), 0.5);
  const length = dist(crown, hemMid);
  const underHem = underSleeve ? edgeOf(underSleeve, 'hem') : null;
  const underHemLen = underSleeve && underHem ? polyLength(edgePoints(underSleeve, underHem)) : 0;
  let hemHalf = Math.max(20, (polyLength(hemPts) - hem.intakeMm + underHemLen) / 2);
  // A rib cuff or band pulls the hem in to its own length.
  if (cuff) {
    const xs = cuff.outline.map((q) => q.x);
    hemHalf = Math.min(hemHalf, (Math.max(...xs) - Math.min(...xs)) / 2);
  }
  const underLen = under ? polyLength(edgePoints(sleeve, under)) : length * 0.8;
  const p0 = chain[0]!;
  const p3 = chain[chain.length - 1]!;
  const make = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    const dir = { x: Math.sin(r), y: Math.cos(r) };
    const p1 = add(p0, mul(dir, length));
    const p2 = add(p1, mul({ x: -dir.y, y: dir.x }, hemHalf));
    return { dir, p1, p2 };
  };
  // The conventional 30°, opened up until the hem clears the body (short, wide sleeves stand out
  // further) and a long sleeve is not much wider at the hem than at the armhole.
  const topWidth = (dir: Pt) =>
    Math.max(...chain.map((q) => dot(sub(q, p0), { x: -dir.y, y: dir.x })));
  let angle = fixed ?? 30;
  if (fixed === undefined)
    while (
      angle < 75 &&
      (make(angle).p2.x < p3.x + Math.min(underLen, 60) * 0.2 ||
        (length > hemHalf * 2.2 && topWidth(make(angle).dir) < hemHalf * 0.85))
    )
      angle += 0.5;
  const { dir, p1, p2 } = make(angle);
  return { poly: [p0, p1, p2, ...[...chain].reverse().slice(0, -1)], hem: [p1, p2], dir, angle };
}

/** Finished height of a band piece (folded bands count once). */
function bandHeight(p: PatternPiece): number {
  const ys = p.outline.map((q) => q.y);
  const h = Math.max(...ys) - Math.min(...ys);
  const f = p.foldLine;
  if (f && Math.abs(f.from.y - f.to.y) < 1)
    return Math.max(f.from.y - Math.min(...ys), Math.max(...ys) - f.from.y);
  return h;
}

// ── the drawing ─────────────────────────────────────────────────────────────

const cache = new WeakMap<readonly PatternPiece[], Map<string, FlatDrawing>>();

/**
 * How each drawn piece's own coordinates land on a drawing (ADR-083: trims follow the pieces onto
 * the flat). Half pieces have two maps (the right half and its mirror).
 */
const pieceMaps = new WeakMap<FlatDrawing, Map<string, Warp[]>>();

/** Maps from piece mm to the flat for a piece drawn in `d` (empty when it is not drawn). */
export function flatMapsOf(
  d: FlatDrawing,
  pieces: readonly PatternPiece[],
  pieceId: string,
): Warp[] {
  const exact = pieceMaps.get(d)?.get(pieceId);
  if (exact?.length) return exact;
  // Bands, cuffs, collars, pockets: map the piece's box onto each shape drawn for it.
  const piece = pieces.find((p) => p.pieceId === pieceId);
  if (!piece || !piece.outline.length) return [];
  const bx = boundsOf([piece.outline]);
  const out: Warp[] = [];
  for (const sh of d.shapes.filter((x) => x.pieceId === pieceId)) {
    const sb = boundsOf([sh.points]);
    const box =
      (b: typeof sb, sx: number, w: number): Warp =>
      (q) => ({
        x: sx + ((q.x - bx.x) / (bx.width || 1)) * w,
        y: b.y + ((q.y - bx.y) / (bx.height || 1)) * b.height,
      });
    // A piece cut on the fold is drawn opened out: twice as wide as the piece.
    if (piece.foldLine && sb.width > bx.width * 1.6 && sb.width > 1) {
      const mid = sb.x + sb.width / 2;
      const half = box(sb, mid, sb.width / 2);
      out.push(half, (q) => mirrorX(half(q)));
      // Which half the pattern is: keep the side where it is drawn (x ≥ 0 → right).
      if (bx.x + bx.width / 2 < 0) out.reverse();
    } else out.push(box(sb, sb.x, sb.width));
  }
  return out;
}

/** Front or back flat of one garment's pieces (pass the pieces of a single garment). */
export function garmentFlat(
  pieces: readonly PatternPiece[],
  view: FlatView,
  opts: FlatOptions = {},
): FlatDrawing {
  const ck = `${view}|${opts.overlap ?? ''}|${opts.sleeveAngle ?? ''}`;
  const hit = cache.get(pieces)?.get(ck);
  if (hit) return hit;
  const out = draw(pieces, view, opts);
  if (!cache.has(pieces)) cache.set(pieces, new Map());
  cache.get(pieces)!.set(ck, out);
  return out;
}

function draw(pieces: readonly PatternPiece[], view: FlatView, opts: FlatOptions): FlatDrawing {
  const groups = new Map<string, Group>();
  for (const p of pieces) {
    const key = templateKey(p);
    if (!key) continue;
    const r = recipeOf(key);
    if (!r.views.includes(view)) continue;
    // (A waistcoat back cut in lining fabric is still the outside of the garment, G7.)
    if ((p.fabricRole === 'lining' && key !== 'back') || p.fabricRole === 'interfacing') continue;
    if (!groups.has(key)) groups.set(key, { key, parts: [], place: null });
    groups.get(key)!.parts.push(prepare(p));
  }
  const all = [...groups.values()];
  const shapes: FlatShape[] = [];
  const lines: (FlatLine & { solo?: boolean })[] = [];
  const marks: Omit<FlatMark, 'over'>[] = [];
  const drawn = new Set<string>();
  const maps = new Map<string, Warp[]>();

  // 1. Bodies: root, then attach seam to seam until nothing more fits.
  const bodies = all.filter((g) => recipeOf(g.key).role === 'body');
  const root = bodies
    .filter((g) => recipeOf(g.key).root !== undefined)
    .filter((g) => !(recipeOf(g.key).attach ?? []).some((a) => a.to.some((t) => groups.has(t))))
    .sort((a, b) => recipeOf(a.key).root! - recipeOf(b.key).root!)[0];
  const order: Group[] = [];
  if (root) {
    placeRoot(root);
    order.push(root);
    for (let changed = true; changed;) {
      changed = false;
      for (const g of bodies) {
        if (g.place) continue;
        for (const a of recipeOf(g.key).attach ?? []) {
          const parent = a.to.map((t) => groups.get(t)).find((x) => x?.place);
          if (parent && attachTo(g, a, parent, groups)) {
            order.push(g);
            changed = true;
            break;
          }
        }
      }
    }
  }

  // G3: side gores hang from the centre gore's side seam (a rigid turn + move, seam on seam).
  // G3 part 2: princess / corset side panels hang from the centre panel's princess seam.
  const hang = (g: Group, parent: Group, edgeMine: string, edgeTheirs: string): boolean => {
    const theirs = flatEdge(parent, edgeTheirs);
    const mine = groupEdge(g, edgeMine);
    if (!theirs || !mine || theirs.length < 2 || mine.pts.length < 2) return false;
    const byY = (pts: Pt[]) => {
      const a = pts[0]!;
      const b = pts[pts.length - 1]!;
      return a.y <= b.y ? [a, b] : [b, a];
    };
    const [a0, a1] = byY(theirs);
    const [m0, m1] = byY(mine.pts);
    const ang = Math.atan2(a1!.y - a0!.y, a1!.x - a0!.x) - Math.atan2(m1!.y - m0!.y, m1!.x - m0!.x);
    const c = Math.cos(ang);
    const sn = Math.sin(ang);
    const rigid = (p: Pt): Pt => {
      const x = p.x - m0!.x;
      const y = p.y - m0!.y;
      return { x: a0!.x + x * c - y * sn, y: a0!.y + x * sn + y * c };
    };
    // Both seams curve outwards: bend the gore so its seam lies on the centre gore's seam,
    // fully at the seam and fading to nothing at the gore's other side.
    const seamMine = (
      mine.pts[0]!.y <= mine.pts[mine.pts.length - 1]!.y ? mine.pts : [...mine.pts].reverse()
    ).map(rigid);
    const seamTheirs =
      theirs[0]!.y <= theirs[theirs.length - 1]!.y ? theirs : [...theirs].reverse();
    const atFrac = (pts: Pt[], f: number): Pt => {
      const L = polyLength(pts);
      let d = f * L;
      for (let i = 1; i < pts.length; i++) {
        const sl = dist(pts[i - 1]!, pts[i]!);
        if (d <= sl || i === pts.length - 1) {
          const t = sl > 0 ? Math.min(1, d / sl) : 0;
          return add(pts[i - 1]!, mul(sub(pts[i]!, pts[i - 1]!), t));
        }
        d -= sl;
      }
      return pts[pts.length - 1]!;
    };
    const span = Math.max(
      1,
      ...g.parts.flatMap((pt) => pt.outline.map((q) => dist(rigid(pt.darts(q)), seamMine[0]!))),
    );
    // Nearest point of my (rigidly placed) seam and its fraction along the seam.
    const nearest = (q: Pt): { at: Pt; f: number } => {
      const total = polyLength(seamMine);
      let best = { at: seamMine[0]!, f: 0, d: Infinity };
      let run = 0;
      for (let i = 1; i < seamMine.length; i++) {
        const a = seamMine[i - 1]!;
        const b = seamMine[i]!;
        const ab = sub(b, a);
        const L2 = dot(ab, ab) || 1;
        const t = Math.max(0, Math.min(1, dot(sub(q, a), ab) / L2));
        const at = add(a, mul(ab, t));
        const d = dist(q, at);
        if (d < best.d) best = { at, f: (run + t * Math.sqrt(L2)) / Math.max(1, total), d };
        run += Math.sqrt(L2);
      }
      return best;
    };
    g.place = (p) => {
      const q = rigid(p);
      const n = nearest(q);
      const d = sub(atFrac(seamTheirs, n.f), n.at);
      const s = Math.min(1, dist(q, n.at) / (span * 0.6));
      return add(q, mul(d, 1 - s));
    };
    return true;
  };
  for (const [k, to, edgeMine, edgeTheirs] of SIDE_PANELS) {
    const g = groups.get(k);
    const parent = groups.get(to);
    if (!g || g.place || !parent?.place) continue;
    if (hang(g, parent, edgeMine, edgeTheirs)) order.push(g);
  }
  // G4: kalis, drawn as worn — the waist straight across, every kali a trapezoid from its waist
  // width to its hem width (the flare scaled down: a flat does not spread the ghera out flat),
  // side by side from the centre kali to the side: (N − 2) / 4 kalis a quarter, the last halved
  // when the side falls in the middle of a kali.
  const kaliG = groups.get('kali');
  const centreKali = groups.get(view === 'front' ? 'skirt_front' : 'skirt_back');
  if (kaliG && centreKali?.place) {
    const fc = kaliFrame(centreKali);
    const fk = kaliFrame(kaliG);
    if (fc && fk) {
      const base = centreKali.place({ x: 0, y: 0 });
      const at = (
        f: ReturnType<typeof kaliFrame> & object,
        p: Pt,
        offset: (d: number) => number,
      ) => {
        const { u, d } = f.polar(p);
        return { x: base.x + offset(d) + u * f.hw(d), y: base.y + d };
      };
      centreKali.place = (p) => at(fc, p, () => 0);
      const perQuarter = Math.max(0, kaliG.parts[0]!.piece.cutQuantity ?? 0) / 4;
      const whole = Math.floor(perQuarter + 1e-6);
      const halfLast = perQuarter - whole > 0.25;
      for (let i = 0; i < whole + (halfLast ? 1 : 0); i++) {
        const last = i === whole;
        const g: Group =
          i === 0 && !last
            ? kaliG
            : {
                key: 'kali',
                parts: last
                  ? kaliG.parts.map((pt) => ({
                      ...pt,
                      // The half towards the centre (its side_b side, x < 0).
                      outline: clipX(pt.outline.map(mirrorX), 0).map(mirrorX),
                    }))
                  : kaliG.parts,
                place: null,
              };
        g.place = (p) => at(fk, p, (d) => fc.hw(d) + (2 * i + 1) * fk.hw(d));
        order.push(g);
      }
    }
  }
  const right = opts.overlap === 'right';
  const sideUp = (side: 'left' | 'right') => (view === 'front') === (side === 'left');
  const emit = (g: Group, part: Prepared, poly: Pt[], role: FlatRole) => {
    const base = { pieceId: part.piece.pieceId, name: part.piece.name, template: g.key, role };
    const r = { ...base, points: poly };
    // One side of a split pair (ADR-086): drawn on its own side only. The drawing's right half
    // is the wearer's left from the front, the wearer's right from the back.
    if (part.piece.side)
      return [{ ...base, points: sideUp(part.piece.side) ? poly : poly.map(mirrorX) }];
    if (!part.half) return [r];
    // Cut on the fold (or a band): one piece across the centre, no seam down the middle.
    if (part.fold || role === 'band') {
      const whole = unfold(poly);
      if (whole) return [{ ...base, points: whole }];
    }
    const l = { ...base, points: poly.map(mirrorX) };
    // The front on top is drawn last. Right half of the drawing = the wearer's left.
    return view === 'front' && right ? [r, l] : [l, r];
  };

  /** A detail shape across the centre line: one unfolded shape, or a mirrored pair. */
  const detail = (piece: PatternPiece, key: string, role: FlatRole, poly: Pt[], whole: boolean) => {
    const base = { pieceId: piece.pieceId, name: piece.name, template: key, role };
    const one = whole ? unfold(poly) : null;
    shapes.push(
      ...(one
        ? [{ ...base, points: one }]
        : [
            { ...base, points: poly.map(mirrorX) },
            { ...base, points: poly },
          ]),
    );
    drawn.add(piece.pieceId);
  };

  // The neckline the collar, stand and hood are drawn round.
  const neckGroup = order.find((g) => groupEdge(g, 'neck'));
  const neckPts = neckGroup ? flatEdge(neckGroup, 'neck') : null;
  const frame: NeckFrame | null =
    neckPts && neckPts.length >= 2
      ? {
          n:
            Math.abs(neckPts[0]!.x) <= Math.abs(neckPts[neckPts.length - 1]!.x)
              ? neckPts
              : [...neckPts].reverse(),
          backDrop: backDropOf(pieces),
        }
      : null;
  const hoodPiece = groups.get('hood')?.parts[0]?.piece;
  const hood: HoodSpec | null = hoodPiece
    ? {
        height: edgeLength(hoodPiece, 'front') ?? 350,
        depth:
          Math.max(...hoodPiece.outline.map((q) => q.x)) -
          Math.min(...hoodPiece.outline.map((q) => q.x)),
      }
    : null;
  // A hood up behind the head, under the body in the front view.
  if (hood && hoodPiece && frame && view === 'front')
    detail(hoodPiece, 'hood', 'hood', hoodOuter(frame, hood, 'front'), true);

  // Trouser legs (ADR-076): built from both leg pieces, hung from the bodice waist if any.
  const pieceOf = (t: string) =>
    pieces.find((p) => p.draft && baseTemplate(p.draft.template) === t) ?? null;
  const legG = groups.get(view === 'front' ? 'trouser_front' : 'trouser_back');
  let legs: (LegBuild & { at: Pt }) | null = null;
  if (legG) {
    const fp = pieceOf('trouser_front');
    const bp = pieceOf('trouser_back');
    const sf = pieces.filter((p) => templateKey(p) === 'side_front');
    const b = fp && bp ? buildLegs(fp, bp, sf, view) : null;
    if (b) {
      const waistG = order.find((g) => groupEdge(g, 'waist') && !g.key.startsWith('bib'));
      const ws = waistG ? flatEdge(waistG, 'waist') : null;
      const at = ws ? ws.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m)) : { x: 0, y: 0 };
      legs = { ...b, at };
      const place = (p: Pt) => add(b.warp(p), at);
      legG.place = place;
      const sfG = groups.get('side_front');
      if (sfG) sfG.place = place;
    }
  }
  const waistbandPiece = pieceOf('waistband');
  const bandH = waistbandPiece ? bandHeight(waistbandPiece) : 0;
  // A dungaree bib stands on the waistband.
  const bibG = groups.get(view === 'front' ? 'bib_front' : 'bib_back');
  if (bibG && legs) {
    const e = groupEdge(bibG, 'waist');
    if (e) {
      const c = e.pts.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
      const t = sub({ x: legs.at.x, y: legs.at.y - bandH }, c);
      bibG.place = (p) => add(p, t);
      order.push(bibG);
    }
  }
  if (legs && legG) {
    const poly = legs.poly.map((p) => add(p, legs!.at));
    shapes.push(...emit(legG, { ...legG.parts[0]!, half: true, fold: false }, poly, 'body'));
    for (const g of [legG, groups.get('side_front')])
      for (const p of g?.parts ?? []) drawn.add(p.piece.pieceId);
    const crotchY = legs.at.y + legs.crotchY;
    for (const p of legG.parts) {
      const asIs = { ...p, darts: (q: Pt) => q };
      lines.push(
        ...markingLines(asIs, legG.place!)
          // Pleats are pressed down only to the hip; creases are not drawn.
          .filter((l) => l.kind !== 'fold' && l.kind !== 'zip')
          .map((l) =>
            l.kind === 'pleat'
              ? { ...l, points: l.points.filter((q) => q.y <= legs!.at.y + legs!.crotchY * 0.4) }
              : l,
          )
          .filter((l) => l.points.length >= 2)
          .map((l) => ({ ...l, over: shapes.length })),
      );
      marks.push(...markingMarks(asIs, legG.place!));
      // Slant or scoop pocket opening.
      const pe = edgeOf(p.piece, 'pocket');
      if (pe)
        lines.push({
          kind: 'seam',
          points: edgePoints(p.piece, pe).map(legG.place!),
          over: shapes.length,
        });
      // The fly: a J of topstitching on one side of the centre front.
      const zip = (p.piece.markings ?? []).find((m) => m.kind === 'zip');
      if (zip && view === 'front') {
        const len = Math.min(
          Math.abs(zip.points[zip.points.length - 1]!.y - zip.points[0]!.y) + 10,
          crotchY - legs.at.y - 20,
        );
        const fw = 32;
        const y0 = legs.at.y;
        const j = [
          { x: fw, y: y0 },
          { x: fw, y: y0 + len - fw },
          ...Array.from({ length: 7 }, (_, i) => {
            const a = (Math.PI / 2) * (i / 6);
            return { x: fw * Math.cos(a), y: y0 + len - fw + fw * Math.sin(a) };
          }),
        ];
        lines.push({ kind: 'stitch', points: j, over: shapes.length, solo: true });
        for (const k of ['fly_facing', 'fly_shield']) {
          const fp = pieceOf(k);
          if (fp) drawn.add(fp.pieceId);
        }
      }
    }
  }

  const isOverKey = (k: string) => k.startsWith('overskirt_');
  // G6: a circular overskirt drawn as worn — straight waist as wide as the waist it hangs from,
  // widening to the hem with 0.6 of its flare (like kalis).
  for (const key of ['overskirt_front', 'overskirt_back']) {
    const g = groups.get(key);
    if (!g?.place) continue;
    const part = g.parts[0]!;
    const wEdge = edgeOf(part.piece, 'waist');
    if (!wEdge) continue;
    // The waist it hangs from: every shell piece placed at that level (kalis, gores…).
    const mineW = edgePoints(part.piece, wEdge).map(part.darts);
    const cMine = mineW.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
    const base = g.place(cMine);
    const level = order
      .filter((x) => x !== g && x.place && !isOverKey(x.key))
      .flatMap((x) => flatEdge(x, 'waist') ?? [])
      .filter((q) => Math.abs(q.y - base.y) < 20);
    const tw = level.length ? Math.max(...level.map((q) => Math.abs(q.x))) : maxX(mineW);
    const r = part.piece.draft?.inputs?.['radius'];
    if (!r) {
      // Gathered: eased into the whole waist.
      const w = maxX(mineW);
      const ease = w > 1 ? easeIn(g, mineW, Math.max(0.05, Math.min(1, tw / w))) : (q: Pt) => q;
      const t = sub(base, ease(cMine));
      g.place = (p) => add(ease(p), t);
      continue;
    }
    const ang = (q: Pt) => Math.atan2(q.x, q.y + r);
    const sweep = Math.max(...mineW.map((q) => Math.abs(ang(q))));
    const L = part.piece.draft?.inputs?.['length'] ?? 500;
    g.place = (p) => {
      const d = Math.hypot(p.x, p.y + r) - r;
      const u = ang(p) / (sweep || 1);
      const hw = tw + (r * sweep + d * sweep - tw) * 0.6 * Math.min(1, Math.max(0, d / L));
      return { x: base.x + u * hw, y: base.y + d };
    };
  }
  // G6: an open-front overskirt parts towards the hem (its centre-front edges move apart).
  const overFront = groups.get('overskirt_front');
  if (overFront?.place && overFront.parts.some((p) => edgeOf(p.piece, 'front_edge'))) {
    const base = overFront.place;
    const ys = overFront.parts.flatMap((p) => p.outline.map((q) => base(p.darts(q)).y));
    const y0 = Math.min(...ys);
    const span = Math.max(1, Math.max(...ys) - y0);
    const hw = Math.max(
      ...overFront.parts.flatMap((p) => p.outline.map((q) => base(p.darts(q)).x)),
    );
    overFront.place = (p) => {
      const q = base(p);
      const f = Math.max(0, (q.y - y0) / span);
      return { x: q.x + hw * 0.3 * f * f, y: q.y };
    };
  }
  // Lower pieces first so the seam above sits on top of a gathered edge; overlays last (G6).
  const isOver = (g: Group) => g.key.startsWith('overskirt_');
  const drawSeq = [...order].reverse();
  for (const g of [...drawSeq.filter((x) => !isOver(x)), ...drawSeq.filter(isOver)])
    for (const part of g.parts) {
      const w = compose(part.darts, g.place!);
      const poly = part.outline.map(w);
      const copies = emit(g, part, poly, 'body');
      if (part.lapel) {
        const lp = part.lapel.map(w);
        for (const c of copies) {
          shapes.push(c);
          shapes.push({ ...c, role: 'lapel', points: c.points === poly ? lp : lp.map(mirrorX) });
        }
      } else shapes.push(...copies);
      drawn.add(part.piece.pieceId);
      const side = part.piece.side;
      const own = (q: Pt) => (side && !sideUp(side) ? mirrorX(q) : q);
      lines.push(
        ...markingLines(part, w)
          // (A kali's side opening is in one seam only: not drawn on every kali.)
          .filter((l) => !(g.key === 'kali' && l.kind === 'zip'))
          .map((l) => ({
            ...l,
            over: shapes.length,
            // A side piece's lines are its own: not mirrored onto the other side.
            ...(side ? { solo: true, points: l.points.map(own) } : {}),
          })),
      );
      marks.push(...markingMarks(part, w).map((m) => (side ? { ...m, at: own(m.at) } : m)));
    }

  // G5 part 2: recipe panels (ruffle, cascade, godet) along their line on the placed base piece.
  for (const pp of pieces) {
    const t = pp.draft?.template ?? '';
    const kind = pp.draft?.inputs?.['panel'];
    if (kind === undefined || !t.includes('~') || drawn.has(pp.pieceId)) continue;
    const id = t.slice(t.lastIndexOf('~') + 1);
    const g = groups.get(baseTemplate(t.slice(0, t.lastIndexOf('~'))));
    if (!g?.place) continue;
    const part = g.parts.find((x) =>
      (x.piece.markings ?? []).some((m) => (m.label ?? '').endsWith(`[${id}]`)),
    );
    const m = part?.piece.markings?.find((x) => (x.label ?? '').endsWith(`[${id}]`));
    if (!part || !m || m.points.length < 2) continue;
    const w = compose(part.darts, g.place);
    const line = m.points.map(w);
    const depth = pp.draft?.inputs?.['depth'] ?? 100;
    const base = { pieceId: pp.pieceId, name: pp.name, template: t, role: 'band' as FlatRole };
    let poly: Pt[];
    const folds: Pt[][] = [];
    if (kind === 2) {
      // Godet: a flared wedge from the top of the slit, wider than the hem it is set into.
      const apex = line[0]!.y < line[line.length - 1]!.y ? line[0]! : line[line.length - 1]!;
      const hem = apex === line[0] ? line[line.length - 1]! : line[0]!;
      const half = Math.min(depth * 0.35, 160);
      poly = [apex, { x: hem.x + half, y: hem.y + 12 }, { x: hem.x - half, y: hem.y + 12 }];
      folds.push([apex, { x: hem.x, y: hem.y + 12 }]);
    } else {
      const total = polyLength(line);
      const fine = Array.from({ length: 25 }, (_, i) => pointAlong(line, (total * i) / 24));
      const a0 = fine[0]!;
      const a1 = fine[fine.length - 1]!;
      // Hangs down from a level line; off to the side (away from the centre) from a steep one.
      const steep = Math.abs(a1.y - a0.y) > Math.abs(a1.x - a0.x);
      const midX = (a0.x + a1.x) / 2;
      const off = (q: Pt, i: number, d: number): Pt => {
        if (!steep) return { x: q.x, y: q.y + d };
        const p0 = fine[Math.max(0, i - 1)]!;
        const p1 = fine[Math.min(fine.length - 1, i + 1)]!;
        const t = norm(sub(p1, p0));
        let nrm = { x: -t.y, y: t.x };
        if (Math.sign(nrm.x || 1) !== Math.sign(midX || 1)) nrm = mul(nrm, -1);
        return add(q, mul(nrm, d));
      };
      const lower = fine.map((q, i) =>
        off(q, i, kind === 1 ? depth * (1 - 0.7 * (i / 24)) : depth),
      );
      // A little flare at the free edge of a level ruffle.
      const cx = fine.reduce((t2, q) => t2 + q.x, 0) / fine.length;
      const flared = steep ? lower : lower.map((q) => ({ x: cx + (q.x - cx) * 1.08, y: q.y }));
      poly = [...fine, ...[...flared].reverse()];
      const k = Math.max(3, Math.round(total / (kind === 0 ? 45 : 140)));
      const lowLen = polyLength(flared);
      for (let i = 1; i < k; i++) {
        const a = pointAlong(fine, (total * i) / k);
        const b2 = pointAlong(flared, (lowLen * i) / k);
        folds.push(kind === 0 ? [a, add(a, mul(sub(b2, a), 0.25))] : [a, b2]);
      }
    }
    const copies = emit(
      g,
      { ...part, piece: { ...part.piece, pieceId: pp.pieceId, name: pp.name } },
      poly,
      'band',
    ).map((c) => ({ ...c, ...base, points: c.points }));
    shapes.push(...copies);
    // (On a whole piece the lines are its own: not mirrored onto the other half.)
    for (const f of folds)
      lines.push({
        kind: kind === 0 ? 'gather' : 'fold',
        points: f,
        over: shapes.length,
        ...(part.half ? {} : { solo: true }),
      });
    drawn.add(pp.pieceId);
  }

  // 2. Bands along a seam of a placed piece.
  for (const g of all.filter((x) => recipeOf(x.key).role === 'band')) {
    const r = recipeOf(g.key);
    for (const a of r.attach ?? [])
      for (const t of a.to) {
        const parent = groups.get(t);
        const seam = parent?.place ? flatEdge(parent, a.toEdge) : null;
        if (!seam || drawn.has(g.parts[0]!.piece.pieceId)) continue;
        const c = seam.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
        // (Gores and kalis: the band runs across every placed piece of that seam, not only the
        // centre one.)
        const level = order
          .filter((x) => x.place && recipeOf(x.key).role === 'body')
          .flatMap((x) => flatEdge(x, a.toEdge) ?? [])
          .filter((q) => Math.abs(q.y - c.y) < 15 && q.x >= -1);
        const o = [...seam, ...level].reduce((m, q) => (Math.abs(q.x) > Math.abs(m.x) ? q : m));
        const h = bandHeight(g.parts[0]!.piece) * (r.side === 'up' ? -1 : 1);
        // A gathered band (ruffle) flares out a little at its free edge.
        const flare = r.gathered ? Math.abs(h) * 0.35 : 0;
        const poly = [c, o, { x: o.x + flare, y: o.y + h }, { x: c.x, y: c.y + h }];
        const part = { ...g.parts[0]!, half: true };
        shapes.push(...emit(g, part, poly, 'band'));
        if (r.gathered) {
          const n = Math.max(4, Math.round(Math.abs(o.x - c.x) / 14));
          for (let i = 0; i <= n; i++) {
            const q = add(c, mul(sub(o, c), i / n));
            lines.push({
              kind: 'gather',
              points: [q, { x: q.x, y: q.y + Math.sign(h) * 9 }],
              over: shapes.length,
            });
          }
        }
        for (const p of g.parts) drawn.add(p.piece.pieceId);
      }
  }

  // The waistband of trousers sits on the legs.
  const bandG = groups.get('waistband');
  if (bandG && legs && !drawn.has(bandG.parts[0]!.piece.pieceId)) {
    const c = legs.at;
    const o = { x: legs.at.x + legs.waist, y: legs.at.y };
    const poly = [c, o, { x: o.x, y: o.y - bandH }, { x: c.x, y: c.y - bandH }];
    shapes.push(...emit(bandG, { ...bandG.parts[0]!, half: true }, poly, 'band'));
    for (const p of bandG.parts) drawn.add(p.piece.pieceId);
  }
  // Belt loops, the waistband button, eyelets, elastic.
  const bandShape = bandG
    ? shapes.find((x) => x.template === 'waistband' && x.role === 'band')
    : null;
  if (bandG && bandShape) {
    const bp = bandG.parts[0]!.piece;
    const ys = bandShape.points.map((q) => q.y);
    const top = Math.min(...ys);
    const bot = Math.max(...ys);
    const half = Math.max(...bandShape.points.map((q) => q.x));
    const xs = bp.outline.map((q) => q.x);
    const L = Math.max(...xs) - Math.min(...xs);
    const loopAt = (f: number): number | null =>
      view === 'front'
        ? f < 0.25
          ? -(f / 0.25) * half
          : f > 0.75
            ? ((1 - f) / 0.25) * half
            : null
        : f >= 0.25 && f <= 0.75
          ? ((0.5 - f) / 0.25) * half
          : null;
    let loops = 0;
    for (const m of bp.markings ?? []) {
      if (m.kind === 'placement' && pieceOf('belt_loops')) {
        const x = loopAt(m.points[0]!.x / L);
        if (x === null) continue;
        const cx = Math.max(-half + 6, Math.min(half - 6, x));
        const loop = [
          { x: cx - 5, y: top - 4 },
          { x: cx + 5, y: top - 4 },
          { x: cx + 5, y: bot + 4 },
          { x: cx - 5, y: bot + 4 },
        ];
        shapes.push({
          pieceId: pieceOf('belt_loops')!.pieceId,
          name: 'Belt loop',
          template: 'belt_loops',
          role: 'band',
          points: loop,
        });
        loops++;
      }
      if (view === 'front' && m.kind === 'button')
        marks.push({ kind: 'button', at: { x: 0, y: (top + bot) / 2 }, size: 6 });
      if (view === 'front' && m.kind === 'buttonhole' && /eyelet/i.test(m.label ?? ''))
        marks.push({ kind: 'button', at: { x: 14, y: (top + bot) / 2 }, size: 2.5 });
      if (view === 'back' && m.kind === 'gather') {
        for (let x = -half + 6; x <= half - 6; x += 12)
          lines.push({
            kind: 'gather',
            points: [
              { x, y: top + 3 },
              { x, y: bot - 3 },
            ],
            over: shapes.length,
            solo: true,
          });
      }
    }
    if (loops) drawn.add(pieceOf('belt_loops')!.pieceId);
  }
  // Straps of dungarees from the bib over the shoulders (crossing at the back).
  const strapP = pieceOf('strap');
  if (strapP && bibG?.place) {
    const top = flatEdge(bibG, 'top');
    if (top) {
      const outer = top.reduce((m, q) => (q.x > m.x ? q : m));
      const w = strapWidth(strapP);
      const ys = strapP.outline.map((q) => q.y);
      const vis = Math.min((Math.max(...ys) - Math.min(...ys)) * 0.4, 240);
      const base = { x: outer.x - w / 2 - 4, y: outer.y + 6 };
      const dir =
        view === 'front' ? norm({ x: 0.08, y: -1 }) : norm({ x: -(base.x * 1.6) / vis, y: -1 });
      const n = { x: -dir.y, y: dir.x };
      const poly = [
        add(base, mul(n, -w / 2)),
        add(base, mul(n, w / 2)),
        add(add(base, mul(n, w / 2)), mul(dir, vis)),
        add(add(base, mul(n, -w / 2)), mul(dir, vis)),
      ];
      const g = groups.get('strap')!;
      shapes.push(...emit(g, { ...g.parts[0]!, half: true, fold: false }, poly, 'band'));
      lines.push({ kind: 'stitch', points: closeRing(inset(poly, 3)), over: shapes.length });
      drawn.add(strapP.pieceId);
    }
  }
  // G3: dress straps from the top line of a strapless / sweetheart bodice up over the shoulder.
  const dressStrap = pieceOf('dress_strap');
  const topG = order.find((g) => groupEdge(g, 'top'));
  if (dressStrap && topG?.place) {
    const top = flatEdge(topG, 'top');
    if (top?.length) {
      const xs = top.map((q) => q.x);
      const x0 = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * 0.42;
      const at = top.reduce((m, q) => (Math.abs(q.x - x0) < Math.abs(m.x - x0) ? q : m));
      const ys = dressStrap.outline.map((q) => q.y);
      const cut = Math.max(...ys) - Math.min(...ys);
      const w = cut <= 35 ? 6 : 30;
      const ground = topG.place({ x: 0, y: 0 }).y + 10;
      const poly = [
        { x: at.x - w / 2, y: at.y + 2 },
        { x: at.x + w / 2, y: at.y + 2 },
        { x: at.x + w / 2 + 12, y: ground },
        { x: at.x - w / 2 + 12, y: ground },
      ];
      const g = groups.get('dress_strap')!;
      shapes.push(...emit(g, { ...g.parts[0]!, half: true, fold: false }, poly, 'band'));
      drawn.add(dressStrap.pieceId);
    }
  }
  // Wrap ties hanging from the side of the waist.
  const tieP = groups.get('ties')?.parts[0]?.piece;
  if (tieP && root) {
    const waist = flatEdge(root, 'waist');
    if (waist) {
      const at = waist.reduce((m, q) => (q.x > m.x ? q : m));
      const tw = bandHeight(tieP);
      const xs = tieP.outline.map((q) => q.x);
      const len = (Math.max(...xs) - Math.min(...xs)) * 0.22;
      for (const deg of [6, -14]) {
        const r = (deg * Math.PI) / 180;
        const d = { x: Math.sin(r), y: Math.cos(r) };
        const n = { x: -d.y, y: d.x };
        const poly = [
          add(at, mul(n, -tw / 2)),
          add(at, mul(n, tw / 2)),
          add(add(at, mul(n, tw / 2)), mul(d, len)),
          add(add(at, mul(n, -tw / 2)), mul(d, len)),
        ];
        shapes.push({
          pieceId: tieP.pieceId,
          name: tieP.name,
          template: 'ties',
          role: 'band',
          points: poly,
        });
      }
      drawn.add(tieP.pieceId);
    }
  }

  // 3. Sleeves hung from the armhole, cuffs at their hem.
  let sleeveAngle: number | null = null;
  let sleeveHem: { hem: [Pt, Pt]; dir: Pt } | null = null;
  const sleeveParts = groups.get('sleeve')?.parts ?? [];
  const sleeve = sleeveParts[0];
  const chain = sleeve ? armholeChain(order) : null;
  const cuff = ['cuff', 'sleeve_band', 'rib_cuff'].map((k) => groups.get(k)).find(Boolean);
  if (sleeve && chain) {
    const g = groups.get('sleeve')!;
    // ADR-086: a pair split into a left and a right sleeve is drawn one on each side; the drawing's
    // right half is the wearer's left from the front, the wearer's right from the back.
    const left = sleeveParts.find((p) => p.piece.side === 'left');
    const right = sleeveParts.find((p) => p.piece.side === 'right');
    const split = left && right;
    const onRight = split ? (view === 'front' ? left : right) : sleeve;
    const underSleeve = pieces.find((p) => templateKey(p) === 'under_sleeve');
    const s = buildSleeve(
      onRight.piece,
      chain,
      view,
      opts.sleeveAngle,
      cuff?.parts[0]?.piece,
      underSleeve,
    );
    if (s) {
      sleeveAngle = s.angle;
      sleeveHem = { hem: s.hem, dir: s.dir };
      let drawnHem: Pt[] = [s.hem[0], s.hem[1]];
      const draw = (part: Prepared, mirror: boolean) => {
        const b =
          part === onRight
            ? s
            : buildSleeve(part.piece, chain, view, s.angle, cuff?.parts[0]?.piece, underSleeve);
        if (!b) return;
        // The hem as drawn on the pattern (a V, a curve, a scallop), not just its length.
        const poly = withSleeveHem(part.piece, b);
        if (part === onRight) drawnHem = poly.slice(1, poly.length - (b.poly.length - 3));
        const sm = sleeveMap(part.piece, b);
        const base = {
          pieceId: part.piece.pieceId,
          name: part.piece.name,
          template: 'sleeve',
          role: 'sleeve' as const,
        };
        if (split) {
          shapes.push({ ...base, points: mirror ? poly.map(mirrorX) : poly });
          if (sm) maps.set(part.piece.pieceId, [mirror ? (q) => mirrorX(sm(q)) : sm]);
        } else {
          shapes.push(...emit(g, { ...part, half: true }, poly, 'sleeve'));
          if (sm) for (const p of g.parts) maps.set(p.piece.pieceId, [sm, (q) => mirrorX(sm(q))]);
        }
      };
      if (split) {
        draw(onRight, false);
        draw(onRight === left ? right : left, true);
      } else draw(sleeve, false);
      for (const p of g.parts) drawn.add(p.piece.pieceId);
      if (cuff) {
        const h = bandHeight(cuff.parts[0]!.piece);
        // Along the hem as drawn: straight, or following a V / curved hem (a shaped cuff).
        const poly = [...drawnHem.map((q) => add(q, mul(s.dir, h))), ...[...drawnHem].reverse()];
        shapes.push(...emit(cuff, { ...cuff.parts[0]!, half: true }, poly, 'cuff'));
        lines.push({ kind: 'stitch', points: closeRing(inset(poly, 5)), over: shapes.length });
        for (const p of cuff.parts) drawn.add(p.piece.pieceId);
      }
    }
  }

  // 4. Pockets on their placement marks.
  const pockets = all
    .filter((g) => recipeOf(g.key).role === 'pocket')
    .flatMap((g) => g.parts.map((p) => ({ g, p })));
  const used = new Set<string>();
  const flap = groups.get('cargo_flap')?.parts[0]?.piece;
  for (const g of [...order, ...(legG?.place ? [legG] : [])])
    for (const part of g.parts) {
      const w = g === legG ? g.place! : compose(part.darts, g.place!);
      for (const m of part.piece.markings ?? []) {
        if (m.kind !== 'placement' || m.points.length < 2 || !/pocket/i.test(m.label ?? ''))
          continue;
        const words = (m.label ?? '').toLowerCase();
        const pick =
          pockets.find(
            (x) =>
              !used.has(x.p.piece.pieceId) &&
              words.includes(x.p.piece.name.toLowerCase().split(' ')[0]!),
          ) ?? pockets.find((x) => !used.has(x.p.piece.pieceId));
        if (!pick) continue;
        used.add(pick.p.piece.pieceId);
        // The first two points are the pocket's top edge (a patch mark may go round the pocket).
        const a = w(m.points[0]!);
        const b = w(m.points[1]!);
        const welt = pick.g.key === 'welt' || pick.g.key === 'jacket_welt';
        let poly = welt ? weltShape(pick.p.piece, a, b) : pocketShape(pick.p.piece, a, b);
        // A pocket on the side seam (cargo) is seen from the front only up to the leg's edge.
        if (g === legG && legs) {
          const leg = legs.poly.map((q) => add(q, legs!.at));
          let over = 0;
          for (const q of poly) {
            const sp = spanAt([leg], q.y);
            if (sp) over = Math.max(over, q.x - sp.max);
          }
          if (over > 0) poly = poly.map((q) => ({ x: q.x - over, y: q.y }));
        }
        const side = sideOf(m, view);
        const base = {
          pieceId: pick.p.piece.pieceId,
          name: pick.p.piece.name,
          template: pick.g.key,
          role: 'pocket' as const,
        };
        const placed = pick.p.fold
          ? [unfold(poly) ?? poly]
          : [
              ...(side !== 'left-half' ? [poly] : []),
              ...(side !== 'right-half' ? [poly.map(mirrorX)] : []),
            ];
        for (const pp of placed) {
          shapes.push({ ...base, points: pp });
          if (welt) {
            // The opening between the two lips.
            const ys = pp.map((q) => q.y);
            const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
            const xs = pp.map((q) => q.x);
            lines.push({
              kind: 'seam',
              points: [
                { x: Math.min(...xs), y: mid },
                { x: Math.max(...xs), y: mid },
              ],
              over: shapes.length,
              solo: true,
            });
            continue;
          }
          lines.push({
            kind: 'stitch',
            points: closeRing(inset(pp, 6)),
            over: shapes.length,
            solo: true,
          });
          if (pick.g.key === 'cargo_pocket' && flap) {
            // The flap covers the top of the pocket, buttoned in the middle.
            const top = pp.reduce((mm, q) => (q.y < mm.y ? q : mm)).y;
            const xs = pp.map((q) => q.x);
            const fy = flap.outline.map((q) => q.y);
            const fh = (Math.max(...fy) - Math.min(...fy)) * 0.8;
            const fp = [
              { x: Math.min(...xs) - 3, y: top - 10 },
              { x: Math.max(...xs) + 3, y: top - 10 },
              { x: Math.max(...xs) + 3, y: top - 10 + fh },
              { x: Math.min(...xs) - 3, y: top - 10 + fh },
            ];
            shapes.push({
              pieceId: flap.pieceId,
              name: flap.name,
              template: 'cargo_flap',
              role: 'pocket',
              points: fp,
            });
            lines.push({
              kind: 'stitch',
              points: closeRing(inset(fp, 4)),
              over: shapes.length,
              solo: true,
            });
            marks.push({
              kind: 'button',
              at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: top - 10 + fh - 12 },
              size: 6,
            });
            drawn.add(flap.pieceId);
          }
        }
        drawn.add(pick.p.piece.pieceId);
      }
    }

  // 5. Plackets: the button stand down the centre front, the slit at the back of the sleeve.
  const placket = groups.get('button_placket')?.parts[0]?.piece;
  if (placket && frame && root) {
    const folds = (placket.markings ?? []).filter((m) => m.kind === 'fold' && m.points.length >= 2);
    const xs = placket.outline.map((q) => q.x);
    const w =
      folds.length >= 2
        ? Math.abs(folds[1]!.points[0]!.x - folds[0]!.points[0]!.x)
        : (Math.max(...xs) - Math.min(...xs)) / 2;
    const hem = flatEdge(root, 'hem');
    const bottom = hem
      ? hem.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m)).y
      : root.parts[0]!.outline.reduce((m, q) => Math.max(m, q.y), 0);
    const top = frame.n[0]!.y;
    const poly = [
      { x: -w / 2, y: top },
      { x: w / 2, y: top },
      { x: w / 2, y: bottom },
      { x: -w / 2, y: bottom },
    ];
    shapes.push({
      pieceId: placket.pieceId,
      name: placket.name,
      template: 'button_placket',
      role: 'placket',
      points: poly,
    });
    lines.push({
      kind: 'stitch',
      points: closeRing(inset(poly, 2.5)),
      over: shapes.length,
      solo: true,
    });
    drawn.add(placket.pieceId);
  }
  const slit = groups.get('sleeve_placket')?.parts[0]?.piece;
  if (slit && sleeveHem) {
    const [p1, p2] = sleeveHem.hem;
    const base = add(p2, mul(sub(p1, p2), 0.35));
    const ys = slit.outline.map((q) => q.y);
    const l = (Math.max(...ys) - Math.min(...ys)) * 0.8;
    const across = norm(sub(p1, p2));
    const back = mul(sleeveHem.dir, -l);
    const poly = [
      base,
      add(base, mul(across, 22)),
      add(add(base, mul(across, 22)), back),
      add(base, back),
    ];
    const part = groups.get('sleeve_placket')!.parts[0]!;
    shapes.push(
      ...emit(groups.get('sleeve_placket')!, { ...part, half: true, fold: false }, poly, 'placket'),
    );
    drawn.add(slit.pieceId);
  }

  // 6. Collar, stand and hood round the neckline.
  const standG = groups.get('collar_stand') ?? groups.get('collar_band');
  const collarG = groups.get('collar');
  if (frame && (standG || collarG)) {
    const standPiece = standG?.parts[0]?.piece;
    const standH = standPiece ? (edgeLength(standPiece, 'cb') ?? bandHeight(standPiece)) : 0;
    const collarPart = collarG?.parts[0];
    const spec = collarPart ? collarSpecOf(collarPart.piece, standH, root) : null;
    if (view === 'front') {
      if (spec && collarPart) {
        const d = collarFront(frame, spec);
        if (d.back) detail(collarPart.piece, 'collar', 'collar', d.back, true);
        if (standPiece) {
          detail(standPiece, 'collar_stand', 'collar', standBand(frame, standH), true);
          marks.push({ kind: 'button', at: { x: 0, y: frame.n[0]!.y - standH / 2 }, size: 5 });
        }
        detail(collarPart.piece, 'collar', 'collar', d.wing, false);
      } else if (standPiece) {
        detail(standPiece, 'collar_stand', 'collar', backBand(frame, standH), true);
        detail(standPiece, 'collar_stand', 'collar', standBand(frame, standH), true);
        marks.push({ kind: 'button', at: { x: 0, y: frame.n[0]!.y - standH / 2 }, size: 5 });
      }
    } else if (spec && collarPart) {
      detail(collarPart.piece, 'collar', 'collar', collarBack(frame, spec), collarPart.fold);
      if (standPiece) drawn.add(standPiece.pieceId);
    } else if (standPiece)
      detail(standPiece, 'collar_stand', 'collar', standBand(frame, standH), true);
  }
  if (hood && hoodPiece && frame) {
    if (view === 'front') detail(hoodPiece, 'hood', 'hood', hoodFace(frame, hood), true);
    else detail(hoodPiece, 'hood', 'hood', hoodOuter(frame, hood, 'back'), false);
  }

  // G6: a cape round the neckline, over the shoulders and sleeves.
  const capePiece = pieces.find((p) => templateKey(p) === 'cape');
  if (capePiece && frame) {
    const L = capePiece.draft?.inputs?.['length'] ?? 400;
    const full = (capePiece.draft?.inputs?.['cape'] ?? 1) >= 1;
    const openFront = !!edgeOf(capePiece, 'cb');
    const shoulderG = order.find((g) => groupEdge(g, 'shoulder'));
    const sh = shoulderG ? flatEdge(shoulderG, 'shoulder') : null;
    const n = frame.n;
    const hps = n[n.length - 1]!;
    const sp = sh ? sh.reduce((m, q) => (q.x > m.x ? q : m)) : { x: hps.x + 120, y: hps.y + 40 };
    const hemY = hps.y + L;
    const hw = sp.x + L * (full ? 0.7 : 0.42);
    const right: Pt[] = [
      ...n,
      { x: sp.x + 10, y: sp.y + 4 },
      ...Array.from({ length: 12 }, (_, i) => {
        const t = (i + 1) / 12;
        // From the shoulder, curving out and down to the hem corner.
        return {
          x: sp.x + 10 + (hw - sp.x - 10) * Math.sin((t * Math.PI) / 2),
          y: sp.y + 4 + (hemY - sp.y - 4) * t,
        };
      }),
      ...Array.from({ length: 8 }, (_, i) => {
        const t = (i + 1) / 8;
        return { x: hw * (1 - t), y: hemY + L * 0.04 * Math.sin(t * Math.PI * 0.5) };
      }),
    ];
    // An opening at the front (front view) parts a little towards the hem.
    const opening = openFront === (view === 'front');
    const poly = opening
      ? right.map((q) => ({ x: q.x + Math.max(0, q.y - n[0]!.y) * 0.06, y: q.y }))
      : right;
    detail(capePiece, 'cape', 'body', poly, !opening);
  }

  // G6 part 2: ruching — gather lines across the base piece of a drape; sculptural trims as
  // symbols at their placement marks.
  for (const dp of pieces) {
    const t = dp.draft?.template ?? '';
    const dir = dp.draft?.inputs?.['drape'];
    if (dir === undefined || !t.endsWith('~drape')) continue;
    const g = groups.get(baseTemplate(t.slice(0, -'~drape'.length)));
    if (!g?.place) continue;
    for (const part of g.parts) {
      const poly = part.outline.map(compose(part.darts, g.place));
      const xs = poly.map((q) => q.x);
      const ys = poly.map((q) => q.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = 7;
      for (let i = 1; i < k; i++) {
        // A line across the piece (between its outline crossings), sagging a little.
        const across = (v: number): [Pt, Pt] | null => {
          const hits: number[] = [];
          for (let j = 0; j < poly.length; j++) {
            const a = poly[j]!;
            const b = poly[(j + 1) % poly.length]!;
            const [pa, pb, qa, qb] = dir === 1 ? [a.y, b.y, a.x, b.x] : [a.x, b.x, a.y, b.y];
            if ((pa - v) * (pb - v) < 0) hits.push(qa + ((qb - qa) * (v - pa)) / (pb - pa));
          }
          if (hits.length < 2) return null;
          const lo = Math.min(...hits) + 6;
          const hi = Math.max(...hits) - 6;
          return dir === 1
            ? [
                { x: lo, y: v },
                { x: hi, y: v },
              ]
            : [
                { x: v, y: lo },
                { x: v, y: hi },
              ];
        };
        const v = dir === 1 ? y0 + ((y1 - y0) * i) / k : x0 + ((x1 - x0) * i) / k;
        const seg = across(v);
        if (!seg) continue;
        const [a, b] = seg;
        const mid = {
          x: (a.x + b.x) / 2 + (dir === 1 ? 0 : 6),
          y: (a.y + b.y) / 2 + (dir === 1 ? 8 : 0),
        };
        lines.push({
          kind: 'fold',
          points: [a, mid, b],
          over: shapes.length,
          ...(part.half ? {} : { solo: true }),
        });
      }
    }
    drawn.add(dp.pieceId);
  }
  const ornamentSeen = new Set<string>();
  for (const op of pieces) {
    const t = op.draft?.template ?? '';
    const kind = op.draft?.inputs?.['ornament'];
    if (kind === undefined || !t.includes('~')) continue;
    const id = t.slice(t.lastIndexOf('~') + 1).replace(/_(tails|knot|centre)$/, '');
    drawn.add(op.pieceId);
    if (ornamentSeen.has(`${t.slice(0, t.lastIndexOf('~'))}~${id}`)) continue;
    ornamentSeen.add(`${t.slice(0, t.lastIndexOf('~'))}~${id}`);
    const g = groups.get(baseTemplate(t.slice(0, t.lastIndexOf('~'))));
    if (!g?.place) continue;
    const part = g.parts.find((x) =>
      (x.piece.markings ?? []).some((m) => (m.label ?? '').endsWith(`[${id}]`)),
    );
    const m = part?.piece.markings?.find((x) => (x.label ?? '').endsWith(`[${id}]`));
    if (!part || !m?.points[0]) continue;
    const c = compose(part.darts, g.place)(m.points[0]);
    const S = op.draft?.inputs?.['size'] ?? 150;
    const n = op.draft?.inputs?.['count'] ?? 6;
    const base = { pieceId: op.pieceId, name: op.name, template: t, role: 'band' as FlatRole };
    const add2 = (pts: Pt[]) => shapes.push({ ...base, points: pts.map((q) => add(q, c)) });
    const ell = (cx: number, cy: number, rx: number, ry: number, rot = 0): Pt[] =>
      Array.from({ length: 20 }, (_, i) => {
        const a = (2 * Math.PI * i) / 20;
        const x = rx * Math.cos(a);
        const y = ry * Math.sin(a);
        return {
          x: cx + x * Math.cos(rot) - y * Math.sin(rot),
          y: cy + x * Math.sin(rot) + y * Math.cos(rot),
        };
      });
    if (kind === 0) {
      // Bow: two tails, two loops, the knot on top.
      const h = S / 2;
      add2([
        { x: -S * 0.06, y: 0 },
        { x: -S * 0.32, y: S * 0.75 },
        { x: -S * 0.16, y: S * 0.7 },
        { x: S * 0.02, y: 0 },
      ]);
      add2([
        { x: S * 0.06, y: 0 },
        { x: S * 0.32, y: S * 0.75 },
        { x: S * 0.16, y: S * 0.7 },
        { x: -S * 0.02, y: 0 },
      ]);
      add2([
        { x: 0, y: 0 },
        { x: -h, y: -S * 0.28 },
        { x: -h * 1.05, y: S * 0.22 },
      ]);
      add2([
        { x: 0, y: 0 },
        { x: h, y: -S * 0.28 },
        { x: h * 1.05, y: S * 0.22 },
      ]);
      add2(ell(0, 0, S * 0.09, S * 0.12));
    } else if (kind === 1) {
      add2(ell(0, 0, S / 2, S / 2));
      lines.push({
        kind: 'stitch',
        points: Array.from({ length: 40 }, (_, i) => {
          const a = i * 0.45;
          const r = (S / 2) * (i / 40);
          return add(c, { x: r * Math.cos(a), y: r * Math.sin(a) });
        }),
        over: shapes.length,
        solo: true,
      });
    } else {
      const flower = kind === 2;
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n;
        const r = flower ? S * 0.25 : S * (0.2 + (0.25 * ((i * 37) % 10)) / 10);
        add2(ell(r * Math.cos(a), r * Math.sin(a), S * 0.25, S * 0.13, a));
      }
      if (flower) add2(ell(0, 0, S * 0.12, S * 0.12));
    }
  }

  // 7. Mirror the markings of half pieces and drop duplicates on the centre line.
  const allLines = dedupe(
    lines
      .flatMap((l) => (l.solo ? [l] : [l, { ...l, points: l.points.map(mirrorX) }]))
      .map(({ solo: _solo, ...l }) => l),
    (l) => l.points.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(' '),
  );
  // Buttons sit on top of everything.
  const allMarks = dedupe(
    marks.flatMap((m) => [m, { ...m, at: mirrorX(m.at) }]),
    (m) => `${m.kind}${Math.round(m.at.x)},${Math.round(m.at.y)}`,
  ).map((m) => ({ ...m, over: shapes.length }));

  // Piece → flat maps of the placed bodies and legs (trims, ADR-083).
  for (const g of all) {
    if (!g.place) continue;
    for (const part of g.parts) {
      if (!drawn.has(part.piece.pieceId) || maps.has(part.piece.pieceId)) continue;
      const w: Warp = g === legG ? g.place : compose(part.darts, g.place);
      const side = part.piece.side;
      maps.set(
        part.piece.pieceId,
        side
          ? [sideUp(side) ? w : (q) => mirrorX(w(q))]
          : part.half || g === legG
            ? [w, (q) => mirrorX(w(q))]
            : [w],
      );
    }
  }

  const result: FlatDrawing = {
    view,
    shapes,
    lines: allLines,
    marks: allMarks,
    bounds: boundsOf(shapes.map((s) => s.points)),
    drawn: [...drawn],
    sleeveAngle,
  };
  pieceMaps.set(result, maps);
  return result;
}

/**
 * The sleeve piece onto the drawn sleeve: along its length (crown → hem) and across it (back edge
 * → front edge), bilinear between the drawn outer line and the underarm.
 */
/**
 * The drawn sleeve with its real hem (ADR-086): the hem edge of the piece carried onto the drawing
 * — across from hem end to hem end, down the sleeve by its distance from the crown — so a V, a
 * curve or a scalloped hem shows. Falls back to the straight hem.
 */
function withSleeveHem(sleeve: PatternPiece, s: SleeveBuild): Pt[] {
  const cap = edgeOf(sleeve, 'cap');
  const hem = edgeOf(sleeve, 'hem');
  if (!cap || !hem) return s.poly;
  const capPts = edgePoints(sleeve, cap);
  const crown = capPts.reduce((m, q) => (q.y < m.y ? q : m));
  const hemPts = edgePoints(sleeve, hem);
  if (hemPts.length < 2) return s.poly;
  const a0 = hemPts[0]!;
  const a1 = hemPts[hemPts.length - 1]!;
  const hemMid = mul(add(a0, a1), 0.5);
  const axis = sub(hemMid, crown);
  const L = Math.hypot(axis.x, axis.y) || 1;
  const u = { x: axis.x / L, y: axis.y / L };
  const v = { x: -u.y, y: u.x };
  const ws = hemPts.map((q) => dot(sub(q, crown), v));
  const lo = Math.min(ws[0]!, ws[ws.length - 1]!);
  const hi = Math.max(ws[0]!, ws[ws.length - 1]!);
  const [p0, p1, p2, ...rest] = s.poly as [Pt, Pt, Pt, ...Pt[]];
  const mapped = hemPts.map((q) => {
    const d = sub(q, crown);
    const t = Math.max(0.5, Math.min(1.8, dot(d, u) / L));
    const w = (dot(d, v) - lo) / (hi - lo || 1);
    const a = add(p0, mul(sub(p1, p0), t));
    const b = add(rest[0] ?? p2, mul(sub(p2, rest[0] ?? p2), t));
    return { w, p: add(a, mul(sub(b, a), w)) };
  });
  // From the outer end (p1) to the inner end (p2).
  if (mapped[0]!.w > mapped[mapped.length - 1]!.w) mapped.reverse();
  const pts = mapped.map((m) => m.p);
  // A straight hem stays exactly as before.
  const straight = pts.every((q) => distToPoly(q, [p1, p2]) < 1.5);
  return straight ? s.poly : [p0, ...pts, ...rest];
}

function sleeveMap(sleeve: PatternPiece, s: SleeveBuild): Warp | null {
  const cap = edgeOf(sleeve, 'cap');
  const hem = edgeOf(sleeve, 'hem');
  if (!cap || !hem) return null;
  const capPts = edgePoints(sleeve, cap);
  const crown = capPts.reduce((m, q) => (q.y < m.y ? q : m));
  const hemPts = edgePoints(sleeve, hem);
  const hemMid = mul(add(hemPts[0]!, hemPts[hemPts.length - 1]!), 0.5);
  const axis = sub(hemMid, crown);
  const L = Math.hypot(axis.x, axis.y) || 1;
  const u = { x: axis.x / L, y: axis.y / L };
  const v = { x: -u.y, y: u.x };
  const xs = sleeve.outline.map((q) => dot(sub(q, crown), v));
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  // poly = shoulder end of the armhole, outer hem, inner hem, then the armhole back from the underarm.
  const [p0, p1, p2, p3] = s.poly as [Pt, Pt, Pt, Pt];
  return (q) => {
    const d = sub(q, crown);
    const t = Math.min(1.8, Math.max(-0.05, dot(d, u) / L));
    const w = (dot(d, v) - lo) / (hi - lo || 1);
    const a = add(p0, mul(sub(p1, p0), t));
    const b = add(p3, mul(sub(p2, p3), t));
    return add(a, mul(sub(b, a), w));
  };
}

const closeRing = (ps: Pt[]): Pt[] => (ps.length ? [...ps, ps[0]!] : ps);

function edgeLength(p: PatternPiece, name: string): number | null {
  const e = edgeOf(p, name);
  return e ? polyLength(edgePoints(p, e)) : null;
}

/** How far the back neck sits below the side neck point (from the back or yoke piece). */
function backDropOf(pieces: readonly PatternPiece[]): number {
  for (const p of pieces) {
    const key = templateKey(p);
    if (!key || !['yoke', 'yoke_back', 'back', 'bodice_back'].includes(key)) continue;
    const e = edgeOf(p, 'neck');
    if (!e) continue;
    const pts = edgePoints(p, e);
    const cb = pts.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
    const snp = pts.reduce((m, q) => (q.x > m.x ? q : m));
    return Math.max(5, cb.y - snp.y);
  }
  return 20;
}

/** What kind of collar a collar piece makes, with its measurements. */
function collarSpecOf(p: PatternPiece, stand: number, root: Group | undefined): CollarSpec {
  const height = edgeLength(p, 'cb') ?? bandHeight(p);
  const pointLength = edgeLength(p, 'front') ?? height;
  const lapelPart = root?.parts.find((x) => x.roll);
  let style: CollarStyle = 'roll';
  let gorge: [Pt, Pt] | undefined;
  if (stand > 0) style = 'shirt';
  else if (lapelPart?.roll && root?.place) {
    style = 'notched';
    const e = edgeOf(lapelPart.piece, 'gorge');
    if (e) {
      const [a, b] = lapelPart.roll;
      const pts = edgePoints(lapelPart.piece, e).map((q) => reflect(q, a, b));
      const w = compose(lapelPart.darts, root.place);
      const ends = [w(pts[0]!), w(pts[pts.length - 1]!)];
      // The gorge from the neck end (nearest the shoulder) towards the lapel.
      ends.sort((u, v) => v.x - u.x);
      gorge = [ends[0]!, ends[1]!];
    }
  } else {
    const e = edgeOf(p, 'neck');
    if (e) {
      const pts = edgePoints(p, e);
      if (dist(pts[0]!, pts[pts.length - 1]!) < 0.7 * polyLength(pts)) style = 'flat';
    }
  }
  return { style, height, pointLength, stand, ...(gorge ? { gorge } : {}) };
}

/**
 * A half piece drawn whole: the outline is walked from the fold round the piece and back on the
 * mirrored side, so the fold leaves no line. Null when the outline has no segment on the centre.
 */
function unfold(poly: readonly Pt[]): Pt[] | null {
  const on = (p: Pt) => Math.abs(p.x) < 0.6;
  const n = poly.length;
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    if (on(a) && on(b) && Math.abs(a.y - b.y) > bestLen) {
      best = i;
      bestLen = Math.abs(a.y - b.y);
    }
  }
  if (best < 0) return null;
  let seq = Array.from({ length: n }, (_, k) => poly[(best + 1 + k) % n]!);
  while (seq.length > 2 && on(seq[0]!) && on(seq[1]!)) seq = seq.slice(1);
  while (seq.length > 2 && on(seq[seq.length - 1]!) && on(seq[seq.length - 2]!))
    seq = seq.slice(0, -1);
  return [...seq, ...seq.slice(1, -1).reverse().map(mirrorX)];
}

function dedupe<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = key(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Placement marks for one side only: the wearer's left is the right half in the front view. */
function sideOf(m: PatternMarking, view: FlatView): 'both' | 'right-half' | 'left-half' {
  const l = (m.label ?? '').toLowerCase();
  const wearerLeft = /\bleft\b/.test(l);
  const wearerRight = /\bright\b/.test(l);
  // A pocket centred on the centre line (bib) is drawn once.
  if (/\b(centre|center)\b/.test(l)) return 'right-half';
  if (wearerLeft === wearerRight) return 'both';
  const rightHalf = view === 'front' ? wearerLeft : wearerRight;
  return rightHalf ? 'right-half' : 'left-half';
}

/** A welt pocket: a narrow box of the two lips on the opening a→b. */
function weltShape(p: PatternPiece, a: Pt, b: Pt): Pt[] {
  const h = Math.min(16, bandHeight(p) / 2);
  const u = norm(sub(b, a));
  const v = { x: -u.y, y: u.x };
  return [
    add(a, mul(v, -h / 2)),
    add(b, mul(v, -h / 2)),
    add(b, mul(v, h / 2)),
    add(a, mul(v, h / 2)),
  ];
}

/** Finished width of a strap folded lengthwise. */
function strapWidth(p: PatternPiece): number {
  const xs = p.outline.map((q) => q.x);
  const w = Math.max(...xs) - Math.min(...xs);
  return p.foldLine && Math.abs(p.foldLine.from.x - p.foldLine.to.x) < 1 ? w / 2 : w;
}

/** A pocket piece's visible shape (below its hem fold) sewn with its top on a→b. */
function pocketShape(p: PatternPiece, a: Pt, b: Pt): Pt[] {
  const fold = p.markings?.find((m) => m.kind === 'fold' && m.points.length >= 2);
  const ys = p.outline.map((q) => q.y);
  const top =
    fold && Math.abs(fold.points[0]!.y - fold.points[1]!.y) < 1
      ? fold.points[0]!.y
      : Math.min(...ys);
  // Clip y >= top (clip on x of the rotated polygon).
  const rot = p.outline.map((q) => ({ x: q.y, y: q.x }));
  const vis = clipX(rot, top).map((q) => ({ x: q.y, y: q.x }));
  // The placement mark is the pocket's top edge (a kangaroo pocket's top is narrower than it).
  const topEdge = edgeOf(p, 'top');
  const tops = topEdge ? edgePoints(p, topEdge).map((q) => q.x) : vis.map((q) => q.x);
  const x0 = Math.min(...tops);
  const x1 = Math.max(...tops);
  const s = dist(a, b) / Math.max(1, x1 - x0);
  const u = norm(sub(b, a));
  // The pocket hangs below its top edge whichever way the mark runs.
  const v0 = { x: -u.y, y: u.x };
  const v = v0.y < 0 ? { x: -v0.x, y: -v0.y } : v0;
  return vis.map((q) => add(a, add(mul(u, (q.x - x0) * s), mul(v, (q.y - top) * s))));
}

function markingLines(part: Prepared, w: Warp): (Omit<FlatLine, 'over'> & { solo?: boolean })[] {
  const out: (Omit<FlatLine, 'over'> & { solo?: boolean })[] = [];
  const sample = (a: Pt, b: Pt, n = 8) =>
    Array.from({ length: n + 1 }, (_, i) => w(add(a, mul(sub(b, a), i / n))));
  for (const m of part.piece.markings ?? []) {
    const pts = m.points;
    if (m.kind === 'dart') {
      if (pts.length === 3) {
        const [l1, apex, l2] = pts as [Pt, Pt, Pt];
        const mid = mul(add(l1, l2), 0.5);
        // Closed darts: both legs land on the same point; open ones: from the middle.
        const from = Math.abs(l1.x) < Math.abs(l2.x) ? l1 : l2;
        const closed = dist(w(l1), w(l2)) < 1.5;
        out.push({ kind: 'dart', points: [w(closed ? from : mid), w(apex)] });
      } else if (pts.length === 4) out.push({ kind: 'dart', points: [w(pts[0]!), w(pts[2]!)] });
    } else if (m.kind === 'zip' && pts.length >= 2) out.push({ kind: 'zip', points: pts.map(w) });
    else if (m.kind === 'stitch' && pts.length >= 2)
      out.push({ kind: 'stitch', points: pts.map(w) });
    else if (m.kind === 'pleat' && pts.length >= 2) {
      const a = pts[0]!;
      const b = pts[pts.length - 1]!;
      const mid = mul(add(a, b), 0.5);
      const along = norm(sub(b, a));
      let dir = { x: -along.y, y: along.x };
      const probe = add(mid, mul(dir, 5));
      if (spanAt([part.outline], probe.y) === null || distToPoly(probe, part.outline) < 0.1)
        dir = mul(dir, -1);
      const inside = (q: Pt) => {
        const s = spanAt([part.outline], q.y);
        return !!s && q.x >= s.min - 0.5 && q.x <= s.max + 0.5;
      };
      if (!inside(add(mid, mul(dir, 5)))) dir = mul(dir, -1);
      const end = rayHit(mid, dir, part.outline);
      if (end) out.push({ kind: 'pleat', points: sample(mid, end) });
    } else if (m.kind === 'gather' && pts.length >= 2) {
      const total = polyLength(pts);
      const n = Math.max(3, Math.round(total / 14));
      for (let i = 0; i <= n; i++) {
        const q = pointAlong(pts, (total * i) / n);
        const t = norm(sub(pts[pts.length - 1]!, pts[0]!));
        let nrm = { x: -t.y, y: t.x };
        if (distToPoly(add(q, mul(nrm, 6)), part.outline) < 1) nrm = mul(nrm, -1);
        out.push({ kind: 'gather', points: [w(q), w(add(q, mul(nrm, 9)))] });
      }
    } else if (
      m.kind === 'fold' &&
      pts.length >= 2 &&
      part.clipAt !== null &&
      pts.every((q) => Math.abs(q.x - part.clipAt!) < 1)
    ) {
      // The fold of a grown-on facing is the front edge itself.
    } else if (m.kind === 'line' && /drape/i.test(m.label ?? '') && pts.length >= 2) {
      // G3 part 2: cowl drape folds in the neckline.
      out.push({ kind: 'fold', points: pts.map(w) });
    } else if (m.kind === 'line' && /keyhole|slit/i.test(m.label ?? '') && pts.length >= 2) {
      // G3: keyhole and skirt slits show as an opening line (a front slit on one side only).
      out.push({
        kind: 'seam',
        points: pts.map(w),
        ...(/left front only/.test(m.label ?? '') ? { solo: true } : {}),
      });
    } else if (m.kind === 'line' && /crease/i.test(m.label ?? '') && pts.length >= 2) {
      out.push({ kind: 'fold', points: pts.map(w) });
    }
  }
  return out;
}

function pointAlong(pts: readonly Pt[], at: number): Pt {
  let left = at;
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1]!, pts[i]!);
    if (left <= l) return add(pts[i - 1]!, mul(sub(pts[i]!, pts[i - 1]!), l ? left / l : 0));
    left -= l;
  }
  return pts[pts.length - 1]!;
}

function markingMarks(part: Prepared, w: Warp): Omit<FlatMark, 'over'>[] {
  const out: Omit<FlatMark, 'over'>[] = [];
  for (const m of part.piece.markings ?? []) {
    if (m.kind === 'button') out.push({ kind: 'button', at: w(m.points[0]!), size: 5.5 });
    else if (m.kind === 'buttonhole')
      out.push({ kind: 'buttonhole', at: w(m.points[0]!), size: 8 });
  }
  return out;
}

// ── both views ──────────────────────────────────────────────────────────────

export interface GarmentFlats {
  front: FlatDrawing;
  back: FlatDrawing;
  /** Pieces drawn in neither view (never the hidden ones: facings, linings, pocket bags). */
  notDrawn: NotDrawn[];
}

export function garmentFlats(
  pieces: readonly PatternPiece[],
  opts: FlatOptions = {},
): GarmentFlats {
  const front = garmentFlat(pieces, 'front', opts);
  const back = garmentFlat(pieces, 'back', opts);
  const drawn = new Set([...front.drawn, ...back.drawn]);
  const notDrawn: NotDrawn[] = [];
  for (const p of pieces) {
    if (drawn.has(p.pieceId)) continue;
    const key = templateKey(p);
    // (A waistcoat back cut in lining fabric is still the outside of the garment, G7.)
    if ((p.fabricRole === 'lining' && key !== 'back') || p.fabricRole === 'interfacing') continue;
    if (!key) {
      notDrawn.push({ pieceId: p.pieceId, name: p.name, reason: 'unknown' });
      continue;
    }
    if (recipeOf(key).role === 'hidden') continue;
    notDrawn.push({ pieceId: p.pieceId, name: p.name, reason: 'later' });
  }
  return { front, back, notDrawn };
}

/** Width of the drawing's shapes (optionally of some roles) at height y. */
export function flatWidthAt(d: FlatDrawing, y: number, roles: FlatRole[] = ['body']): number {
  const s = spanAt(
    d.shapes.filter((x) => roles.includes(x.role)).map((x) => x.points),
    y,
  );
  return s ? s.max - s.min : 0;
}
