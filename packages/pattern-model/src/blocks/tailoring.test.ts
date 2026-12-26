import type { PatternPiece, PatternSpecInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { garmentFlat } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { edgeLength } from './geom.js';
import { jacketDefaults, resolve } from './resolve.js';
import { draftToState } from './state.js';

/** G7 (ADR-104): men's tailoring — waistcoats, lapels, double-breasting, coats, trousers. */

const pieces = (spec: PatternSpecInput) => draftToState(null, draftPattern(spec)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t);
const edgeLen = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name);
  return e ? edgeLength(p.outline, e) : 0;
};
const jacket = (style: PatternSpecInput['style'], size = 'L'): PatternSpecInput => ({
  family: 'jacket',
  audience: 'men',
  size,
  style,
});
const blazer = { ...jacketDefaults('blazer'), sleeve: 'long' as const };

describe('waistcoat (G7)', () => {
  const spec = jacket({ ...jacketDefaults('waistcoat'), backBelt: true });
  const ps = pieces(spec);

  it('is sleeveless with lined armholes, a lining back and a back belt', () => {
    const draft = draftPattern(spec);
    expect(draft.rootName).toBe('Waistcoat');
    expect(tpl(ps, 'sleeve')).toBeUndefined();
    expect(tpl(ps, 'armhole_binding')).toBeUndefined();
    expect(draft.notes.join(' ')).toMatch(/armholes are finished by bagging out the lining/);
    expect(tpl(ps, 'back')!.fabricRole).toBe('lining');
    expect(tpl(ps, 'back_belt')!.cutQuantity).toBe(2);
    expect(tpl(ps, 'back')!.markings!.some((m) => m.label === 'back belt')).toBe(true);
  });

  it('drops to points at centre front and opens in a deep V', () => {
    const front = tpl(ps, 'front')!;
    const hemCf = Math.max(...front.outline.filter((q) => Math.abs(q.x) < 1).map((q) => q.y));
    const side = front.edges!.find((e) => e.name === 'side')!;
    const sideHem = front.outline[side.to]!.y;
    expect(hemCf - sideHem).toBeCloseTo(60, 0);
    const ctx = resolve(spec);
    const vDepth = Math.min(...front.outline.filter((q) => Math.abs(q.x) < 1).map((q) => q.y));
    expect(vDepth).toBeGreaterThan(ctx.m.armhole_depth + 60);
    expect(vDepth).toBeLessThan(20 + ctx.m.back_length);
    // Five buttons from the V down.
    expect(front.markings!.filter((m) => m.kind === 'button')).toHaveLength(5);
  });

  it('has hip welts placed on the front and drawn on the flat', () => {
    const front = tpl(ps, 'front')!;
    expect(front.markings!.some((m) => /hip welt pocket/.test(m.label ?? ''))).toBe(true);
    expect(tpl(ps, 'jacket_welt')!.cutQuantity).toBe(2);
    const flat = garmentFlat(ps, 'front');
    expect(flat.shapes.filter((s) => s.template === 'jacket_welt')).toHaveLength(2);
    // The back (cut in lining fabric) is still drawn from behind.
    expect(garmentFlat(ps, 'back').shapes.some((s) => s.role === 'body')).toBe(true);
  });
});

describe('lapels and fastening (G7)', () => {
  it('double-breasted: wide overlap, buttons in two columns', () => {
    const ps = pieces(jacket({ ...blazer, breasted: 'double', lapel: 'peak' }));
    const front = tpl(ps, 'front')!;
    const minX = Math.min(...front.outline.map((q) => q.x));
    expect(minX).toBeLessThan(-75);
    const buttons = front.markings!.filter((m) => m.kind === 'button');
    expect(buttons).toHaveLength(6);
    expect(buttons.filter((m) => m.points[0]!.x < 0)).toHaveLength(3);
    expect(buttons.filter((m) => m.points[0]!.x > 0)).toHaveLength(3);
    expect(buttons[0]!.label).toBe('6 buttons (double-breasted)');
    // The facing reaches past the inner buttons.
    const facing = tpl(ps, 'front_facing')!;
    expect(Math.max(...facing.outline.map((q) => q.x))).toBeGreaterThan(-75 + 50 - 1);
  });

  it('peak lapel points up past the gorge; notched sits below it', () => {
    const lapelTip = (lapel: 'peak' | 'notched') => {
      const front = tpl(pieces(jacket({ ...blazer, lapel })), 'front')!;
      const g = front.edges!.find((e) => e.name === 'gorge')!;
      return { tip: front.outline[g.from]!, gorge: front.outline[g.to]! };
    };
    const peak = lapelTip('peak');
    expect(peak.tip.y).toBeLessThan(peak.gorge.y - 10);
    const notched = lapelTip('notched');
    expect(notched.tip.y).toBeGreaterThan(notched.gorge.y);
  });

  it('shawl collar: no notch — a short hidden gorge and a collar running into the lapel', () => {
    const ps = pieces(jacket({ ...blazer, lapel: 'shawl' }));
    expect(tpl(ps, 'collar')!.name).toBe('Shawl collar');
    const front = tpl(ps, 'front')!;
    expect(edgeLen(front, 'gorge')).toBeLessThan(20);
    // The lapel is a curve, not a straight line.
    const lapel = front.edges!.find((e) => e.name === 'lapel')!;
    expect(lapel.to - lapel.from).toBeGreaterThan(5);
    const facing = tpl(ps, 'front_facing')!;
    expect(facing.edges!.find((e) => e.name === 'lapel')!.to).toBeGreaterThan(0);
  });
});

