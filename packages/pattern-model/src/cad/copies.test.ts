import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import { COPY_GAP_MM, pieceCopies, printablePieces, withCopiesFootprint } from './copies.js';
import { pieceBounds } from './path.js';

const shirt = draftToState(
  null,
  draftPattern({ family: 'top', audience: 'men', size: 'L', style: { topType: 'shirt' } }),
);

describe('every piece to cut (U3, ADR-116)', () => {
  it('gives a mirrored pair its mirror image beside it, same size', () => {
    const pair = shirt.patternPieces.find((p) => p.mirrored && !p.foldLine && p.cutQuantity >= 2)!;
    expect(pair).toBeTruthy();
    const [copy] = pieceCopies(pair);
    expect(copy).toMatchObject({ kind: 'mirror', pieceId: pair.pieceId });
    const a = pieceBounds(pair);
    const b = pieceBounds(copy!.piece);
    expect(b.width).toBeCloseTo(a.width, 3);
    expect(b.height).toBeCloseTo(a.height, 3);
    expect(b.x).toBeCloseTo(a.x + a.width + COPY_GAP_MM, 3);
    // Mirrored: the leftmost point of the original becomes the rightmost of the copy.
    const leftY = pair.outline.reduce((m, p) => (p.x < m.x ? p : m)).y;
    const rightY = copy!.piece.outline.reduce((m, p) => (p.x > m.x ? p : m)).y;
    expect(rightY).toBeCloseTo(leftY, 3);
  });

  it('opens a fold piece out and leaves single pieces alone', () => {
    const fold = shirt.patternPieces.find((p) => p.foldLine)!;
    const [open] = pieceCopies(fold);
    expect(open?.kind).toBe('fold');
    expect(pieceBounds(open!.piece).width).toBeGreaterThan(pieceBounds(fold).width * 1.5);
    const single = shirt.patternPieces.find((p) => !p.foldLine && !p.mirrored);
    if (single) expect(pieceCopies(single)).toEqual([]);
    expect(pieceCopies({ ...fold, foldLine: null, mirrored: true, side: 'left' })).toEqual([]);
  });

  it('gives the layout a footprint covering the piece and its copies', () => {
    const pair = shirt.patternPieces.find((p) => p.mirrored && !p.foldLine && p.cutQuantity >= 2)!;
    const f = pieceBounds(withCopiesFootprint(pair));
    expect(f.width).toBeCloseTo(2 * pieceBounds(pair).width + COPY_GAP_MM, 3);
    const single = { ...pair, mirrored: false };
    expect(withCopiesFootprint(single)).toBe(single);
  });

  it('prints a pair as two pieces and a fold piece opened out (V3)', () => {
    const pieces = shirt.patternPieces;
    const pairs = pieces.filter((p) => p.mirrored && !p.foldLine && !p.side && p.cutQuantity >= 2);
    const out = printablePieces(pieces, true);
    expect(out).toHaveLength(pieces.length + pairs.length);
    const mirror = out.find((p) => p.pieceId === `${pairs[0]!.pieceId}_mirror`)!;
    expect(mirror.name).toBe(`${pairs[0]!.name} (mirror image)`);
    expect(mirror.cutQuantity).toBe(1);
    expect(out.find((p) => p.pieceId === pairs[0]!.pieceId)!.cutQuantity).toBe(1);
    const fold = pieces.find((p) => p.foldLine)!;
    const opened = out.find((p) => p.pieceId === fold.pieceId)!;
    expect(opened.foldLine ?? null).toBeNull();
    expect(pieceBounds(opened).width).toBeGreaterThan(pieceBounds(fold).width * 1.5);
    expect(printablePieces(pieces, false)).toEqual(pieces);
  });
});
