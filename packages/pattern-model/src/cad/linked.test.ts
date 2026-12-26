import type { PatternPiece } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';
import { garmentFlats } from '../flat/flat.js';

import {
  areaEditOn,
  followUps,
  applyFollowUps,
  markAcross,
  pairInfo,
  partnersOf,
  splitPair,
} from './linked.js';
import { pieceOutline } from './markup.js';
import { ensurePath, withPath } from './path.js';
import { seamLength, seamPairs } from './seams.js';

const shirt = () =>
  draftToState(
    null,
    draftPattern({
      family: 'top',
      audience: 'men',
      size: 'M',
      style: { topType: 'tshirt', sleeve: 'short', cuff: 'band' },
    } as never),
  ).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t)!;

/** The sleeve with its hem redrawn into a V: a point 70 mm below the middle of the hem. */
function vHem(sleeve: PatternPiece): PatternPiece {
  const path = ensurePath(sleeve);
  const i = path.findIndex((n) => n.seg === 'hem');
  const a = path[i]!;
  const b = path[(i + 1) % path.length]!;
  const tip = {
    x: (a.x + b.x) / 2,
    y: Math.max(a.y, b.y) + 70,
    in: null,
    out: null,
    seg: 'hem',
    smooth: false,
  };
  return withPath(sleeve, [...path.slice(0, i + 1), tip, ...path.slice(i + 1)]);
}

