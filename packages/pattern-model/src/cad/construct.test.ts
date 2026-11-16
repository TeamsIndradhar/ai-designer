import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import {
  addDart,
  addExtension,
  addFullness,
  addPleat,
  dartsOf,
  dartToGathers,
  easeSeam,
  foldPiece,
  makeFacing,
  moveDart,
  removeDart,
  resizeDart,
  symmetryAxis,
  unfoldPiece,
} from './construct.js';
import { polygonArea } from './ops.js';
import { ensurePath, edgeSegments, pathEdgeLength, pieceBounds } from './path.js';
import { seamLength, seamPairs } from './seams.js';

const state = (family: 'dress' | 'skirt' | 'top') =>
  draftToState(
    null,
    draftPattern({ family, audience: 'women', size: 'M', style: { darts: true } }),
  );
const tpl = (s: ReturnType<typeof state>, t: string) =>
  s.patternPieces.find((p) => p.draft?.template === t)!;
const area = (p: { outline: { x: number; y: number }[] }) => Math.abs(polygonArea(p.outline));
const intake = (p: { edges?: { name: string; intakeMm: number }[] }, e: string) =>
  p.edges?.find((x) => x.name === e)?.intakeMm ?? 0;
const midOf = (p: ReturnType<typeof tpl>, edge: string) => {
  const path = ensurePath(p);
  const segs = edgeSegments(path, edge);
  const a = path[segs[0]!]!;
  const b = path[(segs[segs.length - 1]! + 1) % path.length]!;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

describe('darts (ADR-070)', () => {
  it('moves the bust dart from the side seam to the shoulder without changing the fit', () => {
    const s = state('dress');
    const front = tpl(s, 'bodice_front');
    const bust = dartsOf(front).find((d) => d.edge === 'side')!;
    expect(bust.widthMm).toBeGreaterThan(20);
    const sewnShoulder = seamLength(front, 'shoulder');
    const sewnSide = seamLength(front, 'side');
    const moved = moveDart(front, bust.index, midOf(front, 'shoulder'))!;
    expect(moved).not.toBeNull();
    const darts = dartsOf(moved);
    expect(darts.some((d) => d.edge === 'shoulder')).toBe(true);
    expect(darts.some((d) => d.edge === 'side')).toBe(false);
    expect(intake(moved, 'side')).toBeLessThan(1);
    expect(intake(moved, 'shoulder')).toBeGreaterThan(15);
    // Sewn lengths stay the same: the front still fits the back.
    expect(seamLength(moved, 'shoulder')).toBeCloseTo(sewnShoulder, -0.5);
    expect(seamLength(moved, 'side')).toBeCloseTo(sewnSide, -0.5);
    const pieces = s.patternPieces.map((p) => (p.pieceId === front.pieceId ? moved : p));
    expect(seamPairs(pieces).find((p) => p.id === 'side')!.status).toBe('ok');
    expect(moved.foldLine).toEqual(front.foldLine);
  });

  it('splits a dart, resizes it, turns it into gathers, removes it and adds a new one', () => {
    const s = state('dress');
    const front = tpl(s, 'bodice_front');
    const bust = dartsOf(front).find((d) => d.edge === 'side')!;
    const split = moveDart(front, bust.index, midOf(front, 'shoulder'), 0.5)!;
    expect(intake(split, 'side')).toBeGreaterThan(bust.widthMm * 0.35);
    expect(intake(split, 'shoulder')).toBeGreaterThan(5);
    expect(dartsOf(split)).toHaveLength(dartsOf(front).length + 1);
    const wider = resizeDart(front, bust.index, { widthMm: bust.widthMm + 10 })!;
    expect(intake(wider, 'side')).toBeCloseTo(intake(front, 'side') + 10, 1);
    const g = dartToGathers(front, bust.index)!;
    expect(g.markings![bust.index]!.kind).toBe('gather');
    expect(intake(g, 'side')).toBe(intake(front, 'side'));
    const gone = removeDart(front, bust.index)!;
    expect(intake(gone, 'side')).toBeLessThan(1);
    const b = pieceBounds(front);
    const added = addDart(gone, midOf(front, 'shoulder'), { x: b.cx, y: b.cy }, 15);
    expect(dartsOf(added).some((d) => d.edge === 'shoulder')).toBe(true);
    expect(intake(added, 'shoulder')).toBeCloseTo(15, 1);
  });
});

describe('fullness, pleats, facings, extensions, ease (ADR-070)', () => {
  it('flares a skirt hem without changing the waist', () => {
    const s = state('skirt');
    const skirt = tpl(s, 'skirt_front');
    const hem0 = pathEdgeLength(ensurePath(skirt), 'hem');
    const waist0 = pathEdgeLength(ensurePath(skirt), 'waist');
    const flared = addFullness(skirt, 'hem', 100, 3)!;
    expect(flared).not.toBeNull();
    expect(pathEdgeLength(ensurePath(flared), 'hem')).toBeGreaterThan(hem0 + 85);
    expect(pathEdgeLength(ensurePath(flared), 'hem')).toBeLessThan(hem0 + 115);
    expect(pathEdgeLength(ensurePath(flared), 'waist')).toBeCloseTo(waist0, 0);
  });

  it('adds a knife pleat and a box pleat (spread, marks, waist intake)', () => {
    const s = state('skirt');
    const skirt = tpl(s, 'skirt_front');
    const b = pieceBounds(skirt);
    const knife = addPleat(skirt, { x: b.x + b.width * 0.6, y: b.cy }, 30, 'knife')!;
    expect(pieceBounds(knife).width).toBeCloseTo(b.width + 60, 0);
    expect(intake(knife, 'waist')).toBeCloseTo(intake(skirt, 'waist') + 60, 1);
    expect(knife.markings!.filter((m) => m.kind === 'pleat')).toHaveLength(2);
    const box = addPleat(skirt, { x: b.x + b.width * 0.6, y: b.cy }, 40, 'box')!;
    expect(box.markings!.filter((m) => m.kind === 'pleat')).toHaveLength(3);
  });

  it('makes a neck facing, a button stand on a front cut on the fold, and eases a sleeve cap', () => {
    const s = state('top');
    const front = tpl(s, 'front');
    const facing = makeFacing(front, 'neck', 50, 'pat_facing00001')!;
    expect(facing.pieceId).toBe('pat_facing00001');
    expect(area(facing)).toBeLessThan(area(front) / 3);
    const stand = addExtension(front, 'cf', 'button_stand')!;
    expect(stand.foldLine).toBeNull();
    expect(stand.cutQuantity).toBeGreaterThanOrEqual(2);
    expect(pieceBounds(stand).width).toBeCloseTo(pieceBounds(front).width + 20, 0);
    expect(stand.markings!.some((m) => m.label === 'centre front')).toBe(true);
    const placket = addExtension(front, 'cf', 'grown_on_placket')!;
    expect(placket.markings!.filter((m) => m.kind === 'fold')).toHaveLength(2);
    const sleeve = tpl(s, 'sleeve');
    const cap0 = seamLength(sleeve, 'cap');
    const eased = easeSeam(sleeve, 'cap', cap0 + 10)!;
    expect(seamLength(eased, 'cap')).toBeCloseTo(cap0 + 10, 0);
    const ends = (p: typeof sleeve) => {
      const path = ensurePath(p);
      const segs = edgeSegments(path, 'cap');
      return [path[segs[0]!]!, path[(segs[segs.length - 1]! + 1) % path.length]!];
    };
    const [a0, b0] = ends(sleeve);
    const [a1, b1] = ends(eased);
    expect(a1!.x).toBeCloseTo(a0!.x, 1);
    expect(b1!.y).toBeCloseTo(b0!.y, 1);
  });
});

describe('fold and unfold (ADR-070)', () => {
  it('unfolds a piece cut on the fold and folds it back', () => {
    const s = state('skirt');
    const skirt = tpl(s, 'skirt_front');
    const full = unfoldPiece(skirt)!;
    expect(full.foldLine).toBeNull();
    expect(Math.abs(area(full) / (area(skirt) * 2) - 1)).toBeLessThan(0.005);
    expect(full.edges!.some((e) => e.name === 'side_mirror')).toBe(true);
    expect(full.markings!.filter((m) => m.kind === 'dart')).toHaveLength(
      skirt.markings!.filter((m) => m.kind === 'dart').length * 2,
    );
    expect(symmetryAxis(full)).not.toBeNull();
    const half = foldPiece(full)!;
    expect(half.foldLine).not.toBeNull();
    expect(Math.abs(area(half) / area(skirt) - 1)).toBeLessThan(0.005);
    expect(half.edges!.some((e) => e.name === 'side')).toBe(true);
  });
});
