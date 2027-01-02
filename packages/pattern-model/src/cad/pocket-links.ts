import type { PatternPiece } from '@ai-designer/garment-model';

import { recipeOf } from '../flat/recipes.js';

import { templateOf } from './seams.js';

/** A pocket's pattern piece and the mark on another piece where it is sewn on. */
export interface PocketLink {
  pocketId: string;
  pieceId: string;
  /** Place in the piece's `markings`. */
  index: number;
}

/** A piece that is a pocket itself (not its flap or bag). */
export function isPocketPiece(p: PatternPiece): boolean {
  const t = templateOf(p);
  if (t) return recipeOf(t).role === 'pocket';
  return /pocket/i.test(p.name);
}

/**
 * Which pocket goes where, paired the way the garment drawing does it: a mark takes the pocket its
 * words name ("chest pocket (left front)"), else the next one without a place. A second mark with
 * the same words shares its pocket (cut twice). Pass the pieces of one garment. Pure.
 */
export function pocketLinks(pieces: readonly PatternPiece[]): PocketLink[] {
  const pockets = pieces.filter(isPocketPiece);
  if (!pockets.length) return [];
  const used = new Set<string>();
  const out: PocketLink[] = [];
  for (const p of pieces) {
    if (isPocketPiece(p)) continue;
    (p.markings ?? []).forEach((m, index) => {
      const words = (m.label ?? '').toLowerCase();
      if (m.kind !== 'placement' || m.points.length < 2 || !words.includes('pocket')) return;
      const named = (x: PatternPiece) => words.includes(x.name.toLowerCase().split(' ')[0]!);
      const pick =
        pockets.find((x) => !used.has(x.pieceId) && named(x)) ??
        pockets.find((x) => !used.has(x.pieceId)) ??
        pockets.find(named);
      if (!pick) return;
      used.add(pick.pieceId);
      out.push({ pocketId: pick.pieceId, pieceId: p.pieceId, index });
    });
  }
  return out;
}
