import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { specForSize } from '../blocks/sizes.js';
import { draftToState } from '../blocks/state.js';

import { cutAcross } from './draw.js';
import { gradePiece, nestedOutlines, onlyFitChanged } from './grading.js';
import { splitPiece } from './ops.js';
import { pieceBounds, spreadPiece } from './path.js';

const spec = (size = 'M', style = {}) =>
  draftPattern({ family: 'dress', audience: 'women', size, style }).spec;
const state = (size = 'M') => draftToState(null, draftPattern(spec(size)));
const tpl = (s: ReturnType<typeof state>, t: string) =>
  s.patternPieces.find((p) => p.draft?.template === t)!;

describe('grading (ADR-072)', () => {
  it('a drafted piece graded to another size matches the drafted piece of that size', () => {
    const m = tpl(state('M'), 'bodice_front');
    const l = tpl(state('L'), 'bodice_front');
    const g = gradePiece(m, spec('M'), spec('L'));
    const bg = pieceBounds(g);
    const bl = pieceBounds(l);
    expect(bg.width).toBeCloseTo(bl.width, -0.3);
    expect(bg.height).toBeCloseTo(bl.height, -0.3);
  });

  it('a hand-edited piece keeps its edit when graded', () => {
    const m = tpl(state('M'), 'skirt_front');
    const b = pieceBounds(m);
    const longer = spreadPiece(
      m,
      { point: { x: b.cx, y: b.y + b.height * 0.6 }, dir: { x: 1, y: 0 } },
      40,
    );
    expect(longer.source).toBe('user');
    const g = gradePiece(longer, spec('M'), spec('XL'));
    const lXL = pieceBounds(tpl(state('XL'), 'skirt_front'));
    // Wider like XL, still 4 cm longer than the drafted XL.
    expect(pieceBounds(g).width).toBeCloseTo(lXL.width, -0.5);
    expect(pieceBounds(g).height - lXL.height).toBeGreaterThan(30);
    expect(pieceBounds(g).height - lXL.height).toBeLessThan(50);
    expect(g.source).toBe('user');
  });

  it('a size change in the Sizes tab grades the kept hand-edited and cut pieces', () => {
    const s = state('M');
    const back = tpl(s, 'bodice_back');
    const xs = back.outline.map((p) => p.x);
    const ys = back.outline.map((p) => p.y);
    const y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.6;
    const res = splitPiece(
      back,
      cutAcross(
        back,
        { x: 0, y: 0 },
        { x: Math.min(...xs) - 50, y },
        { x: Math.max(...xs) + 50, y },
      )!,
      {
        seamName: 'style_seam_1',
        newPieceId: 'pat_lower000001',
      },
    )!;
    const pieces = s.patternPieces
      .map((p) => (p.pieceId === back.pieceId ? res.kept : p))
      .concat(res.added);
    const next = draftToState(
      { components: s.components, patternPieces: pieces },
      draftPattern(spec('XL')),
      {
        gradeFrom: spec('M'),
      },
    );
    const kept = next.patternPieces.find((p) => p.pieceId === back.pieceId)!;
    const lower = next.patternPieces.find((p) => p.pieceId === 'pat_lower000001')!;
    expect(pieceBounds(kept).width).toBeGreaterThan(pieceBounds(res.kept).width + 5);
    expect(pieceBounds(lower).width).toBeGreaterThan(pieceBounds(res.added).width + 5);
    // A style change does not grade (the kept piece stays as it was).
    expect(onlyFitChanged(spec('M'), spec('M', { sleeve: 'long' }))).toBe(false);
  });

  it('draws every size of every piece for the all-sizes view', () => {
    const s = state('M');
    const sets = nestedOutlines(s.patternPieces, spec('M'), ['S', 'M', 'L']);
    expect(sets.map((x) => x.size)).toEqual(['S', 'M', 'L']);
    const id = tpl(s, 'bodice_front').pieceId;
    const w = (i: number) => {
      const xs = sets[i]!.outlines.get(id)!.map((p) => p.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(w(0)).toBeLessThan(w(1));
    expect(w(1)).toBeLessThan(w(2));
    expect(specForSize(spec('M'), 'L').size).toBe('L');
  });
});