describe('two-piece sleeve and overcoat (G7)', () => {
  it('splits the sleeve into top and under sleeve with matching seams and the same cap', () => {
    const one = pieces(jacket({ ...blazer, sleeveStyle: 'fitted' }));
    const two = pieces(jacket({ ...blazer, sleeveStyle: 'two_piece' }));
    const top = tpl(two, 'sleeve')!;
    const under = tpl(two, 'under_sleeve')!;
    expect(top.name).toBe('Top sleeve');
    expect(under.name).toBe('Under sleeve');
    const cap = edgeLen(top, 'cap') + edgeLen(under, 'cap');
    expect(Math.abs(cap - edgeLen(tpl(one, 'sleeve')!, 'cap'))).toBeLessThan(40);
    expect(edgeLen(top, 'underarm_front')).toBeCloseTo(edgeLen(under, 'front_seam'), 1);
    expect(edgeLen(top, 'underarm_back')).toBeCloseTo(edgeLen(under, 'back_seam'), 1);
    const checks = seamChecks(
      two,
      draftPattern(jacket({ ...blazer, sleeveStyle: 'two_piece' })).spec,
    );
    for (const id of ['cap', 'sleeve_front_seam', 'sleeve_back_seam'])
      expect(checks.find((c) => c.id === id)?.status, id).toBe('ok');
    expect(checks.find((c) => c.id === 'underarm')).toBeUndefined();
    // Lined: both sleeve pieces get a lining.
    expect(tpl(two, 'lining_under_sleeve')).toBeDefined();
    // The flat sleeve is as wide as the whole sleeve (top + under), tapering like a fitted one.
    const straight = pieces(jacket({ ...blazer, sleeveStyle: 'straight' }));
    const w = (ps: PatternPiece[]) => {
      const s = garmentFlat(ps, 'front').shapes.find((x) => x.role === 'sleeve')!;
      const xs = s.points.map((q) => q.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(w(two)).toBeGreaterThan(w(one));
    expect(w(two)).toBeLessThan(w(straight));
  });

  it('overcoat: below the knee, two-piece sleeves, welts, lining', () => {
    const spec = jacket({ ...jacketDefaults('overcoat') }, 'M');
    const draft = draftPattern(spec);
    expect(draft.rootName).toBe('Overcoat');
    const ps = draftToState(null, draft).patternPieces;
    const ctx = resolve(spec);
    const front = tpl(ps, 'front')!;
    const hem = Math.max(...front.outline.map((q) => q.y));
    expect(hem).toBeGreaterThan(20 + ctx.m.back_length + ctx.m.waist_to_knee);
    expect(tpl(ps, 'under_sleeve')).toBeDefined();
    expect(tpl(ps, 'jacket_welt')).toBeDefined();
    expect(tpl(ps, 'lining_front')).toBeDefined();
    // An overcoat goes over a jacket.
    expect(ctx.ease.bust).toBeGreaterThan(resolve(jacket(blazer)).ease.bust + 60);
  });
});

describe('trousers (G7)', () => {
  const trousers = (style: PatternSpecInput['style']): PatternSpecInput => ({
    family: 'trousers',
    audience: 'men',
    size: 'M',
    style: { length: 'full', ...style },
  });

  it('harem: dropped crotch, full leg gathered into an ankle band', () => {
    const straight = pieces(trousers({ leg: 'straight' }));
    const harem = pieces(trousers({ leg: 'harem', waistbandType: 'elastic', closure: 'none' }));
    const rise = (ps: PatternPiece[]) => tpl(ps, 'trouser_front')!.draft!.inputs!['rise']!;
    expect(rise(harem) - rise(straight)).toBeGreaterThanOrEqual(140);
    const band = tpl(harem, 'ankle_band')!;
    const ctx = resolve(trousers({}));
    expect(band.draft!.inputs!['length']).toBe(Math.round(ctx.m.ankle + 70));
    const front = tpl(harem, 'trouser_front')!;
    const hem = front.edges!.find((e) => e.name === 'hem')!;
    expect(hem.intakeMm).toBeGreaterThan(50);
    expect(front.markings!.some((m) => m.kind === 'gather')).toBe(true);
  });

  it('extra wide is wider at the hem than wide', () => {
    const hemW = (leg: 'wide' | 'extra_wide') =>
      edgeLen(tpl(pieces(trousers({ leg })), 'trouser_front')!, 'hem');
    expect(hemW('extra_wide') - hemW('wide')).toBeGreaterThan(50);
  });

  it('side adjusters replace the belt loops', () => {
    const d = draftPattern(trousers({ sideAdjusters: true, beltLoops: 5 }));
    const ps = draftToState(null, d).patternPieces;
    expect(tpl(ps, 'side_adjuster')!.cutQuantity).toBe(2);
    expect(tpl(ps, 'belt_loops')).toBeUndefined();
    expect(d.notes.join(' ')).toMatch(/belt loops left off/);
  });
});
