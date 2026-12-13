import type { PatternPiece, PatternSpecInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { garmentFlat } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { edgeLength } from './geom.js';
import { garmentName, indianDefaults, resolve } from './resolve.js';
import { convertSize, measurementsFor, PROVISIONAL_SYSTEMS, sizesFor } from './sizes.js';
import { draftToState } from './state.js';

/** G4 part 1 (ADR-107): kurtas, anarkalis, cholis, lehengas, Indian sizes. */

const top = (style: PatternSpecInput['style'], audience: 'women' | 'men' = 'women') =>
  ({ family: 'top', audience, size: audience === 'men' ? 'L' : 'M', style }) as PatternSpecInput;
const lehenga = (style: PatternSpecInput['style'] = {}): PatternSpecInput => ({
  family: 'skirt',
  audience: 'women',
  size: 'M',
  style: { ...indianDefaults('lehenga'), ...style },
});
const pieces = (spec: PatternSpecInput) => draftToState(null, draftPattern(spec)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t);
const edgeLen = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name);
  return e ? edgeLength(p.outline, e) : 0;
};
const bad = (spec: PatternSpecInput) => {
  const d = draftPattern(spec);
  return seamChecks(draftToState(null, d).patternPieces, d.spec).filter((c) => c.status !== 'ok');
};
const labels = (p: PatternPiece | undefined) => (p?.markings ?? []).map((m) => m.label ?? '');

