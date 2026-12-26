import type { PatternPiece, Trim } from '@ai-designer/garment-model';

import { outwardSign, trimDecor, trimLine, type TrimPrim } from '../cad/trim.js';

import { type FlatDrawing, flatMapsOf } from './flat.js';
import type { Pt } from './geometry.js';

/**
 * Trims on the garment flat (ADR-083): each trim's line is carried from its piece onto the flat
 * (both halves of a symmetric piece) and drawn there at its real width.
 */

export interface FlatTrim {
  trimId: string;
  kind: Trim['kind'];
  prims: TrimPrim[];
  /** Box round the drawn trim (flat mm). */
  bounds: { x: number; y: number; width: number; height: number };
}

export function flatTrims(
  d: FlatDrawing,
  pieces: readonly PatternPiece[],
  trims: readonly Trim[] | undefined,
): FlatTrim[] {
  if (!trims?.length) return [];
  const out: FlatTrim[] = [];
  for (const t of trims) {
    const piece = pieces.find((p) => p.pieceId === t.pieceId);
    if (!piece || !d.drawn.includes(piece.pieceId)) continue;
    const line = trimLine(piece, t);
    if (line.length < 2) continue;
    const sign = outwardSign(piece, line);
    const prims: TrimPrim[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    for (const map of flatMapsOf(d, pieces, piece.pieceId)) {
      const mapped = line.map(map);
      for (const q of mapped) {
        xs.push(q.x - t.widthMm, q.x + t.widthMm);
        ys.push(q.y - t.widthMm, q.y + t.widthMm);
      }
      // A mirrored map turns the line's left normal over: keep "out" pointing out.
      const flip = handedness(map, line) < 0 ? -1 : 1;
      prims.push(...trimDecor(mapped, t, (sign * flip) as 1 | -1));
    }
    if (prims.length) {
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      out.push({
        trimId: t.id,
        kind: t.kind,
        prims,
        bounds: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
      });
    }
  }
  return out;
}

/** The drawing's box grown to hold its trims. */
export function boundsWithTrims(
  b: FlatDrawing['bounds'],
  trims: readonly FlatTrim[] | undefined,
): FlatDrawing['bounds'] {
  if (!trims?.length) return b;
  let x0 = b.x;
  let y0 = b.y;
  let x1 = b.x + b.width;
  let y1 = b.y + b.height;
  for (const t of trims) {
    x0 = Math.min(x0, t.bounds.x);
    y0 = Math.min(y0, t.bounds.y);
    x1 = Math.max(x1, t.bounds.x + t.bounds.width);
    y1 = Math.max(y1, t.bounds.y + t.bounds.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function handedness(map: (p: Pt) => Pt, line: readonly Pt[]): number {
  const p = line[Math.floor(line.length / 2)]!;
  const a = map(p);
  const bx = map({ x: p.x + 1, y: p.y });
  const by = map({ x: p.x, y: p.y + 1 });
  return (bx.x - a.x) * (by.y - a.y) - (bx.y - a.y) * (by.x - a.x);
}
