import type { PatternPiece } from '@ai-designer/garment-model';

import { cutOutline } from '../cut.js';

import { pieceBounds } from './path.js';

/**
 * True-size output (ADR-059): DXF (R12, millimetres — readable by pattern CAD software and cutting
 * plotters) and a printable 1:1 tiled sheet (A4 to A0 or any size, with a 10 cm test square).
 */

type Piece = Pick<
  PatternPiece,
  | 'name'
  | 'outline'
  | 'seamAllowanceMm'
  | 'grainline'
  | 'foldLine'
  | 'notches'
  | 'cutQuantity'
  | 'mirrored'
> &
  Partial<Pick<PatternPiece, 'markings' | 'edges' | 'allowances'>>;

interface Placed {
  piece: Piece;
  dx: number;
  dy: number;
  w: number;
  h: number;
}

/** Shelf layout including seam allowance; offsets put every piece in positive space. */
export function layoutForOutput(
  pieces: readonly Piece[],
  width = 1400,
  gap = 30,
): { placed: Placed[]; width: number; height: number } {
  const placed: Placed[] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  let maxX = 0;
  for (const p of pieces) {
    const cut = cutOutline(p);
    const b = pieceBounds({ outline: cut });
    if (x > 0 && x + b.width > width) {
      x = 0;
      y += row + gap;
      row = 0;
    }
    placed.push({ piece: p, dx: x - b.x, dy: y - b.y, w: b.width, h: b.height });
    x += b.width + gap;
    row = Math.max(row, b.height);
    maxX = Math.max(maxX, x);
  }
  return { placed, width: Math.max(1, maxX - gap), height: Math.max(1, y + row) };
}