describe('G4 part 1 (ADR-107)', () => {
  it('drafts a kali skirt: equal seams, the whole waist, the asked ghera', () => {
    const spec = lehenga({ kalis: 16, hemWidthMm: 5000 });
    const ps = pieces(spec);
    const kali = tpl(ps, 'kali')!;
    const cf = tpl(ps, 'skirt_front')!;
    expect(kali.cutQuantity).toBe(14);
    // Every seam is as long as the centre line (a cone slice), so the hem hangs level.
    expect(edgeLen(kali, 'side')).toBeCloseTo(edgeLen(kali, 'side_b'), 0);
    expect(edgeLen(kali, 'side')).toBeCloseTo(edgeLen(cf, 'side'), 0);
    // 14 kalis + the centre front and back kalis (both on the fold) = the ghera.
    const cb = tpl(ps, 'skirt_back')!;
    const hem = 14 * edgeLen(kali, 'hem') + 2 * edgeLen(cf, 'hem') + 2 * edgeLen(cb, 'hem');
    expect(Math.abs(hem - 5000)).toBeLessThan(15);
    expect(bad(spec)).toEqual([]);
    expect(garmentName(resolve(spec).spec)).toBe('Lehenga');
  });

  it('raises a ghera that would not clear the hip, and adds the can-can and side opening', () => {
    const d = draftPattern(lehenga({ hemWidthMm: 900 }));
    expect(d.notes.some((n) => /ghera was raised/.test(n))).toBe(true);
    const ps = draftToState(null, d).patternPieces;
    const net = ps.filter((p) => /^Can-can/.test(p.name));
    expect(net).toHaveLength(2);
    expect(net.every((p) => p.fabricRole === 'tulle')).toBe(true);
    expect(tpl(ps, 'kali')!.markings!.some((m) => m.kind === 'zip')).toBe(true);
    expect(ps.some((p) => p.name === 'Drawstring')).toBe(true);
  });

  it('drafts an anarkali kurta: fitted bodice on kalis, waists matching', () => {
    const spec = top({ ...indianDefaults('anarkali'), kalis: 12 });
    const ps = pieces(spec);
    expect(tpl(ps, 'bodice_front')).toBeDefined();
    expect(tpl(ps, 'kali')!.cutQuantity).toBe(10);
    expect(bad(spec)).toEqual([]);
    expect(garmentName(resolve(spec).spec)).toBe('Anarkali kurta');
  });

  it('drafts a straight kurta with slits in both side seams up to the hip', () => {
    const spec = top(indianDefaults('kurta'));
    const ps = pieces(spec);
    const front = tpl(ps, 'front')!;
    const back = tpl(ps, 'back')!;
    expect(labels(front).some((l) => /^side slits, both sides/.test(l))).toBe(true);
    expect(labels(back).some((l) => /^side slits, both sides/.test(l))).toBe(true);
    // Round neck with a faced slit at centre front.
    expect(labels(front)).toContain('neck slit (faced; hook or tie at the neck)');
    // Knee length: far below the hip.
    const ctx = resolve(spec);
    const hemY = Math.max(...front.outline.map((q) => q.y));
    expect(hemY).toBeGreaterThan(20 + ctx.m.back_length + ctx.m.waist_to_knee - 10);
    expect(bad(spec)).toEqual([]);
  });

  it('gives a V-placket kurta and a pull-on mandarin kurta a buttoned half placket', () => {
    for (const spec of [
      top({ ...indianDefaults('kurta'), neckline: 'v_placket' }),
      top({ ...indianDefaults('kurta'), collar: 'mandarin', darts: false }, 'men'),
    ]) {
      const ps = pieces(spec);
      expect(ps.some((p) => p.name === 'Neck placket')).toBe(true);
      expect(tpl(ps, 'front')!.markings!.filter((m) => m.kind === 'button')).toHaveLength(3);
      expect(bad(spec)).toEqual([]);
    }
  });

  it('drafts a choli: ends under the bust, darts from the hem, hooks at the front, cups', () => {
    const spec = top({ ...indianDefaults('choli'), cups: true });
    const ps = pieces(spec);
    const front = tpl(ps, 'front')!;
    const back = tpl(ps, 'back')!;
    const ctx = resolve(spec);
    expect(Math.max(...front.outline.map((q) => q.y))).toBeLessThan(20 + ctx.m.back_length);
    expect(labels(front)).toContain('under-bust dart');
    expect(labels(back)).toContain('back dart');
    expect(front.edges!.find((e) => e.name === 'hem')!.intakeMm).toBeGreaterThan(5);
    expect(front.cutQuantity).toBe(2);
    expect(labels(front).some((l) => /^\d+ hooks and eyes/.test(l))).toBe(true);
    expect(labels(front).some((l) => l.startsWith('bust cups'))).toBe(true);
    expect(bad(spec)).toEqual([]);
  });

  it('cuts a tie back in two with dori, and drops a deep U back', () => {
    const tie = pieces(
      top({ ...indianDefaults('choli'), closure: 'front_hooks', backStyle: 'tie_back' }),
    );
    expect(tpl(tie, 'back')!.cutQuantity).toBe(2);
    expect(tpl(tie, 'dori')!.cutQuantity).toBe(4);
    expect(labels(tpl(tie, 'back'))).toEqual(
      expect.arrayContaining(['dori tie (top)', 'dori tie (hem)']),
    );
    // A tie back also goes with a sweetheart top line.
    const sweet = pieces(
      top({
        ...indianDefaults('choli'),
        neckline: 'sweetheart',
        straps: 'wide',
        sleeve: 'none',
        closure: 'none',
        backStyle: 'tie_back',
      }),
    );
    expect(tpl(sweet, 'dori')).toBeDefined();
    const deep = pieces(top({ ...indianDefaults('choli'), backStyle: 'deep' }));
    const plain = pieces(top(indianDefaults('choli')));
    const cbTop = (ps: PatternPiece[]) =>
      Math.min(
        ...tpl(ps, 'back')!
          .outline.filter((q) => Math.abs(q.x) < 0.5)
          .map((q) => q.y),
      );
    expect(cbTop(deep) - cbTop(plain)).toBeGreaterThan(150);
  });

  it('draws the kalis on the flats as wide as the skirt waist (half a kali at the side)', () => {
    for (const kalis of [10, 12]) {
      const ps = pieces(lehenga({ kalis }));
      const d = garmentFlat(ps, 'front');
      const xs = d.shapes.filter((s) => s.role === 'body').flatMap((s) => s.points);
      const top = Math.min(...xs.map((q) => q.y));
      const atWaist = xs.filter((q) => q.y < top + 25);
      const width = Math.max(...atWaist.map((q) => q.x)) - Math.min(...atWaist.map((q) => q.x));
      const W = resolve(lehenga({ kalis })).m.waist;
      // The front half of the waist (the skirt waist is W plus a little ease).
      expect(width).toBeGreaterThan(W / 2 - 10);
      expect(width).toBeLessThan(W / 2 + 60);
    }
  });

  it('has Indian sizes: bust in inches for women, chest for men, provisional', () => {
    expect(sizesFor('women', 'in')).toEqual(['28', '30', '32', '34', '36', '38', '40', '42', '44']);
    expect(sizesFor('men', 'in')[0]).toBe('36');
    expect(measurementsFor('women', '36', 'in').bust).toBe(914);
    expect(convertSize('women', { system: 'intl', size: 'M' }, { system: 'in' })).toBe('36');
    expect(PROVISIONAL_SYSTEMS).toContain('in');
  });
});
