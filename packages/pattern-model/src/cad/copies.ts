import type { PatternPiece } from '@ai-designer/garment-model';

import { unfoldPiece } from './construct.js';
import { mirrorPiece, pieceBounds } from './path.js';

/**
 * Every piece to cut, shown (owner request U3, ADR-116): a piece cut as a mirrored pair gets its
 * mirror image beside it; a piece cut on the fold gets its other half opened out. The copies are
 * drawn from the piece itself, so every edit, redraft and size change shows on both; they are not
 * pieces of their own (to make the sides differ the user splits the pair, ADR-086).
 */
export interface PieceCopy {
  /** The piece the copy is drawn from. */
  pieceId: string;
  kind: 'mirror' | 'fold';
  /** The copy's geometry, in the original piece's coordinates (draw it at the piece's offset). */
  piece: PatternPiece;
  label: string;
}

/** Space between a piece and its mirror image (mm). */
export const COPY_GAP_MM = 60;

export function pieceCopies(piece: PatternPiece): PieceCopy[] {
  if (piece.foldLine) {
    const open = unfoldPiece(piece);
    return open
      ? [{ pieceId: piece.pieceId, kind: 'fold', piece: open, label: `${piece.name} · opened out` }]
      : [];
  }
  // A piece split out of a pair (ADR-086) is one side only; cut-once pieces have no copy.
  if (!piece.mirrored || piece.side || piece.cutQuantity < 2) return [];
  const b = pieceBounds(piece);
  const shift = b.width + COPY_GAP_MM;
  const flipped = mirrorPiece(piece, 'vertical');
  const moved = {
    ...flipped,
    outline: flipped.outline.map((p) => ({ x: p.x + shift, y: p.y })),
    ...(flipped.path
      ? {
          path: flipped.path.map((n) => ({
            ...n,
            x: n.x + shift,
            in: n.in ? { x: n.in.x + shift, y: n.in.y } : null,
            out: n.out ? { x: n.out.x + shift, y: n.out.y } : null,
          })),
        }
      : {}),
    notches: flipped.notches.map((p) => ({ x: p.x + shift, y: p.y })),
    grainline: flipped.grainline
      ? {
          from: { x: flipped.grainline.from.x + shift, y: flipped.grainline.from.y },
          to: { x: flipped.grainline.to.x + shift, y: flipped.grainline.to.y },
        }
      : null,
    markings: flipped.markings?.map((m) => ({
      ...m,
      points: m.points.map((p) => ({ x: p.x + shift, y: p.y })),
    })),
  } as PatternPiece;
  return [
    {
      pieceId: piece.pieceId,
      kind: 'mirror',
      piece: moved,
      label: `${piece.name} · mirror image (other side)`,
    },
  ];
}

/**
 * The area a piece takes with its copies, as a stand-in piece for the canvas layout and extent:
 * the same id and canvas position, a rectangle covering the piece and its copies.
 */
export function withCopiesFootprint<T extends PatternPiece>(piece: T): T {
  const copies = pieceCopies(piece);
  if (!copies.length) return piece;
  const boxes = [piece, ...copies.map((c) => c.piece)].map((p) => pieceBounds(p));
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return {
    ...piece,
    outline: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    path: undefined,
    edges: undefined,
    foldLine: null,
  };
}

/**
 * Pieces to print (owner request V3, ADR-120): with copies, a mirrored pair prints as two pieces —
 * the piece and its mirror image ("… (mirror image)") — each cut once per pair, and a fold piece
 * prints opened out. Without copies the pieces are unchanged ("Cut 2 (pair)", "on the fold").
 */
export function printablePieces<T extends PatternPiece>(
  pieces: readonly T[],
  withCopies: boolean,
): T[] {
  if (!withCopies) return [...pieces];
  const out: T[] = [];
  for (const p of pieces) {
    const [copy] = pieceCopies(p);
    if (!copy) {
      out.push(p);
    } else if (copy.kind === 'fold') {
      out.push({ ...p, ...copy.piece, pieceId: p.pieceId, name: p.name } as T);
    } else {
      const each = Math.max(1, Math.round(p.cutQuantity / 2));
      out.push({ ...p, cutQuantity: each, mirrored: false });
      out.push({
        ...p,
        ...mirrorPiece(p, 'vertical'),
        pieceId: `${p.pieceId}_mirror`,
        name: `${p.name} (mirror image)`,
        cutQuantity: each,
        mirrored: false,
        canvas: undefined,
      } as T);
    }
  }
  return out;
}
