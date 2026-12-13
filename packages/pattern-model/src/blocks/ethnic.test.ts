import type { PatternPiece, PatternSpecInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { garmentFlat } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { textileSize } from './ethnic.js';
import { edgeLength } from './geom.js';
import { garmentName, type IndianKind, indianDefaults, resolve } from './resolve.js';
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

const bottoms = (kind: IndianKind, audience: 'women' | 'men' = 'women'): PatternSpecInput => ({
  family: 'trousers',
  audience,
  size: audience === 'men' ? 'L' : 'M',
  style: indianDefaults(kind),
});
const jacket = (kind: IndianKind): PatternSpecInput => ({
  family: 'jacket',
  audience: 'men',
  size: 'L',
  style: indianDefaults(kind),
});
const hemW = (ps: PatternPiece[]) =>
  edgeLen(tpl(ps, 'trouser_front')!, 'hem') + edgeLen(tpl(ps, 'trouser_back')!, 'hem');

describe('G4 part 2 (ADR-108)', () => {
  it('drafts a churidar: on the bias, longer than the leg, narrow at the ankle, hooked opening', () => {
    const spec = bottoms('churidar');
    const ps = pieces(spec);
    const front = tpl(ps, 'trouser_front')!;
    const ctx = resolve(spec);
    const len = Math.max(...front.outline.map((q) => q.y));
    expect(len).toBeGreaterThan(ctx.m.waist_to_floor + 150);
    expect(hemW(ps)).toBeLessThan(ctx.m.ankle + 80);
    const g = front.grainline!;
    expect(Math.abs(g.to.x - g.from.x)).toBeGreaterThan(100); // 45°
    expect(labels(front).some((l) => /^6 hooks and eyes/.test(l))).toBe(true);
    expect(bad(spec)).toEqual([]);
    expect(garmentName(ctx.spec)).toBe('Churidar');
  });

  it('gathers a salwar into a wide ankle band and keeps its inseams matched', () => {
    const spec = bottoms('salwar');
    const ps = pieces(spec);
    const band = tpl(ps, 'ankle_band')!;
    const harem = pieces({
      ...bottoms('salwar'),
      style: { ...bottoms('salwar').style, leg: 'harem' },
    });
    expect(band.draft!.inputs!['length']!).toBeGreaterThan(
      tpl(harem, 'ankle_band')!.draft!.inputs!['length']! + 50,
    );
    expect(bad(spec)).toEqual([]);
    expect(bad(bottoms('dhoti', 'men'))).toEqual([]);
  });

  it('flares a sharara from the knee and joins a gathered flare to a gharara', () => {
    const sharara = pieces(bottoms('sharara'));
    const straight = pieces({
      ...bottoms('sharara'),
      style: { ...bottoms('sharara').style, leg: 'straight' },
    });
    expect(hemW(sharara)).toBeGreaterThan(hemW(straight) + 800);
    const spec = bottoms('gharara');
    const ps = pieces(spec);
    const flare = tpl(ps, 'leg_flare')!;
    expect(flare.cutQuantity).toBe(4);
    // Two halves a leg, 2.5 × the knee.
    const w = flare.draft!.inputs!['width']!;
    expect(Math.abs(2 * w - 2.5 * hemW(ps))).toBeLessThan(5);
    expect(labels(tpl(ps, 'trouser_front'))).toContain('knee joint (gota band)');
    expect(bad(spec)).toEqual([]);
  });

  it('pleats a dhoti front', () => {
    const ps = pieces(bottoms('dhoti', 'men'));
    const front = tpl(ps, 'trouser_front')!;
    expect(front.markings!.filter((m) => m.kind === 'pleat')).toHaveLength(3);
    expect(labels(front)).toContain('3 pleats (draped front)');
  });

  it('drafts a sherwani below the knee with side slits, a bandhgala and a nehru jacket', () => {
    const spec = jacket('sherwani');
    const ps = pieces(spec);
    const ctx = resolve(spec);
    const front = tpl(ps, 'front')!;
    expect(Math.max(...front.outline.map((q) => q.y))).toBeGreaterThan(
      20 + ctx.m.back_length + ctx.m.waist_to_knee,
    );
    expect(labels(front).some((l) => /^side slits, both sides/.test(l))).toBe(true);
    expect(labels(tpl(ps, 'back')).some((l) => /^side slits, both sides/.test(l))).toBe(true);
    expect(ps.some((p) => p.name === 'Mandarin collar')).toBe(true);
    expect(bad(spec)).toEqual([]);
    expect(garmentName(resolve(jacket('bandhgala')).spec)).toBe('Bandhgala');
    const nehru = pieces(jacket('nehru'));
    expect(nehru.some((p) => p.draft?.template === 'sleeve')).toBe(false);
    expect(bad(jacket('nehru'))).toEqual([]);
  });

  it('reads a kurta length from the neck point, like every top', () => {
    const spec = top({ ...indianDefaults('kurta'), lengthMm: 1000 });
    const front = tpl(pieces(spec), 'front')!;
    expect(Math.abs(Math.max(...front.outline.map((q) => q.y)) - 1000)).toBeLessThan(40);
  });

  it('gives dupattas and sarees their usual size unless set', () => {
    expect(textileSize({ kind: 'dupatta', lengthMm: null, widthMm: null }, 'women')).toEqual({
      lengthMm: 2250,
      widthMm: 1000,
    });
    expect(textileSize({ kind: 'saree', lengthMm: 6300, widthMm: null }, 'women').lengthMm).toBe(
      6300,
    );
  });
});
