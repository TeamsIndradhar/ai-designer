import { describe, expect, it } from 'vitest';

import { seamChecks } from '../blocks/checks.js';
import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import { cutAcross } from './draw.js';
import { alongPolyline, polylineLength, splitPiece } from './ops.js';
import { ensurePath, setEdgeLength } from './path.js';
import {
  blendAcross,
  blendSpots,
  copyNotches,
  cornersToSquare,
  fitLength,
  linkedPieces,
  matchingCorner,
  matchSeamLength,
  notchesAlong,
  pairsOf,
  seamLength,
  seamPairs,
  seamPoints,
  squareCorner,
  walkTransform,
} from './seams.js';

const dress = () =>
  draftToState(null, draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }));
const tpl = (s: ReturnType<typeof dress>, t: string) =>
  s.patternPieces.find((p) => p.draft?.template === t)!;

describe('seam pairs and linked pieces (ADR-069)', () => {
  it('knows which seams sew together and which pieces belong together', () => {
    const s = dress();
    const pairs = seamPairs(s.patternPieces);
    const side = pairs.find((p) => p.id === 'side')!;
    expect(side.status).toBe('ok');
    expect(side.a[0]!.pieceId).toBe(tpl(s, 'bodice_front').pieceId);
    expect(pairs.find((p) => p.id === 'cap')!.multi).toBe(true);
    expect(pairsOf(pairs, { pieceId: tpl(s, 'skirt_back').pieceId, edge: 'side' })[0]!.id).toBe(
      'skirt_side',
    );
    expect(
      linkedPieces(s.patternPieces, tpl(s, 'bodice_front').pieceId).map((p) => p.name),
    ).toEqual([tpl(s, 'bodice_back').name]);
  });

  it('a part cut from a piece still counts in its seams', () => {
    const s = dress();
    const back = tpl(s, 'bodice_back');
    const ys = back.outline.map((p) => p.y);
    const xs = back.outline.map((p) => p.x);
    const y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.7;
    const line = cutAcross(
      back,
      { x: 0, y: 0 },
      { x: Math.min(...xs) - 50, y },
      { x: Math.max(...xs) + 50, y },
    )!;
    const res = splitPiece(back, line, {
      seamName: 'style_seam_1',
      newPieceId: 'pat_lower000001',
    })!;
    expect(res.added.partOf).toBe('bodice_back');
    const pieces = s.patternPieces
      .map((p) => (p.pieceId === back.pieceId ? res.kept : p))
      .concat(res.added);
    const side = seamPairs(pieces).find((p) => p.id === 'side')!;
    expect(side.b).toHaveLength(2);
    expect(side.status).toBe('ok');
    expect(
      seamChecks(
        pieces,
        s.patternPieces.length
          ? draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }).spec
          : null,
      ).find((c) => c.id === 'side')!.status,
    ).toBe('ok');
    expect(seamPairs(pieces).find((p) => p.id === 'style_seam_1')!.status).toBe('ok');
    // The back's counterpart (front) is linked; so is the part when asked from the front side.
    expect(
      linkedPieces(pieces, tpl(s, 'bodice_front').pieceId)
        .map((p) => p.pieceId)
        .sort(),
    ).toEqual([back.pieceId, 'pat_lower000001'].sort());
  });
});

describe('making seams match (ADR-069)', () => {
  it('flags a side seam made longer and matches it back from the free end', () => {
    const s = dress();
    const front = tpl(s, 'bodice_front');
    const longer = setEdgeLength(front, 'side', seamLength(front, 'side') + 15);
    const pieces = s.patternPieces.map((p) => (p.pieceId === front.pieceId ? longer : p));
    const side = seamPairs(pieces).find((p) => p.id === 'side')!;
    expect(side.status).not.toBe('ok');
    const back = tpl(s, 'bodice_back');
    const fixed = matchSeamLength(back, 'side', fitLength(side, 'b'));
    expect(seamLength(fixed, 'side')).toBeCloseTo(side.lengthA, 0);
    // The top (armhole) end stayed where it was.
    const before = seamPoints(back, 'side')!.points[0]!;
    const after = seamPoints(fixed, 'side')!.points[0]!;
    expect(after.x).toBeCloseTo(before.x, 1);
    expect(after.y).toBeCloseTo(before.y, 1);
    const again = pieces.map((p) => (p.pieceId === back.pieceId ? fixed : p));
    expect(seamPairs(again).find((p) => p.id === 'side')!.status).toBe('ok');
  });

  it('copies notches to the partner seam and walks one seam along the other', () => {
    const s = dress();
    const front = tpl(s, 'bodice_front');
    const back = tpl(s, 'bodice_back');
    const sp = seamPoints(front, 'side')!.points;
    const withNotch = { ...front, notches: [...front.notches, alongPolyline(sp, 0.5)] };
    const along = notchesAlong(withNotch, 'side');
    expect(along.length).toBeGreaterThan(0);
    const { piece, added } = copyNotches(withNotch, 'side', back, 'side');
    expect(added).toBeGreaterThan(0);
    const la = polylineLength(sp);
    const lb = polylineLength(seamPoints(back, 'side')!.points);
    const k = Math.abs(la - lb) > 3 ? lb / la : 1;
    const onBack = notchesAlong(piece, 'side');
    for (const d of along) expect(onBack.some((b) => Math.abs(b - d * k) < 3)).toBe(true);
    // Walking: at 0 the back's first side-seam point lies on the front's.
    const f = walkTransform(front, 'side', back, 'side', 0)!;
    const a0 = seamPoints(front, 'side')!.points[0]!;
    const b0 = f(seamPoints(back, 'side')!.points[0]!);
    expect(Math.hypot(a0.x - b0.x, a0.y - b0.y)).toBeLessThan(0.5);
  });
});

describe('corners and blending (ADR-069)', () => {
  it('finds corners that are not square and squares them (and the same corner on the back)', () => {
    const s = dress();
    const front = tpl(s, 'bodice_front');
    const corners = cornersToSquare(front);
    const neck = corners.find((c) => c.curve === 'neck' && c.line === 'cf');
    expect(neck).toBeDefined();
    const fixed = squareCorner(front, neck!.index)!;
    expect(
      cornersToSquare(fixed).find((c) => c.curve === 'neck' && c.line === 'cf'),
    ).toBeUndefined();
    expect(fixed.outline.length).toBeGreaterThan(3);
    const back = tpl(s, 'bodice_back');
    expect(matchingCorner(back, { curve: 'neck', line: 'cb' })).not.toBeNull();
  });

  it('blends a curve across a seam so the two sides run on without a kink', () => {
    const s = dress();
    const spots = blendSpots(s.patternPieces, seamPairs(s.patternPieces));
    const arm = spots.find((x) => x.pairId === 'side' && x.a.curve === 'armhole')!;
    expect(arm).toBeDefined();
    const res = blendAcross(s.patternPieces, arm)!;
    const pieces = s.patternPieces.map((p) =>
      p.pieceId === res.a.pieceId ? res.a : p.pieceId === res.b.pieceId ? res.b : p,
    );
    const after = blendSpots(pieces, seamPairs(pieces)).find(
      (x) => x.pairId === 'side' && x.a.curve === 'armhole',
    );
    expect(after).toBeUndefined();
    // Only the handle at the corner moved: the corner points stay.
    expect(ensurePath(res.a)[arm.a.index]!.x).toBeCloseTo(
      ensurePath(tpl(s, 'bodice_front'))[arm.a.index]!.x,
      2,
    );
  });
});