const n4 = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** DXF R12 (ASCII). Y is flipped (DXF y up). Layers: CUT, SEAM, GRAIN, FOLD, NOTCH, MARK, TEXT. */
export function piecesToDxf(pieces: readonly Piece[]): string {
  const { placed, height } = layoutForOutput(pieces);
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), String(value));
  const Y = (y: number) => height - y;
  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$INSUNITS');
  g(70, 4);
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, 8);
  for (const [name, color] of [
    ['CUT', 7],
    ['SEAM', 5],
    ['GRAIN', 3],
    ['FOLD', 6],
    ['NOTCH', 1],
    ['MARK', 4],
    ['DRILL', 2],
    ['TEXT', 7],
  ] as const) {
    g(0, 'LAYER');
    g(2, name);
    g(70, 0);
    g(62, color);
    g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'ENTITIES');
  const poly = (
    layer: string,
    pts: readonly { x: number; y: number }[],
    closed: boolean,
    dx: number,
    dy: number,
  ) => {
    g(0, 'POLYLINE');
    g(8, layer);
    g(66, 1);
    g(70, closed ? 1 : 0);
    for (const p of pts) {
      g(0, 'VERTEX');
      g(8, layer);
      g(10, n4(p.x + dx));
      g(20, n4(Y(p.y + dy)));
    }
    g(0, 'SEQEND');
    g(8, layer);
  };
  const line = (
    layer: string,
    a: { x: number; y: number },
    b: { x: number; y: number },
    dx: number,
    dy: number,
  ) => {
    g(0, 'LINE');
    g(8, layer);
    g(10, n4(a.x + dx));
    g(20, n4(Y(a.y + dy)));
    g(11, n4(b.x + dx));
    g(21, n4(Y(b.y + dy)));
  };
  for (const { piece: p, dx, dy } of placed) {
    poly('SEAM', p.outline, true, dx, dy);
    if ((p.seamAllowanceMm ?? 0) > 0) poly('CUT', cutOutline(p), true, dx, dy);
    if (p.grainline) line('GRAIN', p.grainline.from, p.grainline.to, dx, dy);
    if (p.foldLine) line('FOLD', p.foldLine.from, p.foldLine.to, dx, dy);
    for (const nt of p.notches)
      line('NOTCH', { x: nt.x, y: nt.y - 3 }, { x: nt.x, y: nt.y + 3 }, dx, dy);
    for (const m of p.markings ?? []) {
      if (m.points.length > 1) poly('MARK', m.points, false, dx, dy);
      else if (m.kind === 'drill' || m.kind === 'button') {
        const c = m.points[0]!;
        const r = m.kind === 'drill' ? 2.5 : 5;
        poly(
          m.kind === 'drill' ? 'DRILL' : 'MARK',
          Array.from({ length: 12 }, (_, i) => ({
            x: c.x + r * Math.cos((i * Math.PI) / 6),
            y: c.y + r * Math.sin((i * Math.PI) / 6),
          })),
          true,
          dx,
          dy,
        );
      }
    }
    const b = pieceBounds(p);
    g(0, 'TEXT');
    g(8, 'TEXT');
    g(10, n4(b.cx + dx - 40));
    g(20, n4(Y(b.cy + dy)));
    g(40, 8);
    g(
      1,
      `${p.name} - cut ${p.cutQuantity}${p.foldLine ? ' on fold' : ''}`.replace(
        /[^\x20-\x7e]/g,
        '-',
      ),
    );
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Papers for the actual size print, from a desk printer to a plotter (mm, portrait). */
export const PRINT_PAPERS = {
  a4: { label: 'A4', w: 210, h: 297 },
  a3: { label: 'A3', w: 297, h: 420 },
  a2: { label: 'A2', w: 420, h: 594 },
  a1: { label: 'A1', w: 594, h: 841 },
  a0: { label: 'A0', w: 841, h: 1189 },
  letter: { label: 'Letter', w: 215.9, h: 279.4 },
  legal: { label: 'Legal', w: 215.9, h: 355.6 },
  tabloid: { label: 'Tabloid', w: 279.4, h: 431.8 },
} as const;
export type PrintPaper = keyof typeof PRINT_PAPERS;

/** Limits of a sheet of one's own (mm): room for the 10 cm test square, and the most a PDF holds. */
export const CUSTOM_PAPER_MM = { min: 130, max: 5000 } as const;

const paperOf = (p: PrintOptions['paper']): { label: string; w: number; h: number } =>
  typeof p === 'object'
    ? { label: `${Math.round(p.w) / 10} × ${Math.round(p.h) / 10} cm`, w: p.w, h: p.h }
    : PRINT_PAPERS[p ?? 'a4'];

export interface PrintOptions {
  /** A known paper, or the width and height of a sheet (mm). */
  paper?: PrintPaper | { w: number; h: number };
  /** `auto`: the orientation that needs fewer sheets. */
  orientation?: 'portrait' | 'landscape' | 'auto';
  title?: string;
  /** Leave out sheets with nothing on them (default true). */
  skipBlank?: boolean;
}

export interface PrintPlan {
  paper: { w: number; h: number };
  paperLabel: string;
  orientation: 'portrait' | 'landscape';
  cols: number;
  rows: number;
  /** Printable area of a sheet (mm). */
  cw: number;
  ch: number;
  /** Sheets to print, in order, with their label (A1 = row A, column 1). */
  sheets: { r: number; c: number; label: string }[];
  blank: number;
  layout: ReturnType<typeof layoutForOutput>;
}

const MARGIN = 10;
const rowLabel = (r: number) => (r < 26 ? String.fromCharCode(65 + r) : `R${r + 1}`);

/**
 * How a pattern is printed at real size on sheets of any size (ADR-073): the pieces laid out
 * to fit the sheet width, cut into a grid of sheets; sheets with nothing on them are skipped.
 */
export function printPlan(pieces: readonly Piece[], opts: PrintOptions = {}): PrintPlan {
  const base = paperOf(opts.paper);
  const plan = (orientation: 'portrait' | 'landscape'): PrintPlan => {
    const paper = orientation === 'portrait' ? { w: base.w, h: base.h } : { w: base.h, h: base.w };
    const cw = paper.w - MARGIN * 2;
    const ch = paper.h - MARGIN * 2;
    // Lay the pieces out over a whole number of sheet widths (about 1 m wide).
    const layout = layoutForOutput(pieces, Math.max(cw, Math.floor(1000 / cw) * cw), 25);
    const cols = Math.max(1, Math.ceil(layout.width / cw));
    const rows = Math.max(1, Math.ceil(layout.height / ch));
    const boxes = layout.placed.map((q) => ({
      x0: q.dx + pieceBounds({ outline: cutOutline(q.piece) }).x,
      y0: q.dy + pieceBounds({ outline: cutOutline(q.piece) }).y,
      w: q.w,
      h: q.h,
    }));
    const sheets: PrintPlan['sheets'] = [];
    let blank = 0;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = c * cw;
        const y = r * ch;
        const used =
          (r === 0 && c === 0) ||
          boxes.some((b) => b.x0 < x + cw && b.x0 + b.w > x && b.y0 < y + ch && b.y0 + b.h > y);
        if (!used && opts.skipBlank !== false) {
          blank++;
          continue;
        }
        sheets.push({ r, c, label: `${rowLabel(r)}${c + 1}` });
      }
    return {
      paper,
      paperLabel: base.label,
      orientation,
      cols,
      rows,
      cw,
      ch,
      sheets,
      blank,
      layout,
    };
  };
  if (opts.orientation === 'portrait' || opts.orientation === 'landscape')
    return plan(opts.orientation);
  const p = plan('portrait');
  const l = plan('landscape');
  return l.sheets.length < p.sheets.length ? l : p;
}

