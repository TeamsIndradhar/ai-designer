import { MOTIF_LABEL, type PatternMarking, type PatternPiece } from '@ai-designer/garment-model';

import { centreLine } from '../cad/markings.js';

import { type FlatDrawing, flatMapsOf } from './flat.js';
import type { Pt } from './geometry.js';

/**
 * Masking: what the designer put on the pieces by hand (buttons, eyelets, patches, embroidery,
 * labels) and where it lands on the garment flat, at its real size. The flat with its masks is what
 * the preview look and the tech pack follow. Pure.
 */

/** Ends the label of a button put down with the masking pencil, anywhere on a piece. */
const BY_HAND = /masked$/;

/** Something put on the garment, not construction: it has to show on the garment. */
export function isMask(m: PatternMarking): boolean {
  const label = m.label ?? '';
  if (m.kind === 'button') return !!m.materialId || BY_HAND.test(label);
  if (m.kind === 'drill') return /^eyelet/.test(label);
  return (
    m.kind === 'placement' &&
    m.points.length > 2 &&
    (MOTIF_LABEL.test(label) || /label/.test(label))
  );
}

/** The mark lies across the fold of a half piece, or has its middle on it: one, not one per half. */
export function acrossFold(piece: PatternPiece, points: readonly Pt[]): boolean {
  const fold = piece.foldLine;
  if (!fold) return false;
  const dx = fold.to.x - fold.from.x;
  const dy = fold.to.y - fold.from.y;
  const L = Math.hypot(dx, dy) || 1;
  const d = points.map((p) => ((p.x - fold.from.x) * dy - (p.y - fold.from.y) * dx) / L);
  const lo = Math.min(...d);
  const hi = Math.max(...d);
  return Math.abs((lo + hi) / 2) < 2 || (lo < -2 && hi > 2);
}

/**
 * How many buttons one button mark stands for. A row on the centre front closes the garment and is
 * sewn on once; a button masked anywhere else (a sleeve, a pocket) is on every piece cut and on both
 * halves of a piece cut on the fold.
 */
export function buttonCopies(piece: PatternPiece, m: PatternMarking): number {
  const at = m.points[0];
  if (m.oneSide || m.kind !== 'button' || !at || !BY_HAND.test(m.label ?? '')) return 1;
  const cl = centreLine(piece);
  if (cl) {
    const dx = cl.to.x - cl.from.x;
    const dy = cl.to.y - cl.from.y;
    const L = Math.hypot(dx, dy) || 1;
    if (Math.abs((at.x - cl.from.x) * dy - (at.y - cl.from.y) * dx) / L < 25) return 1;
  }
  return Math.max(1, piece.cutQuantity) * (piece.foldLine && !acrossFold(piece, [at]) ? 2 : 1);
}

/** "button Ø 1.1 cm, masked" → 11; null when the label has no size. */
export function markDiameter(m: PatternMarking): number | null {
  const n = /Ø (\d+(?:\.\d+)?) cm/.exec(m.label ?? '');
  return n ? Number(n[1]) * 10 : null;
}

export interface FlatMask {
  pieceId: string;
  kind: 'button' | 'eyelet' | 'box';
  label: string;
  materialId: string | null;
  /** Middle of it on the flat (mm). */
  at: Pt;
  /** Radius of a button or an eyelet (mm). */
  r: number;
  /** Corners of a box (a patch, embroidery, a label). */
  points: Pt[];
}

/** The masks of the pieces drawn in `d`, each where it is on the garment. */
export function flatMasks(d: FlatDrawing, pieces: readonly PatternPiece[]): FlatMask[] {
  const out: FlatMask[] = [];
  for (const piece of pieces) {
    if (!d.drawn.includes(piece.pieceId)) continue;
    const marks = (piece.markings ?? []).filter(isMask);
    if (!marks.length) continue;
    const maps = flatMapsOf(d, pieces, piece.pieceId);
    for (const m of marks) {
      const own: FlatMask[] = [];
      for (const map of m.oneSide || acrossFold(piece, m.points) ? maps.slice(0, 1) : maps) {
        const points = m.points.map(map);
        const at = {
          x: (Math.min(...points.map((p) => p.x)) + Math.max(...points.map((p) => p.x))) / 2,
          y: (Math.min(...points.map((p) => p.y)) + Math.max(...points.map((p) => p.y))) / 2,
        };
        // Both halves meet on the centre line: the same one.
        if (own.some((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) < 2)) continue;
        own.push({
          pieceId: piece.pieceId,
          kind: m.kind === 'button' ? 'button' : m.kind === 'drill' ? 'eyelet' : 'box',
          label: m.label ?? '',
          materialId: m.materialId ?? null,
          at,
          r: (markDiameter(m) ?? (m.kind === 'button' ? 11 : 5)) / 2,
          points: m.kind === 'placement' ? points : [],
        });
      }
      out.push(...own);
    }
  }
  return out;
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The masks as SVG, in flat mm; each in its material's colour, with its picture when there is one. */
export function flatMasksSvg(
  masks: readonly FlatMask[],
  look: (m: FlatMask) => { color: string | null; picture: string | null },
): string {
  const ink = 'stroke="#111" stroke-width="0.8"';
  return masks
    .map((m) => {
      const { color, picture } = look(m);
      if (m.kind !== 'box') {
        const r = Math.max(m.r, 3.5);
        return m.kind === 'button'
          ? `<circle cx="${f(m.at.x)}" cy="${f(m.at.y)}" r="${f(r)}" fill="${color ?? '#fff'}" ${ink}/><circle cx="${f(m.at.x)}" cy="${f(m.at.y)}" r="${f(r * 0.25)}" fill="#111" stroke="none"/>`
          : `<circle cx="${f(m.at.x)}" cy="${f(m.at.y)}" r="${f(r)}" fill="#fff" stroke="${color ?? '#6b7280'}" stroke-width="2"/>`;
      }
      const xs = m.points.map((p) => p.x);
      const ys = m.points.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const box = `<polygon points="${m.points.map((p) => `${f(p.x)},${f(p.y)}`).join(' ')}" fill="${color ?? '#e5e7eb'}" ${picture ? 'fill-opacity="0"' : 'fill-opacity="0.75"'} ${ink} stroke-dasharray="3 2"/>`;
      return picture
        ? `<image x="${f(x)}" y="${f(y)}" width="${f(Math.max(...xs) - x)}" height="${f(Math.max(...ys) - y)}" href="${esc(picture)}" preserveAspectRatio="xMidYMid meet"/>${box}`
        : box;
    })
    .join('');
}
