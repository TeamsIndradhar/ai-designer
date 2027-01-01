import {
  type PatternPiece,
  type Trim,
  TRIM_CATALOG,
  type TrimKind,
  type TrimSource,
  trimSource,
  type TrimStyle,
} from '@ai-designer/garment-model';

import { pieceOutline } from './markup.js';
import { pointInPolygon } from './ops.js';
import { seamPoints } from './seams.js';

/**
 * Trims on pieces (ADR-083), the geometric side: where a trim runs (a whole seam, re-read from the
 * piece so it follows edits, or a drawn line), its length, which side of the line is outside the
 * piece, and how it is drawn — lace with scallops and holes, a corded piping, ribbon, braid,
 * ric-rac, ruffles, fringe, tassels, pom-poms, sequins. The drawing is a list of SVG primitives in
 * the line's own coordinates (mm), shared by the pattern canvas, the garment flat and the tech pack.
 * Pure.
 */

type Pt = { x: number; y: number };
type Piece = Pick<PatternPiece, 'outline' | 'edges' | 'path' | 'notches'>;

/** One SVG shape of a trim drawing (all sizes mm). */
export interface TrimPrim {
  d: string;
  fill: string | null;
  stroke: string | null;
  /** Stroke width (mm). */
  w: number;
  dash?: string;
  opacity?: number;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** The line a trim runs along, in piece mm: the seam as the piece is now, else its own points. */
export function trimLine(
  piece: Piece | null | undefined,
  trim: Pick<Trim, 'edge' | 'points' | 'offsetMm'>,
): Pt[] {
  if (piece && trim.edge) {
    const sp = seamPoints(piece as PatternPiece, trim.edge);
    if (sp && sp.points.length >= 2)
      return trim.offsetMm ? inwards(piece, sp.points, trim.offsetMm) : sp.points;
  }
  return trim.points.map((p) => ({ x: p.x, y: p.y }));
}

/** The seam moved `mm` into the piece, as far as the piece reaches (ADR-133). */
function inwards(piece: Piece, seam: readonly Pt[], mm: number): Pt[] {
  // Close points: a straight seam has only two, and its ends may fall outside once moved.
  const line: Pt[] = [];
  for (let i = 1; i < seam.length; i++) {
    const a = seam[i - 1]!;
    const b = seam[i]!;
    const n = Math.max(1, Math.ceil(dist(a, b) / 2));
    for (let k = i === 1 ? 0 : 1; k <= n; k++)
      line.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  const sign = -outwardSign(piece, seam);
  const outline = pieceOutline(piece);
  const near = (p: Pt) =>
    outline.some((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.min(
        1,
        Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2),
      );
      return dist(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) < 0.5;
    });
  const moved = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const L = dist(a, b) || 1;
    return { x: p.x - ((b.y - a.y) / L) * sign * mm, y: p.y + ((b.x - a.x) / L) * sign * mm };
  });
  const inside = moved.filter((p) => pointInPolygon(p, outline) || near(p));
  // Further in than the piece is deep: it stays on the seam.
  return inside.length >= 2 ? inside : seam.map((p) => ({ ...p }));
}

/** "hem", "3 cm in from the hem", "as drawn". */
export const trimWhere = (t: Pick<Trim, 'edge' | 'offsetMm'>): string => {
  if (!t.edge) return 'as drawn';
  const edge = t.edge.replace(/_/g, ' ');
  return t.offsetMm ? `${Math.round(t.offsetMm) / 10} cm in from the ${edge}` : edge;
};

function lineLength(pts: readonly Pt[], closed = false): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1]!, pts[i]!);
  if (closed && pts.length > 2) s += dist(pts[pts.length - 1]!, pts[0]!);
  return s;
}

/** Length of one trim on one piece (mm). */
export function trimLength(piece: Piece | null | undefined, trim: Trim): number {
  return lineLength(trimLine(piece, trim), trim.closed);
}

/**
 * How often a trim's line is on the cut piece: twice on a piece drawn as a half (cut on the fold),
 * once when it runs along the fold itself (ADR-133).
 */