/**
 * A printable HTML document at real size (CSS millimetres; print at 100 % / "actual size"): an
 * assembly map first (which sheet goes where), then the sheets, each labelled (A1, A2, B1…) with
 * the neighbours' labels on its edges and corner marks for taping. Sheet A1 carries a 10 cm test
 * square to check the printer.
 */
export function tiledPrintHtml(pieces: readonly Piece[], opts: PrintOptions = {}): string {
  const plan = printPlan(pieces, opts);
  const { paper, cw, ch, rows, cols, layout } = plan;
  const placed = layout.placed;
  const shapes = placed
    .map(({ piece: p, dx, dy }) => {
      const pts = (a: readonly { x: number; y: number }[]) =>
        a.map((q) => `${(q.x + dx).toFixed(2)},${(q.y + dy).toFixed(2)}`).join(' ');
      const b = pieceBounds(p);
      const sa = p.seamAllowanceMm ?? 0;
      return [
        sa > 0 || p.allowances
          ? `<polygon points="${pts(cutOutline(p))}" fill="none" stroke="#000" stroke-width="0.4"/>`
          : '',
        `<polygon points="${pts(p.outline)}" fill="none" stroke="#000" stroke-width="0.25" stroke-dasharray="2 1.2"/>`,
        p.grainline
          ? `<line x1="${p.grainline.from.x + dx}" y1="${p.grainline.from.y + dy}" x2="${p.grainline.to.x + dx}" y2="${p.grainline.to.y + dy}" stroke="#000" stroke-width="0.35"/>`
          : '',
        p.foldLine
          ? `<line x1="${p.foldLine.from.x + dx}" y1="${p.foldLine.from.y + dy}" x2="${p.foldLine.to.x + dx}" y2="${p.foldLine.to.y + dy}" stroke="#000" stroke-width="0.5" stroke-dasharray="6 2"/>`
          : '',
        ...p.notches.map(
          (n) =>
            `<line x1="${n.x + dx}" y1="${n.y + dy - 3}" x2="${n.x + dx}" y2="${n.y + dy + 3}" stroke="#000" stroke-width="0.5"/>`,
        ),
        ...(p.markings ?? []).map((m) =>
          m.points.length > 1
            ? `<polyline points="${pts(m.points)}" fill="none" stroke="#000" stroke-width="0.3"/>`
            : m.kind === 'drill' || m.kind === 'button'
              ? `<circle cx="${m.points[0]!.x + dx}" cy="${m.points[0]!.y + dy}" r="${m.kind === 'drill' ? 2.5 : 5}" fill="none" stroke="#000" stroke-width="0.3"/>`
              : m.kind === 'text'
                ? `<text x="${m.points[0]!.x + dx}" y="${m.points[0]!.y + dy}" font-size="4" font-family="Helvetica, Arial, sans-serif">${esc(m.label ?? '')}</text>`
                : '',
        ),
        `<text x="${b.cx + dx}" y="${b.cy + dy}" font-size="6" text-anchor="middle" font-family="Helvetica, Arial, sans-serif">${esc(p.name)}</text>`,
        `<text x="${b.cx + dx}" y="${b.cy + dy + 8}" font-size="4" text-anchor="middle" font-family="Helvetica, Arial, sans-serif">Cut ${p.cutQuantity}${p.foldLine ? ' on fold' : ''} · SA ${sa} mm${p.allowances?.hem ? ` · hem ${p.allowances.hem} mm` : ''}</text>`,
      ].join('');
    })
    .join('');
  const has = new Set(plan.sheets.map((s) => `${s.r}:${s.c}`));
  const label = (r: number, c: number) => `${rowLabel(r)}${c + 1}`;
  const title = esc(opts.title ?? 'Pattern');
  // Assembly map: the whole layout scaled to the sheet, with the grid of sheets.
  const W = cols * cw;
  const H = rows * ch;
  const k = Math.min(cw / W, (ch - 30) / H);
  const grid: string[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const used = has.has(`${r}:${c}`);
      grid.push(
        `<rect x="${c * cw}" y="${r * ch}" width="${cw}" height="${ch}" fill="${used ? 'none' : '#f3f4f6'}" stroke="#2563eb" stroke-width="${0.6 / k}"/>` +
          `<text x="${c * cw + cw / 2}" y="${r * ch + ch / 2}" font-size="${Math.min(cw, ch) * 0.18}" text-anchor="middle" dominant-baseline="middle" fill="${used ? '#2563eb' : '#9ca3af'}" font-family="Helvetica, Arial, sans-serif">${label(r, c)}</text>`,
      );
    }
  const map = `<section class="page"><div class="map-title">${title} — assembly map</div><div class="map-sub">${plan.sheets.length} sheet${plan.sheets.length === 1 ? '' : 's'} (${plan.paperLabel} ${plan.orientation})${plan.blank ? ` · ${plan.blank} empty sheet${plan.blank === 1 ? '' : 's'} left out (grey)` : ''}. Print at 100 % ("actual size"), check the 10 cm square on A1, trim one edge of each sheet and tape them as shown.</div><svg xmlns="http://www.w3.org/2000/svg" width="${(W * k).toFixed(1)}mm" height="${(H * k).toFixed(1)}mm" viewBox="0 0 ${W} ${H}"><g opacity="0.55">${shapes}</g>${grid.join('')}</svg></section>`;
  const cross = (x: number, y: number) =>
    `<path d="M${x - 4} ${y}h8M${x} ${y - 4}v8" stroke="#000" stroke-width="0.25"/>`;
  const pages = plan.sheets.map(({ r, c, label: lbl }) => {
    const x = c * cw;
    const y = r * ch;
    const test =
      r === 0 && c === 0
        ? `<g><rect x="${x + 5}" y="${y + 5}" width="100" height="100" fill="none" stroke="#000" stroke-width="0.5"/><text x="${x + 55}" y="${y + 58}" font-size="5" text-anchor="middle" font-family="Helvetica, Arial, sans-serif">10 cm test square</text></g>`
        : '';
    const edge = (rr: number, cc: number, tx: number, ty: number, anchor: string) =>
      has.has(`${rr}:${cc}`)
        ? `<text x="${tx}" y="${ty}" font-size="3.5" text-anchor="${anchor}" fill="#2563eb" font-family="Helvetica, Arial, sans-serif">${label(rr, cc)}</text>`
        : '';
    const marks = [
      cross(x, y),
      cross(x + cw, y),
      cross(x, y + ch),
      cross(x + cw, y + ch),
      edge(r - 1, c, x + cw / 2, y + 4, 'middle'),
      edge(r + 1, c, x + cw / 2, y + ch - 2, 'middle'),
      edge(r, c - 1, x + 2, y + ch / 2, 'start'),
      edge(r, c + 1, x + cw - 2, y + ch / 2, 'end'),
    ].join('');
    return `<section class="page"><svg xmlns="http://www.w3.org/2000/svg" width="${cw}mm" height="${ch}mm" viewBox="${x} ${y} ${cw} ${ch}">${test}${shapes}<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="none" stroke="#999" stroke-width="0.2"/>${marks}<text x="${x + cw - 3}" y="${y + 9}" font-size="7" font-weight="bold" text-anchor="end" fill="#2563eb" font-family="Helvetica, Arial, sans-serif">${lbl}</text></svg><div class="label">${title} · sheet ${lbl} (${rows}×${cols}) · print at 100 % (actual size)</div></section>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} — print on ${plan.paperLabel}</title><style>@page{size:${paper.w}mm ${paper.h}mm;margin:${MARGIN}mm}body{margin:0;font-family:Helvetica,Arial,sans-serif}.page{width:${cw}mm;height:${ch}mm;position:relative;page-break-after:always;overflow:hidden}.page svg{display:block}.label{position:absolute;bottom:1mm;right:2mm;font-size:8pt;color:#555}.map-title{font-size:14pt;font-weight:bold;margin:2mm 0}.map-sub{font-size:9pt;color:#444;margin-bottom:4mm}</style></head><body>${plan.sheets.length > 1 ? map : ''}${pages.join('')}</body></html>`;
}
