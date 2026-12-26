import type { PatternPiece, Trim } from '@ai-designer/garment-model';

import { edgeLength } from '../blocks/geom.js';
import { EDGE_LABELS } from '../blocks/state.js';
import { cutOutline, edgeAllowance, edgeMidFrame, outlineOrientation } from '../cut.js';

import { pieceBounds } from './path.js';
import { pieceTrimDecor, trimPrimsSvg } from './trim.js';

/**
 * Pattern overview on A4 (owner request R1): every piece scaled down and packed onto as few
 * sheets as possible (target 1–3), one round scale for all sheets, each piece with its name, cut
 * quantity, grainline, overall size and seam lengths, readable when printed (text ≥ 7 pt). Used by
 * the editor's "Pattern overview (A4)" print and by the tech pack's pattern pages.
 *
 * Units: paper millimetres. 1 pt = 0.3528 mm.
 */

export type OverviewPiece = Pick<
  PatternPiece,
  'name' | 'outline' | 'seamAllowanceMm' | 'grainline' | 'foldLine' | 'notches' | 'cutQuantity'
> &
  Partial<Pick<PatternPiece, 'pieceId' | 'mirrored' | 'edges' | 'allowances' | 'markings'>>;

export interface OverviewOptions {
  paper?: 'a4' | 'letter';
  /** Most sheets wanted; the scale is the largest that fits in this many. */
  maxSheets?: number;
  /** Draw the cutting line (seam allowance included). Default true. */
  showAllowance?: boolean;
  /**
   * A sheet inside another document (the tech pack page): this size in mm, no margins and no
   * header (the page has its own), a footer with the scale. Overrides `paper`.
   */
  embedded?: { w: number; h: number };
}

export interface OverviewPlaced {
  piece: OverviewPiece;
  /** Paper position of the piece box (mm), the box size, and whether it is turned 90°. */
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
}

export interface OverviewPlan {
  paper: { w: number; h: number };
  orientation: 'portrait' | 'landscape';
  /** Paper mm per pattern mm (e.g. 0.2 = 1:5). */
  scale: number;
  /** "1:5". */
  scaleLabel: string;
  /** Content area of a sheet (below the header, above the footer). */
  area: { x: number; y: number; w: number; h: number };
  sheets: OverviewPlaced[][];
}