export function trimHalves(
  piece: (Piece & Pick<PatternPiece, 'foldLine'>) | null | undefined,
  trim: Pick<Trim, 'edge' | 'points' | 'offsetMm'>,
): 1 | 2 {
  const fold = piece?.foldLine;
  if (!fold) return 1;
  const dx = fold.to.x - fold.from.x;
  const dy = fold.to.y - fold.from.y;
  const L = Math.hypot(dx, dy) || 1;
  const along = trimLine(piece, trim).every(
    (p) => Math.abs((p.x - fold.from.x) * dy - (p.y - fold.from.y) * dx) / L < 2,
  );
  return along ? 1 : 2;
}

/** Finished length of one trim for a whole garment (mm): every piece cut, both halves of a fold. */
export const trimNeeded = (piece: PatternPiece | null | undefined, trim: Trim): number =>
  piece ? trimLength(piece, trim) * trimHalves(piece, trim) * Math.max(1, piece.cutQuantity) : 0;

/**
 * +1 when the left-hand normal of the line (−t.y, t.x) points out of the piece, −1 when it points
 * in. Measured at a few places along the line; for a line inside the piece, the normal that points
 * down (towards a hem) counts as "out".
 */
export function outwardSign(piece: Piece | null | undefined, line: readonly Pt[]): 1 | -1 {
  if (line.length < 2) return 1;
  const poly = piece ? pieceOutline(piece) : null;
  let votes = 0;
  let down = 0;
  const n = Math.min(9, line.length - 1);
  for (let k = 0; k < n; k++) {
    const i = Math.floor(((k + 0.5) / n) * (line.length - 1));
    const a = line[i]!;
    const b = line[i + 1]!;
    const L = dist(a, b) || 1;
    const nx = -(b.y - a.y) / L;
    const ny = (b.x - a.x) / L;
    down += ny;
    if (!poly) continue;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const plus = pointInPolygon({ x: m.x + nx * 1.5, y: m.y + ny * 1.5 }, poly);
    const minus = pointInPolygon({ x: m.x - nx * 1.5, y: m.y - ny * 1.5 }, poly);
    if (plus !== minus) votes += plus ? -1 : 1;
  }
  if (votes) return votes > 0 ? 1 : -1;
  return down >= 0 ? 1 : -1;
}

// ── sampling along a line ───────────────────────────────────────────────────

interface Frame {
  p: Pt;
  /** Left-hand normal. */
  n: Pt;
  s: number;
}

/** Frames every `step` mm along the line (normals averaged at the corners). */
function frames(
  line: readonly Pt[],
  closed: boolean,
  step: number,
): { at: Frame[]; length: number } {
  const pts = closed && line.length > 2 ? [...line, line[0]!] : [...line];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + dist(pts[i - 1]!, pts[i]!));
  const length = cum[cum.length - 1]!;
  if (length <= 0) return { at: [], length: 0 };
  const count = Math.max(2, Math.ceil(length / step) + 1);
  const at: Frame[] = [];
  let seg = 1;
  for (let k = 0; k < count; k++) {
    const s = (k / (count - 1)) * length;
    while (seg < pts.length - 1 && cum[seg]! < s) seg++;
    const a = pts[seg - 1]!;
    const b = pts[seg]!;
    const L = cum[seg]! - cum[seg - 1]! || 1;
    const t = Math.min(1, Math.max(0, (s - cum[seg - 1]!) / L));
    // Smooth the normal over a few mm so corners do not tear the band.
    const back = pointAt(pts, cum, Math.max(0, s - step));
    const fwd = pointAt(pts, cum, Math.min(length, s + step));
    let tx = fwd.x - back.x;
    let ty = fwd.y - back.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    at.push({ p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, n: { x: -ty, y: tx }, s });
  }
  return { at, length };
}

function pointAt(pts: readonly Pt[], cum: readonly number[], s: number): Pt {
  for (let i = 1; i < pts.length; i++)
    if (cum[i]! >= s || i === pts.length - 1) {
      const L = cum[i]! - cum[i - 1]! || 1;
      const t = Math.min(1, Math.max(0, (s - cum[i - 1]!) / L));
      return {
        x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
        y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
      };
    }
  return pts[0]!;
}