describe('pairs, symmetry and relativity (ADR-086)', () => {
  it('says what a piece stands for', () => {
    const ps = shirt();
    expect(pairInfo(tpl(ps, 'sleeve'))).toMatchObject({ kind: 'pair', canSplit: true });
    expect(pairInfo(tpl(ps, 'sleeve')).label).toMatch(/^Both sleeves/);
    expect(pairInfo(tpl(ps, 'back'))).toMatchObject({ kind: 'fold', canSplit: false });
  });

  it('splits a pair into a left and a right sleeve; seam checks still count one', () => {
    const ps = shirt();
    const sleeve = tpl(ps, 'sleeve');
    const { left, right } = splitPair(sleeve, 'pat_rightsleeve01');
    expect([left.name, right.name]).toEqual(['Left sleeve', 'Right sleeve']);
    expect([left.cutQuantity, right.cutQuantity, left.side, right.side]).toEqual([
      1,
      1,
      'left',
      'right',
    ]);
    const split = [...ps.filter((p) => p !== sleeve), left, right];
    const cap = seamPairs(split).find((p) => p.id.endsWith('cap'))!;
    const capBefore = seamPairs(ps).find((p) => p.id.endsWith('cap'))!;
    expect(cap.lengthB).toBeCloseTo(capBefore.lengthB, 0);
    expect(partnersOf(split, left).map((p) => p.name)).toContain('Right sleeve');
    // The flat draws both sleeves.
    const f = garmentFlats(split).front;
    expect(f.shapes.filter((s) => s.role === 'sleeve')).toHaveLength(2);
  });

  it('a V-shaped sleeve hem shows on the flat and the band follows', () => {
    const ps = shirt();
    const sleeve = tpl(ps, 'sleeve');
    const band = tpl(ps, 'sleeve_band');
    const v = vHem(sleeve);
    expect(seamLength(v, 'hem')).toBeGreaterThan(seamLength(sleeve, 'hem') + 10);
    const after = ps.map((p) => (p === sleeve ? v : p));
    // The flat sleeve grows by the V (its area), it does not keep the straight hem.
    const area = (pieces: PatternPiece[]) =>
      garmentFlats(pieces)
        .front.shapes.filter((s) => s.role === 'sleeve')
        .reduce((sum, s) => {
          let a = 0;
          s.points.forEach((p, k) => {
            const q = s.points[(k + 1) % s.points.length]!;
            a += p.x * q.y - q.x * p.y;
          });
          return sum + Math.abs(a / 2);
        }, 0);
    expect(area(after)).toBeGreaterThan(area(ps) * 1.08);
    // Relativity: the sleeve band must get the new hem length.
    const fx = followUps(ps, after, new Set([sleeve.pieceId]));
    const f = fx.find((x) => x.piece.pieceId === band.pieceId)!;
    expect(f.label).toMatch(/^Sleeve band: shape it along the hem/);
    const [fixed] = applyFollowUps(after, [f]);
    expect(fixed!.foldLine).toBeNull();
    expect(seamLength(fixed!, 'top')).toBeGreaterThan(seamLength(band, 'top') + 10);
  });

  it('the same area change on the partner piece', () => {
    const ps = shirt();
    const front = tpl(ps, 'front');
    const back = tpl(ps, 'back');
    const o = pieceOutline(front);
    const corner = o.reduce((m, q) => (q.y + q.x > m.y + m.x ? q : m));
    const area = [
      { x: corner.x - 30, y: corner.y - 30 },
      { x: corner.x + 30, y: corner.y - 30 },
      { x: corner.x + 30, y: corner.y + 30 },
      { x: corner.x - 30, y: corner.y + 30 },
    ];
    const r = areaEditOn(front, [back], area, 'remove');
    expect(r.done.length + r.skipped.length).toBe(1);
  });

  it('a shirt front split into left and right: each side drawn from its own piece', () => {
    const ps = draftToState(
      null,
      draftPattern({
        family: 'top',
        audience: 'men',
        size: 'M',
        style: {
          topType: 'shirt',
          collar: 'shirt',
          closure: 'front_buttons',
          sleeve: 'long',
          cuff: 'shirt',
        },
      } as never),
    ).patternPieces;
    const front = tpl(ps, 'front');
    expect(pairInfo(front)).toMatchObject({ kind: 'pair', canSplit: true });
    expect(pairInfo(tpl(ps, 'cuff')).canSplit).toBe(false);
    const { left, right } = splitPair(front, 'pat_rightfront001');
    // The left front's hem dips 60 mm at the side (an asymmetric hem).
    const path = ensurePath(left);
    const i = path.findIndex((n) => n.seg === 'hem');
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    const dip = {
      x: (a.x + b.x) / 2,
      y: Math.max(a.y, b.y) + 60,
      in: null,
      out: null,
      seg: 'hem',
      smooth: false,
    };
    const shaped = withPath(left, [...path.slice(0, i + 1), dip, ...path.slice(i + 1)]);
    const split = [...ps.filter((p) => p !== front), shaped, right];
    const flat = garmentFlats(split).front;
    const fronts = flat.shapes.filter(
      (s) => s.pieceId === shaped.pieceId || s.pieceId === right.pieceId,
    );
    expect(fronts).toHaveLength(2);
    const lowest = (id: string) =>
      Math.max(...fronts.filter((s) => s.pieceId === id).flatMap((s) => s.points.map((q) => q.y)));
    expect(lowest(shaped.pieceId)).toBeGreaterThan(lowest(right.pieceId) + 30);
    // The left front is on the drawing's right half (the wearer's left, seen from the front).
    const cx = (id: string) => {
      const pts = fronts.find((s) => s.pieceId === id)!.points;
      return pts.reduce((m, q) => m + q.x, 0) / pts.length;
    };
    expect(cx(shaped.pieceId)).toBeGreaterThan(0);
    expect(cx(right.pieceId)).toBeLessThan(0);
  });

  it('copies a mark onto the matching piece', () => {
    const ps = shirt();
    const front = tpl(ps, 'front');
    const back = tpl(ps, 'back');
    const mark = {
      id: 'mk_front0000001',
      kind: 'lines' as const,
      pieceId: front.pieceId,
      points: [
        { x: 10, y: 20 },
        { x: 50, y: 60 },
      ],
      closed: false,
      widthMm: 1.5,
      color: '#e11d48',
      fill: null,
      intent: 'change' as const,
      text: 'lower the hem here',
    };
    const copy = markAcross(front, back, mark, 'mk_back00000001');
    expect(copy).toMatchObject({
      id: 'mk_back00000001',
      pieceId: back.pieceId,
      text: 'lower the hem here',
    });
    expect(copy.points).toHaveLength(2);
  });

  it('a cuff round a V hem is shaped along it (outer and facing, no fold)', () => {
    const ps = draftToState(
      null,
      draftPattern({
        family: 'top',
        audience: 'men',
        size: 'M',
        style: {
          topType: 'shirt',
          collar: 'shirt',
          closure: 'front_buttons',
          sleeve: 'long',
          cuff: 'shirt',
        },
      } as never),
    ).patternPieces;
    const sleeve = tpl(ps, 'sleeve');
    const cuff = tpl(ps, 'cuff');
    const v = vHem(sleeve);
    const after = ps.map((p) => (p === sleeve ? v : p));
    const f = followUps(ps, after, new Set([sleeve.pieceId])).find(
      (x) => x.piece.pieceId === cuff.pieceId,
    )!;
    expect(f.shapeAlong).toBeTruthy();
    expect(f.label).toMatch(/shape it along the hem/);
    const [shaped] = applyFollowUps(after, [f]);
    expect(shaped!.foldLine).toBeNull();
    expect(shaped!.cutQuantity).toBe(cuff.cutQuantity * 2);
    expect(
      Math.abs(
        seamLength(shaped!, 'top') -
          seamLength(v, 'hem') -
          (v.edges!.find((e) => e.name === 'hem')!.intakeMm ?? 0),
      ),
    ).toBeLessThan(3);
    // The flat cuff follows the V: it reaches lower than a straight one.
    const lowCuff = (pieces: PatternPiece[]) =>
      Math.max(
        ...garmentFlats(pieces)
          .front.shapes.filter((s) => s.role === 'cuff')
          .flatMap((s) => s.points.map((q) => q.y)),
      );
    const withShaped = after.map((p) => (p.pieceId === cuff.pieceId ? shaped! : p));
    expect(lowCuff(withShaped)).toBeGreaterThan(lowCuff(ps) + 10);
  });
});