const PAPER = { a4: { w: 210, h: 297 }, letter: { w: 215.9, h: 279.4 } } as const;
const SCALES = [2, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
const MARGIN = 10;
const HEADER = 14;
const FOOTER = 12;
/** Space around each piece for its labels (paper mm). */
const PAD = { left: 7, right: 7, top: 7, bottom: 7 };
/** Extra room under a piece too small for its labels inside (three 7 pt lines). */
const BELOW = 13;
const GAP = 8;
const PT = 0.3528;
/** Text sizes (paper mm): name 9 pt, details and seam lengths 7 pt. */
const NAME = 9 * PT;
const SMALL = 7 * PT;

interface Box {
  piece: OverviewPiece;
  w: number;
  h: number;
  rotated: boolean;
}

/** Whether the name, cut and size lines fit inside the drawn piece. */
const fitsInside = (iw: number, ih: number) => iw >= 34 && ih >= 18;

function boxOf(piece: OverviewPiece, scale: number, allowance: boolean, rotated: boolean): Box {
  const b = pieceBounds({ outline: allowance ? cutOutline(piece) : piece.outline });
  const [bw, bh] = rotated ? [b.height, b.width] : [b.width, b.height];
  const iw = bw * scale;
  const ih = bh * scale;
  return {
    piece,
    w: Math.max(iw, fitsInside(iw, ih) ? 0 : 30) + PAD.left + PAD.right,
    h: ih + PAD.top + PAD.bottom + (fitsInside(iw, ih) ? 0 : BELOW),
    rotated,
  };
}

/** Shelf packing, tallest first; a piece too tall for the sheet is turned 90° when that fits. */
function pack(
  pieces: readonly OverviewPiece[],
  scale: number,
  area: { w: number; h: number },
  allowance: boolean,
): OverviewPlaced[][] | null {
  const boxes: Box[] = [];
  for (const p of pieces) {
    let box = boxOf(p, scale, allowance, false);
    if (box.w > area.w || box.h > area.h) {
      const turned = boxOf(p, scale, allowance, true);
      if (turned.w > area.w || turned.h > area.h) return null;
      box = turned;
    }
    boxes.push(box);
  }
  boxes.sort((a, b) => b.h - a.h);
  const sheets: OverviewPlaced[][] = [];
  let sheet: OverviewPlaced[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const box of boxes) {
    if (x > 0 && x + box.w > area.w) {
      x = 0;
      y += rowH + GAP;
      rowH = 0;
    }
    if (y + box.h > area.h) {
      sheets.push(sheet);
      sheet = [];
      x = 0;
      y = 0;
      rowH = 0;
    }
    sheet.push({ piece: box.piece, x, y, w: box.w, h: box.h, rotated: box.rotated });
    x += box.w + GAP;
    rowH = Math.max(rowH, box.h);
  }
  if (sheet.length) sheets.push(sheet);
  return sheets;
}

/** Smallest scale still readable at a glance: below this, pieces shrink to thumbnails. */
const READABLE_SCALE = 10;

/**
 * The scale (owner request R1): the fewest sheets reachable at a readable scale (1:2 … 1:10),
 * never more than `maxSheets`, at the largest round scale that gives that many sheets (portrait
 * preferred; landscape when it saves a sheet). When nothing fits, smaller scales are tried.
 */
export function overviewPlan(
  pieces: readonly OverviewPiece[],
  opts: OverviewOptions = {},
): OverviewPlan {
  const base = PAPER[opts.paper ?? 'a4'];
  const maxSheets = opts.maxSheets ?? 3;
  const allowance = opts.showAllowance !== false;
  const emb = opts.embedded;
  const at = (d: number): OverviewPlan | null => {
    const scale = 1 / d;
    const options: OverviewPlan[] = [];
    for (const orientation of emb
      ? (['portrait'] as const)
      : (['portrait', 'landscape'] as const)) {
      const paper = emb ?? (orientation === 'portrait' ? base : { w: base.h, h: base.w });
      const area = emb
        ? { x: 0, y: 0, w: emb.w, h: emb.h - FOOTER }
        : {
            x: MARGIN,
            y: MARGIN + HEADER,
            w: paper.w - MARGIN * 2,
            h: paper.h - MARGIN * 2 - HEADER - FOOTER,
          };
      const sheets = pack(pieces, scale, area, allowance);
      if (sheets) options.push({ paper, orientation, scale, scaleLabel: `1:${d}`, area, sheets });
    }
    return options.length
      ? options.reduce((a, b) => (b.sheets.length < a.sheets.length ? b : a))
      : null;
  };
  const plans = SCALES.map((d) => ({ d, plan: at(d) }));
  const readable = plans.filter((x) => x.plan && x.d <= READABLE_SCALE);
  const fewest = Math.min(...readable.map((x) => x.plan!.sheets.length), Infinity);
  const target = Math.min(maxSheets, fewest);
  const chosen =
    plans.find((x) => x.plan && x.plan.sheets.length <= target) ??
    plans.find((x) => x.plan && x.plan.sheets.length <= maxSheets);
  if (chosen?.plan) return chosen.plan;
  const fallback = [...plans].reverse().find((x) => x.plan)?.plan ?? null;
  if (fallback) return fallback;
  // Nothing fits even at the smallest scale (a piece over 5 m): one piece per sheet, smallest scale.
  const d = SCALES[SCALES.length - 1]!;
  const paper = base;
  const area = {
    x: MARGIN,
    y: MARGIN + HEADER,
    w: paper.w - MARGIN * 2,
    h: paper.h - MARGIN * 2 - HEADER - FOOTER,
  };
  return {
    paper,
    orientation: 'portrait',
    scale: 1 / d,
    scaleLabel: `1:${d}`,
    area,
    sheets: pieces.map((piece) => [{ x: 0, y: 0, ...boxOf(piece, 1 / d, allowance, false) }]),
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const f = (n: number) => (Math.round(n * 100) / 100).toString();
const cm = (mm: number) => (Math.round(mm) / 10).toFixed(1);
// White halo so labels stay readable over lines.
const FONT =
  'font-family="Helvetica, Arial, sans-serif" stroke="#fff" stroke-width="0.6" paint-order="stroke" stroke-linejoin="round"';

/** One piece drawn in its box: outline, cutting line, grain, fold, notches, labels. */
function pieceSvg(
  q: OverviewPlaced,
  scale: number,
  allowance: boolean,
  trims: readonly Trim[] = [],
): string {
  const p = q.piece;
  const cut = allowance ? cutOutline(p) : p.outline;
  const b = pieceBounds({ outline: cut });
  const iw = (q.rotated ? b.height : b.width) * scale;
  const ih = (q.rotated ? b.width : b.height) * scale;
  // Pattern mm → paper mm inside the box (turned 90° clockwise when rotated); a small piece is
  // centred in its (wider) box.
  const ox = q.x + PAD.left + Math.max(0, (q.w - PAD.left - PAD.right - iw) / 2);
  const oy = q.y + PAD.top;
  const map = (pt: { x: number; y: number }) =>
    q.rotated
      ? { x: ox + (b.y + b.height - pt.y) * scale, y: oy + (pt.x - b.x) * scale }
      : { x: ox + (pt.x - b.x) * scale, y: oy + (pt.y - b.y) * scale };
  const pts = (a: readonly { x: number; y: number }[]) =>
    a
      .map((pt) => map(pt))
      .map((m) => `${f(m.x)},${f(m.y)}`)
      .join(' ');
  const out: string[] = [];
  if (allowance && (p.seamAllowanceMm || p.allowances))
    out.push(`<polygon points="${pts(cut)}" fill="#fff" stroke="#111" stroke-width="0.3"/>`);
  out.push(
    `<polygon points="${pts(p.outline)}" fill="${allowance ? 'none' : '#fff'}" stroke="#111" stroke-width="0.2" stroke-dasharray="${allowance ? '1.2 0.8' : 'none'}"/>`,
  );
  const seg = (l: { from: { x: number; y: number }; to: { x: number; y: number } }) => {
    const a = map(l.from);
    const c = map(l.to);
    return { a, c };
  };
  // Trims on the piece (ADR-083/084), drawn in pattern millimetres through the same mapping.
  const own = p.pieceId ? trims.filter((t) => t.pieceId === p.pieceId) : [];
  if (own.length) {
    const m = q.rotated
      ? `matrix(0 ${f(scale)} ${f(-scale)} 0 ${f(ox + (b.y + b.height) * scale)} ${f(oy - b.x * scale)})`
      : `matrix(${f(scale)} 0 0 ${f(scale)} ${f(ox - b.x * scale)} ${f(oy - b.y * scale)})`;
    out.push(
      `<g transform="${m}">${own
        .map(
          (t) =>
            `<g data-trim="${t.kind}">${trimPrimsSvg(pieceTrimDecor(p as PatternPiece, t))}</g>`,
        )
        .join('')}</g>`,
    );
  }
  if (p.grainline) {
    const { a, c } = seg(p.grainline);
    out.push(
      `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(c.x)}" y2="${f(c.y)}" stroke="#111" stroke-width="0.3" marker-start="url(#ovArrow)" marker-end="url(#ovArrow)"/>`,
    );
  }
  if (p.foldLine) {
    const { a, c } = seg(p.foldLine);
    out.push(
      `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(c.x)}" y2="${f(c.y)}" stroke="#7c3aed" stroke-width="0.45" stroke-dasharray="3 1"/>`,
    );
  }
  for (const n of p.notches) {
    const m = map(n);
    out.push(`<circle cx="${f(m.x)}" cy="${f(m.y)}" r="0.5" fill="#111"/>`);
  }
  // Seam lengths along their edges, outside the piece (only where they fit).
  const sign = outlineOrientation(p.outline);
  for (const e of p.edges ?? []) {
    if (e.from >= p.outline.length || e.to >= p.outline.length) continue;
    const len = edgeLength(p.outline, e);
    if (len * scale < 16) continue;
    const fr = edgeMidFrame(p.outline, e, sign);
    // Just outside the cutting line (the edge's own allowance, hems included).
    const away = (allowance ? edgeAllowance(p, e.name) : 0) + 2.4 / scale;
    const at = map({ x: fr.p.x + fr.normal.x * away, y: fr.p.y + fr.normal.y * away });
    let angle = fr.angle + (q.rotated ? 90 : 0);
    angle = ((angle % 360) + 360) % 360;
    if (angle > 90 && angle < 270) angle -= 180;
    const label = `${EDGE_LABELS[e.name] ?? e.name.replaceAll('_', ' ')} ${cm(len)}`;
    out.push(
      `<text x="${f(at.x)}" y="${f(at.y)}" font-size="${f(SMALL)}" fill="#1d4ed8" text-anchor="middle" dominant-baseline="middle" transform="rotate(${f(angle)} ${f(at.x)} ${f(at.y)})" ${FONT}>${esc(label)}</text>`,
    );
  }
  // Name, cut quantity and overall size: inside the piece when there is room, else under it.
  const cutText = `Cut ${p.cutQuantity}${p.foldLine ? ' on fold' : p.mirrored ? ', mirrored' : ''}`;
  const sizeText = `${cm(q.rotated ? b.height : b.width)} × ${cm(q.rotated ? b.width : b.height)} cm`;
  const inside = fitsInside(iw, ih);
  const cx = ox + iw / 2;
  const lh = SMALL + 0.5;
  const top = inside ? oy + ih / 2 - lh : oy + ih + PAD.bottom + 2.5;
  out.push(
    `<text x="${f(cx)}" y="${f(top)}" font-size="${f(inside ? NAME : SMALL)}" font-weight="bold" text-anchor="middle" fill="#0f172a" ${FONT}>${esc(p.name)}</text>`,
    `<text x="${f(cx)}" y="${f(top + lh + (inside ? 0.6 : 0))}" font-size="${f(SMALL)}" text-anchor="middle" fill="#475569" ${FONT}>${esc(cutText)}</text>`,
    `<text x="${f(cx)}" y="${f(top + 2 * lh + (inside ? 0.6 : 0))}" font-size="${f(SMALL)}" text-anchor="middle" fill="#475569" ${FONT}>${esc(sizeText)}</text>`,
  );
  return `<g data-piece="${esc(p.name)}">${out.join('')}</g>`;
}

const DEFS =
  '<defs><marker id="ovArrow" viewBox="0 0 6 6" refX="3" refY="3" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L6 3L0 6z" fill="#111"/></marker></defs>';

/** One sheet as SVG in paper millimetres (header, pieces, footer with scale bar). */
export function overviewSheetSvg(
  plan: OverviewPlan,
  index: number,
  opts: {
    title?: string;
    subtitle?: string;
    showAllowance?: boolean;
    /** Trims drawn on their pieces. */
    trims?: readonly Trim[];
  } = {},
): string {
  const { paper, area, scale } = plan;
  const allowance = opts.showAllowance !== false;
  const sheet = plan.sheets[index] ?? [];
  const body = sheet
    .map((q) =>
      pieceSvg({ ...q, x: q.x + area.x, y: q.y + area.y }, scale, allowance, opts.trims ?? []),
    )
    .join('');
  const bar = 100 * scale;
  const embedded = area.x === 0;
  const M = embedded ? 0 : MARGIN;
  const fy = paper.h - M - 4;
  const header = embedded
    ? ''
    : `<text x="${MARGIN}" y="${MARGIN + 5}" font-size="${f(11 * PT)}" font-weight="bold" fill="#0f172a" ${FONT}>${esc(opts.title ?? 'Pattern overview')}</text><text x="${MARGIN}" y="${MARGIN + 10}" font-size="${f(8 * PT)}" fill="#475569" ${FONT}>${esc(opts.subtitle ?? '')}</text><text x="${paper.w - MARGIN}" y="${MARGIN + 5}" font-size="${f(8 * PT)}" text-anchor="end" fill="#475569" ${FONT}>Sheet ${index + 1} of ${plan.sheets.length}</text>`;
  const footer = `<line x1="${M}" y1="${fy}" x2="${f(M + bar)}" y2="${fy}" stroke="#111" stroke-width="0.6"/><line x1="${M}" y1="${fy - 1.5}" x2="${M}" y2="${fy + 1.5}" stroke="#111" stroke-width="0.3"/><line x1="${f(M + bar)}" y1="${fy - 1.5}" x2="${f(M + bar)}" y2="${fy + 1.5}" stroke="#111" stroke-width="0.3"/><text x="${f(M + bar + 2)}" y="${fy + 1}" font-size="${f(SMALL)}" fill="#334155" ${FONT}>10 cm at scale ${plan.scaleLabel}</text><text x="${paper.w - M}" y="${fy + 1}" font-size="${f(SMALL)}" text-anchor="end" fill="#334155" ${FONT}>Scale ${plan.scaleLabel} · ${allowance ? 'solid line = cutting line (seam allowance included), dashed = sewing line' : 'sewing lines (seam allowance not drawn)'} · lengths in cm</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${paper.w}mm" height="${paper.h}mm" viewBox="0 0 ${paper.w} ${paper.h}" data-testid="overview-sheet">${DEFS}<rect width="100%" height="100%" fill="#fff"/>${header}${body}${footer}</svg>`;
}

/** A printable HTML document: every sheet as one page (print at 100 %). */
export function overviewPrintHtml(
  pieces: readonly OverviewPiece[],
  opts: OverviewOptions & { title?: string; subtitle?: string; trims?: readonly Trim[] } = {},
): string {
  const plan = overviewPlan(pieces, opts);
  const pages = plan.sheets
    .map(
      (_, i) =>
        `<section class="page">${overviewSheetSvg(plan, i, {
          ...(opts.title ? { title: opts.title } : {}),
          ...(opts.subtitle ? { subtitle: opts.subtitle } : {}),
          showAllowance: opts.showAllowance !== false,
          ...(opts.trims ? { trims: opts.trims } : {}),
        })}</section>`,
    )
    .join('');
  const title = esc(opts.title ?? 'Pattern overview');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>@page{size:${plan.paper.w}mm ${plan.paper.h}mm;margin:0}body{margin:0}.page{width:${plan.paper.w}mm;height:${plan.paper.h}mm;page-break-after:always;overflow:hidden}.page svg{display:block}</style></head><body>${pages}</body></html>`;
}

/** Text boxes of a sheet never overlap other pieces: the check used by tests (paper mm). */
export function overviewBoxes(
  plan: OverviewPlan,
): { sheet: number; x0: number; y0: number; x1: number; y1: number }[] {
  return plan.sheets.flatMap((s, sheet) =>
    s.map((q) => ({ sheet, x0: q.x, y0: q.y, x1: q.x + q.w, y1: q.y + q.h })),
  );
}