const off = (fr: Frame, a: number): Pt => ({ x: fr.p.x + fr.n.x * a, y: fr.p.y + fr.n.y * a });
const poly = (ps: readonly Pt[], close = false) =>
  ps.length ? `M${ps.map((p) => `${f(p.x)} ${f(p.y)}`).join(' L')}${close ? ' Z' : ''}` : '';

/** Colour mixed towards black (k > 0) or white (k < 0). */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(k >= 0 ? c * (1 - k) : c + (255 - c) * -k),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Frame at distance s (nearest sample). */
const frameAt = (fs: readonly Frame[], s: number): Frame => {
  let best = fs[0]!;
  for (const x of fs) if (Math.abs(x.s - s) < Math.abs(best.s - s)) best = x;
  return best;
};

// ── drawing ─────────────────────────────────────────────────────────────────

export interface TrimDrawInput {
  kind: TrimKind;
  widthMm: number;
  color: string;
  closed?: boolean;
}

/**
 * The drawing of a trim along `line`. `sign` says which side is outside (`outwardSign`): hanging
 * trims go out, applied ones (ribbon, braid, insert) go in, piping and binding straddle the line.
 */
export function trimDecor(line: readonly Pt[], t: TrimDrawInput, sign: 1 | -1 = 1): TrimPrim[] {
  if (line.length < 2) return [];
  const info = TRIM_CATALOG[t.kind];
  const W = Math.max(1, t.widthMm);
  const c = t.color;
  const ink = shade(c, isLight(c) ? 0.45 : 0.35);
  const closed = !!t.closed;
  const step = Math.max(0.6, Math.min(2.5, W / 6));
  const { at, length } = frames(line, closed, step);
  if (!at.length) return [];
  // Offsets measured outwards: o(a) is `a` mm out of the piece (negative = into the piece).
  const o = (fr: Frame, a: number) => off(fr, a * sign);
  const band = (a: number, b: number) =>
    poly([...at.map((fr) => o(fr, a)), ...[...at].reverse().map((fr) => o(fr, b))], true);
  const edgeLine = (a: number) => poly(at.map((fr) => o(fr, a)));
  const every = (period: number, fn: (fr: Frame, i: number) => string) => {
    const n = Math.max(1, Math.round(length / period));
    let d = '';
    for (let i = 0; i <= (closed ? n - 1 : n); i++) d += fn(frameAt(at, (i / n) * length), i);
    return d;
  };
  const circle = (p: Pt, r: number) =>
    `M${f(p.x - r)} ${f(p.y)} a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0 a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0 `;
  const out: TrimPrim[] = [];
  const push = (p: TrimPrim) => p.d && out.push(p);
  const style: TrimStyle = info.style;
  switch (style) {
    case 'lace':
    case 'scallop': {
      const body = style === 'lace' ? W * 0.78 : W * 0.55;
      const period = Math.max(4, W * (style === 'lace' ? 0.5 : 0.8));
      // Scalloped outer edge: one bump per period.
      const n = Math.max(1, Math.round(length / period));
      const edge: Pt[] = [];
      for (let i = 0; i <= n * 8; i++) {
        const s = (i / (n * 8)) * length;
        const k = (i % 8) / 8;
        const bump = Math.sin(Math.PI * k);
        edge.push(o(frameAt(at, s), body + (W - body) * Math.sqrt(bump)));
      }
      push({
        d: `${poly([...at.map((fr) => o(fr, 0)), ...edge.reverse()], true)}`,
        fill: c,
        stroke: ink,
        w: 0.25,
        opacity: 0.92,
      });
      if (style === 'lace') {
        push({
          d: every(period, (fr) => circle(o(fr, body * 0.5), W * 0.09)),
          fill: null,
          stroke: ink,
          w: 0.25,
        });
        push({
          d: every(period, (fr) => circle(o(fr, body * 0.85), W * 0.05)),
          fill: null,
          stroke: ink,
          w: 0.2,
        });
        push({ d: edgeLine(body * 0.18), fill: null, stroke: ink, w: 0.2, dash: '1.2 0.8' });
      }
      break;
    }
    case 'lace_insert': {
      push({ d: band(0, -W), fill: c, stroke: ink, w: 0.25, opacity: 0.9 });
      const period = Math.max(4, W * 0.45);
      push({
        d: every(period, (fr) => circle(o(fr, -W * 0.5), W * 0.16)),
        fill: null,
        stroke: ink,
        w: 0.25,
      });
      push({
        d: every(
          period,
          (fr) => circle(o(fr, -W * 0.18), W * 0.06) + circle(o(fr, -W * 0.82), W * 0.06),
        ),
        fill: null,
        stroke: ink,
        w: 0.2,
      });
      break;
    }
    case 'picot': {
      push({ d: edgeLine(0), fill: null, stroke: ink, w: Math.max(0.3, W * 0.15) });
      push({
        d: every(Math.max(2.5, W * 1.1), (fr) => circle(o(fr, W * 0.5), W * 0.42)),
        fill: c,
        stroke: ink,
        w: 0.25,
      });
      break;
    }
    case 'piping': {
      push({ d: edgeLine(W * 0.5), fill: null, stroke: ink, w: W * 1.15 });
      push({ d: edgeLine(W * 0.5), fill: null, stroke: c, w: W * 0.85 });
      push({ d: edgeLine(W * 0.62), fill: null, stroke: shade(c, -0.45), w: W * 0.18 });
      break;
    }
    case 'binding': {
      push({ d: band(-W / 2, W / 2), fill: c, stroke: ink, w: 0.3 });
      push({
        d: edgeLine(-W / 2 + Math.min(1.5, W * 0.15)),
        fill: null,
        stroke: ink,
        w: 0.25,
        dash: '1.5 1',
      });
      break;
    }
    case 'tape':
    case 'ribbon':
    case 'grosgrain':
    case 'velvet': {
      const fill = style === 'velvet' ? shade(c, 0.12) : c;
      push({ d: band(0, -W), fill, stroke: ink, w: 0.3 });
      if (style === 'ribbon')
        push({
          d: edgeLine(-W * 0.35),
          fill: null,
          stroke: shade(c, -0.55),
          w: W * 0.12,
          opacity: 0.8,
        });
      if (style === 'grosgrain')
        push({
          d: every(1.2, (fr) => poly([o(fr, -W * 0.08), o(fr, -W * 0.92)]) + ' '),
          fill: null,
          stroke: shade(c, -0.2),
          w: 0.18,
          opacity: 0.8,
        });
      if (style === 'velvet')
        push({
          d: edgeLine(-W * 0.5),
          fill: null,
          stroke: shade(c, -0.15),
          w: W * 0.4,
          opacity: 0.35,
        });
      if (style !== 'velvet') {
        const inset = Math.min(1.5, W * 0.12);
        push({
          d: `${edgeLine(-inset)} ${edgeLine(-W + inset)}`,
          fill: null,
          stroke: ink,
          w: 0.22,
          dash: '1.2 0.9',
        });
      }
      break;
    }
    case 'braid': {
      push({ d: band(0, -W), fill: c, stroke: ink, w: 0.3 });
      const period = Math.max(2, W * 0.6);
      push({
        d: every(period, (fr) => {
          const g = frameAt(at, fr.s + period / 2);
          return `${poly([o(fr, -W * 0.12), o(g, -W * 0.5), o(fr, -W * 0.88)])} `;
        }),
        fill: null,
        stroke: ink,
        w: 0.3,
      });
      break;
    }
    case 'ric_rac': {
      const period = Math.max(2, W);
      const n = Math.max(1, Math.round(length / (period / 2)));
      const pts: Pt[] = [];
      for (let i = 0; i <= n; i++)
        pts.push(o(frameAt(at, (i / n) * length), i % 2 ? -W * 0.85 : -W * 0.15));
      push({ d: poly(pts), fill: null, stroke: ink, w: W * 0.36 });
      push({ d: poly(pts), fill: null, stroke: c, w: W * 0.26 });
      break;
    }
    case 'ruffle': {
      const period = Math.max(4, W * 0.45);
      const n = Math.max(1, Math.round(length / period));
      const edge: Pt[] = [];
      for (let i = 0; i <= n * 6; i++) {
        const s = (i / (n * 6)) * length;
        edge.push(o(frameAt(at, s), W * (0.9 + 0.1 * Math.sin((i / 6) * Math.PI * 2))));
      }
      push({
        d: poly([...at.map((fr) => o(fr, 0)), ...edge.reverse()], true),
        fill: c,
        stroke: ink,
        w: 0.3,
        opacity: 0.95,
      });
      push({
        d: every(
          Math.max(2, W * 0.12),
          (fr) => `${poly([o(fr, 0), o(fr, W * (0.3 + 0.25 * ((Math.round(fr.s) % 3) / 2)))])} `,
        ),
        fill: null,
        stroke: ink,
        w: 0.2,
        opacity: 0.8,
      });
      push({ d: edgeLine(W * 0.06), fill: null, stroke: ink, w: 0.22, dash: '1.2 0.9' });
      break;
    }
    case 'fringe': {
      const head = Math.min(6, W * 0.15);
      push({ d: band(0, head), fill: c, stroke: ink, w: 0.3 });
      push({
        d: every(Math.max(1.5, W * 0.04), (fr) => `${poly([o(fr, head), o(fr, W)])} `),
        fill: null,
        stroke: c === '#ffffff' ? ink : c,
        w: 0.45,
      });
      break;
    }
    case 'tassel': {
      const head = Math.min(5, W * 0.12);
      push({ d: band(0, head), fill: c, stroke: ink, w: 0.3 });
      const r = W * 0.17;
      push({
        d: every(Math.max(6, W * 0.8), (fr) => {
          const top = o(fr, head);
          const knot = o(fr, head + W * 0.25);
          const tip = o(fr, W);
          const side = { x: -fr.n.y * sign, y: fr.n.x * sign };
          const l1 = { x: tip.x + side.x * r, y: tip.y + side.y * r };
          const l2 = { x: tip.x - side.x * r, y: tip.y - side.y * r };
          return `${poly([top, knot])} ${poly([knot, l1, l2], true)} `;
        }),
        fill: c,
        stroke: ink,
        w: 0.3,
      });
      break;
    }
    case 'pompom': {
      const r = W * 0.36;
      push({ d: edgeLine(0.6), fill: null, stroke: ink, w: 0.8 });
      push({
        d: every(Math.max(4, r * 2.8), (fr) => `${poly([o(fr, 0.6), o(fr, W - 2 * r)])} `),
        fill: null,
        stroke: ink,
        w: 0.3,
      });
      push({
        d: every(Math.max(4, r * 2.8), (fr) => circle(o(fr, W - r), r)),
        fill: c,
        stroke: ink,
        w: 0.3,
      });
      break;
    }
    case 'sequin': {
      push({ d: band(0, -W), fill: shade(c, 0.2), stroke: ink, w: 0.25 });
      const r = W * 0.24;
      push({
        d: every(
          Math.max(1.2, r * 1.3),
          (fr) => circle(o(fr, -W * 0.3), r) + circle(o(frameAt(at, fr.s + r * 0.65), -W * 0.7), r),
        ),
        fill: c,
        stroke: ink,
        w: 0.2,
      });
      break;
    }
  }
  return out;
}

