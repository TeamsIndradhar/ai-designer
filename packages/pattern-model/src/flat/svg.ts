import { trimPrimsSvg } from '../cad/trim.js';

import type { FlatDrawing, FlatLineKind, FlatShape } from './flat.js';
import { type Paint, paintDefs, paintFill } from './paint.js';
import { boundsWithTrims, type FlatTrim } from './trims.js';

/**
 * A garment flat as SVG (ADR-065): black lines on white, technical-flat line weights. The outline
 * comes out heavier than the inner seams by drawing every shape twice — a wide stroke under all
 * fills, then white fills with the thin seam stroke — so only the outer half of the wide stroke
 * stays visible. Strokes do not scale with the drawing (`non-scaling-stroke`, px).
 */

const STYLE: Record<FlatLineKind, string> = {
  seam: 'stroke-width="1"',
  dart: 'stroke-width="1"',
  stitch: 'stroke-width="0.8" stroke-dasharray="3 2"',
  fold: 'stroke-width="0.7" stroke-dasharray="6 3"',
  pleat: 'stroke-width="0.8"',
  gather: 'stroke-width="0.6"',
  zip: 'stroke-width="1.2" stroke-dasharray="1.5 1"',
};

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const pts = (ps: readonly { x: number; y: number }[]) =>
  ps.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');

export interface FlatSvgOptions {
  /** Margin around the drawing (mm). */
  padding?: number;
  /** Line colour. */
  ink?: string;
  /** Outline weight (px); inner seams are 1 px. */
  outline?: number;
  /** Width/height attributes (default: none, the SVG scales to its box). */
  width?: number;
  height?: number;
  /** Colours / prints per shape (ADR-079, `flatPainter`); default white. */
  paint?: ((shape: FlatShape) => Paint) | null;
  /** Trims on top of the garment (ADR-083, `flatTrims`). */
  trims?: readonly FlatTrim[];
  /** What was masked on the garment, as SVG (`flatMasksSvg`). */
  masks?: string;
}

export function flatSvg(d: FlatDrawing, opts: FlatSvgOptions = {}): string {
  const pad = opts.padding ?? 20;
  const ink = opts.ink ?? '#111';
  const b = boundsWithTrims(d.bounds, opts.trims);
  const vb = `${f(b.x - pad)} ${f(b.y - pad)} ${f(b.width + 2 * pad)} ${f(b.height + 2 * pad)}`;
  const size =
    (opts.width ? ` width="${opts.width}"` : '') + (opts.height ? ` height="${opts.height}"` : '');
  const ns = 'vector-effect="non-scaling-stroke"';
  const halo = d.shapes
    .map((s) => `<polygon points="${pts(s.points)}" stroke-width="${(opts.outline ?? 1.6) * 2}"/>`)
    .join('');
  const line = (l: FlatDrawing['lines'][number]) =>
    `<polyline points="${pts(l.points)}" fill="none" ${STYLE[l.kind]} data-kind="${l.kind}"/>`;
  const mark = (m: FlatDrawing['marks'][number]) =>
    m.kind === 'button'
      ? `<circle cx="${f(m.at.x)}" cy="${f(m.at.y)}" r="${f(m.size)}" fill="#fff" stroke-width="0.8"/>`
      : `<line x1="${f(m.at.x)}" y1="${f(m.at.y - m.size)}" x2="${f(m.at.x)}" y2="${f(m.at.y + m.size)}" stroke-width="0.8"/>`;
  const paints = d.shapes.map((s) => opts.paint?.(s) ?? ({ kind: 'none' } as Paint));
  const fills = paints.map(paintFill);
  const defs = [...new Map(paints.map((p) => [paintFill(p), paintDefs(p)])).values()].join('');
  // Shapes in order; each piece's lines and marks right after it, so pieces on top cover them.
  let body = '';
  for (let i = 0; i <= d.shapes.length; i++) {
    const s = d.shapes[i - 1];
    if (s)
      body += `<polygon points="${pts(s.points)}" fill="${fills[i - 1]}" stroke-width="1" data-role="${s.role}"/>`;
    body += d.lines
      .filter((l) => l.over === i)
      .map(line)
      .join('');
    body += d.marks
      .filter((m) => m.over === i)
      .map(mark)
      .join('');
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"${size} fill="none" stroke="${ink}" stroke-linejoin="round" stroke-linecap="round">` +
    `<style>g *{vector-effect:non-scaling-stroke}</style>` +
    (defs ? `<defs>${defs}</defs>` : '') +
    `<rect x="${f(b.x - pad)}" y="${f(b.y - pad)}" width="${f(b.width + 2 * pad)}" height="${f(b.height + 2 * pad)}" fill="#fff" stroke="none"/>` +
    `<g ${ns}>${halo}</g><g>${body}</g>` +
    (opts.trims?.length
      ? `<g data-trims="${opts.trims.length}">${opts.trims.map((t) => `<g data-trim="${t.kind}">${trimPrimsSvg(t.prims)}</g>`).join('')}</g>`
      : '') +
    (opts.masks ? `<g data-masks="1">${opts.masks}</g>` : '') +
    `</svg>`
  );
}