function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
}

/** A trim's drawing on its piece (piece mm). */
export function pieceTrimDecor(piece: Piece | null | undefined, trim: Trim): TrimPrim[] {
  const line = trimLine(piece, trim);
  return trimDecor(line, trim, outwardSign(piece, line));
}

/** Prims as SVG markup (for string renderers: flat SVG, tech pack). */
export function trimPrimsSvg(prims: readonly TrimPrim[], attrs = ''): string {
  return prims
    .map(
      (p) =>
        `<path d="${p.d}" fill="${p.fill ?? 'none'}" stroke="${p.stroke ?? 'none'}" stroke-width="${f(p.w)}"${p.dash ? ` stroke-dasharray="${p.dash}"` : ''}${p.opacity !== undefined ? ` opacity="${p.opacity}"` : ''} stroke-linejoin="round" stroke-linecap="round" style="vector-effect:none"${attrs}/>`,
    )
    .join('');
}

// ── quantities ──────────────────────────────────────────────────────────────

export interface TrimUse {
  kind: TrimKind;
  label: string;
  color: string;
  widthMm: number;
  name: string;
  /** Bought, or cut from the garment fabric (ADR-084). */
  source: TrimSource;
  supplier: string;
  article: string;
  /** Price per metre (estimate) and its currency, when known. */
  pricePerMetre: number | null;
  currency: string;
  /** Where it goes ("Front — hem"). */
  placements: string[];
  /** Finished length of all pieces cut (mm). */
  lengthMm: number;
  /** The design's material it is made of (ADR-133). */
  materialId?: string;
}

/** Metres to buy: finished length + 5 % for joins and ends, rounded up to 10 cm. */
export const metresToBuy = (lengthMm: number): number =>
  Math.max(0.1, Math.ceil((lengthMm * 1.05) / 100) / 10);

/**
 * What the trims use, grouped by kind, colour, width and description: the finished length times
 * the pieces cut (a piece cut twice gets its trim twice, one cut on the fold on both halves).
 */
export function trimUses(pieces: readonly PatternPiece[], trims: readonly Trim[]): TrimUse[] {
  const by = new Map<string, TrimUse>();
  for (const t of trims) {
    const piece = pieces.find((p) => p.pieceId === t.pieceId);
    if (!piece) continue;
    const L = trimNeeded(piece, t);
    const source = trimSource(t);
    const supplier = t.supplier ?? '';
    const article = t.article ?? '';
    const price = t.pricePerMetre ?? null;
    const currency = t.currency ?? 'INR';
    const key = [
      t.kind,
      t.color,
      Math.round(t.widthMm),
      t.name,
      source,
      supplier,
      article,
      price,
      currency,
      t.materialId ?? '',
    ].join('|');
    const u =
      by.get(key) ??
      ({
        kind: t.kind,
        label: TRIM_CATALOG[t.kind].label,
        color: t.color,
        widthMm: t.widthMm,
        name: t.name,
        source,
        supplier,
        article,
        pricePerMetre: price,
        currency,
        placements: [],
        lengthMm: 0,
        ...(t.materialId ? { materialId: t.materialId } : {}),
      } satisfies TrimUse);
    u.lengthMm += L;
    const where = `${piece.name} — ${trimWhere(t)}`;
    if (!u.placements.includes(where)) u.placements.push(where);
    by.set(key, u);
  }
  return [...by.values()];
}

/** One line per trim, for prompts and the tech pack ("Lace edging, 30 mm, #f5f0e6: Front — hem, 52.4 cm"). */
export function describeTrims(pieces: readonly PatternPiece[], trims: readonly Trim[]): string[] {
  return trims.flatMap((t) => {
    const piece = pieces.find((p) => p.pieceId === t.pieceId);
    if (!piece) return [];
    const info = TRIM_CATALOG[t.kind];
    const where = t.edge
      ? `${t.offsetMm ? trimWhere(t) : `along the ${t.edge.replace(/_/g, ' ')}`} of the ${piece.name}`
      : `on the ${piece.name} as drawn`;
    const name = t.name ? ` (${t.name})` : '';
    return [
      `${info.label}${name}, ${Math.round(t.widthMm)} mm wide, colour ${t.color}, ${where} — ${(trimLength(piece, t) / 10).toFixed(1)} cm (${info.side === 'out' ? 'hangs beyond the edge' : info.side === 'on' ? 'set into / over the edge' : 'sewn onto the fabric'})`,
    ];
  });
}
