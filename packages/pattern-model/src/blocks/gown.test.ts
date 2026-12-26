import type { PatternPiece, PatternSpecInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { garmentFlat } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { edgeLength } from './geom.js';
import { resolve } from './resolve.js';
import { draftToState } from './state.js';

/** G3 (ADR-105): Western dresses and gowns. */

const dress = (style: PatternSpecInput['style']): PatternSpecInput => ({
  family: 'dress',
  audience: 'women',
  size: 'M',
  style: { closure: 'back_zip', fit: 'fitted', sleeve: 'none', ...style },
});
const pieces = (spec: PatternSpecInput) => draftToState(null, draftPattern(spec)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t);
const edgeLen = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name);
  return e ? edgeLength(p.outline, e) : 0;
};
const has = (p: PatternPiece, name: string) => p.edges!.some((e) => e.name === name);
const bad = (spec: PatternSpecInput) => {
  const d = draftPattern(spec);
  return seamChecks(draftToState(null, d).patternPieces, d.spec).filter((c) => c.status !== 'ok');
};
const maxY = (p: PatternPiece) => Math.max(...p.outline.map((q) => q.y));
const cfY = (p: PatternPiece, pick: 'min' | 'max') => {
  const ys = p.outline.filter((q) => Math.abs(q.x) < 1).map((q) => q.y);
  return pick === 'min' ? Math.min(...ys) : Math.max(...ys);
};

describe('top lines (G3)', () => {
  it('strapless: cut below the arms, faced, boned, no sleeves', () => {
    const d = draftPattern(dress({ neckline: 'strapless', sleeve: 'short' }));
    const ps = draftToState(null, d).patternPieces;
    const front = tpl(ps, 'bodice_front')!;
    expect(has(front, 'top')).toBe(true);
    expect(has(front, 'shoulder') || has(front, 'neck') || has(front, 'armhole')).toBe(false);
    expect(tpl(ps, 'sleeve')).toBeUndefined();
    expect(d.notes.join(' ')).toMatch(/strapless top: sleeves left off/);
    expect(tpl(ps, 'facing_front')!.name).toBe('Front top facing');
    expect(front.markings!.some((m) => /^boning/.test(m.label ?? ''))).toBe(true);
    expect(bad(dress({ neckline: 'strapless' }))).toEqual([]);
  });

  it('sweetheart dips at centre front between two curves over the bust; straps fit', () => {
    const spec = dress({ neckline: 'sweetheart', straps: 'wide' });
    const ps = pieces(spec);
    const front = tpl(ps, 'bodice_front')!;
    expect(front.edges!.filter((e) => e.name === 'top')).toHaveLength(1);
    expect(has(front, 'armhole')).toBe(false);
    const top = front.edges!.find((e) => e.name === 'top')!;
    const pts: { x: number; y: number }[] = [];
    for (let i = top.from; ; i = (i + 1) % front.outline.length) {
      pts.push(front.outline[i]!);
      if (i === top.to) break;
    }
    const atCf = pts.reduce((m, q) => (Math.abs(q.x) < Math.abs(m.x) ? q : m));
    const highest = Math.min(...pts.map((q) => q.y));
    expect(atCf.y - highest).toBeGreaterThan(40);
    const strap = tpl(ps, 'dress_strap')!;
    const L = strap.draft!.inputs!['length']!;
    expect(L).toBeGreaterThan(250);
    expect(L).toBeLessThan(550);
    expect(garmentFlat(ps, 'front').shapes.some((s) => s.template === 'dress_strap')).toBe(true);
  });

  it('off-shoulder: sleeves cut along the top line, fitting what is left of the armhole', () => {
    const spec = dress({ neckline: 'off_shoulder', sleeve: 'short' });
    const ps = pieces(spec);
    const sleeve = tpl(ps, 'sleeve')!;
    expect(has(sleeve, 'top')).toBe(true);
    expect(sleeve.markings!.some((m) => /^elastic/.test(m.label ?? ''))).toBe(true);
    expect(tpl(ps, 'bodice_front')!.markings!.some((m) => /^elastic/.test(m.label ?? ''))).toBe(
      true,
    );
    expect(bad(spec)).toEqual([]);
  });

  it('halter: ties at the neck, low back', () => {
    const ps = pieces(dress({ neckline: 'halter' }));
    expect(tpl(ps, 'halter_tie')!.cutQuantity).toBe(2);
    const front = tpl(ps, 'bodice_front')!;
    const back = tpl(ps, 'bodice_back')!;
    // The neck stays (the ties are sewn at its top corners); no armhole is left.
    expect(has(front, 'neck')).toBe(true);
    expect(has(front, 'armhole')).toBe(false);
    expect(cfY(back, 'min')).toBeGreaterThan(resolve(dress({})).m.armhole_depth);
  });

  it('high neck: a 50 mm band, split at the back zip; plunge to near the waist; keyhole slit', () => {
    const ps = pieces(dress({ neckline: 'high_neck' }));
    const band = tpl(ps, 'collar_band')!;
    expect(band.name).toBe('High neck band');
    expect(band.cutQuantity).toBe(4);
    expect(band.draft!.inputs!['height']).toBe(50);
    const ctx = resolve(dress({}));
    const plunge = tpl(pieces(dress({ neckline: 'plunge' })), 'bodice_front')!;
    expect(cfY(plunge, 'min')).toBeGreaterThan(ctx.m.back_length - 120);
    const key = tpl(pieces(dress({ neckline: 'keyhole' })), 'bodice_front')!;
    expect(key.markings!.some((m) => /keyhole slit/.test(m.label ?? ''))).toBe(true);
  });
});

describe('waist positions (G3)', () => {
  // Total length at centre back = bodice + skirt: the hem must not move.
  const total = (spec: PatternSpecInput) => {
    const ps = pieces(spec);
    return maxY(tpl(ps, 'bodice_back')!) + cfY(tpl(ps, 'skirt_back')!, 'max');
  };
  const base = { skirt: 'a_line' as const, length: 'midi' as const };

  it('empire: the bodice ends under the bust, the skirt is longer, the hem stays', () => {
    const spec = dress({ ...base, waistPosition: 'empire' });
    const ps = pieces(spec);
    const ctx = resolve(spec);
    expect(maxY(tpl(ps, 'bodice_front')!)).toBeCloseTo(ctx.m.bust_depth + 65, 0);
    expect(Math.abs(total(spec) - total(dress(base)))).toBeLessThan(3);
    expect(bad(spec)).toEqual([]);
    // The side bust dart stays as drafted; every marking stays inside the bodice.
    const front = tpl(ps, 'bodice_front')!;
    const xs = front.outline.map((q) => q.x);
    for (const m of front.markings!)
      for (const q of m.points) expect(q.x).toBeLessThanOrEqual(Math.max(...xs) + 1);
  });

  it('dropped: the bodice runs to the low hip, the hem stays', () => {
    const spec = dress({ ...base, waistPosition: 'dropped' });
    const ctx = resolve(spec);
    expect(maxY(tpl(pieces(spec), 'bodice_back')!)).toBeCloseTo(
      20 + ctx.m.back_length + Math.round(ctx.m.waist_to_hip * 0.7),
      0,
    );
    expect(Math.abs(total(spec) - total(dress(base)))).toBeLessThan(3);
    expect(bad(spec)).toEqual([]);
  });

  it('basque: the waist dips 60 mm at centre front on bodice and skirt', () => {
    const nat = pieces(dress(base));
    const spec = dress({ ...base, waistPosition: 'basque' });
    const bq = pieces(spec);
    expect(
      cfY(tpl(bq, 'bodice_front')!, 'max') - cfY(tpl(nat, 'bodice_front')!, 'max'),
    ).toBeCloseTo(60, 0);
    expect(cfY(tpl(bq, 'skirt_front')!, 'min')).toBeCloseTo(60, 0);
    expect(bad(spec)).toEqual([]);
  });
});

describe('gown skirts (G3)', () => {
  it('six gores whose waists add up; seams match', () => {
    for (const skirt of ['gored', 'trumpet', 'mermaid', 'ball_gown'] as const) {
      const spec = dress({ skirt, length: 'floor' });
      const ps = pieces(spec);
      expect(tpl(ps, 'skirt_side_front')!.cutQuantity).toBe(2);
      expect(bad(spec), skirt).toEqual([]);
    }
  });

  it('mermaid is fitted to the knee and flares wider than a trumpet', () => {
    const at = (skirt: 'mermaid' | 'trumpet', y: number) => {
      const p = tpl(pieces(dress({ skirt, length: 'floor' })), 'skirt_side_front')!;
      const near = p.outline.filter((q) => Math.abs(q.y - y) < 40);
      return Math.max(...near.map((q) => q.x)) - Math.min(...near.map((q) => q.x));
    };
    const ctx = resolve(dress({}));
    const hip = ctx.m.waist_to_hip;
    expect(at('mermaid', ctx.m.waist_to_knee + 40)).toBeLessThan(at('mermaid', hip));
    const hemW = (skirt: 'mermaid' | 'trumpet') =>
      edgeLen(tpl(pieces(dress({ skirt, length: 'floor' })), 'skirt_side_front')!, 'hem');
    expect(hemW('mermaid')).toBeGreaterThan(hemW('trumpet'));
  });

  it('ball gown: tulle petticoat and horsehair braid at the hem', () => {
    const ps = pieces(dress({ skirt: 'ball_gown', length: 'floor' }));
    expect(tpl(ps, 'petticoat_tier_1')!.fabricRole).toBe('tulle');
    expect(tpl(ps, 'petticoat_tier_2')!.fabricRole).toBe('tulle');
    expect(
      tpl(ps, 'skirt_side_front')!.markings!.some((m) => /^horsehair braid/.test(m.label ?? '')),
    ).toBe(true);
  });
});

describe('hems and slits (G3)', () => {
  it('high-low: shorter at centre front, back unchanged at centre back', () => {
    const level = pieces(dress({ skirt: 'a_line', length: 'ankle' }));
    const hl = pieces(dress({ skirt: 'a_line', length: 'ankle', hemLine: 'high_low' }));
    const drop = cfY(tpl(level, 'skirt_front')!, 'max') - cfY(tpl(hl, 'skirt_front')!, 'max');
    expect(drop).toBeGreaterThan(200);
    expect(cfY(tpl(hl, 'skirt_back')!, 'max')).toBeCloseTo(
      cfY(tpl(level, 'skirt_back')!, 'max'),
      0,
    );
    expect(bad(dress({ skirt: 'a_line', length: 'ankle', hemLine: 'high_low' }))).toEqual([]);
  });

  it('train: the back is longer at centre back by the train', () => {
    const level = pieces(dress({ skirt: 'gored', length: 'floor' }));
    const court = pieces(dress({ skirt: 'gored', length: 'floor', train: 'court' }));
    expect(
      cfY(tpl(court, 'skirt_back')!, 'max') - cfY(tpl(level, 'skirt_back')!, 'max'),
    ).toBeCloseTo(600, 0);
    expect(bad(dress({ skirt: 'gored', length: 'floor', train: 'court' }))).toEqual([]);
  });

  it('slits are marked where they open', () => {
    const side = pieces(dress({ skirt: 'trumpet', length: 'floor', slit: 'side' }));
    expect(
      tpl(side, 'skirt_side_front')!.markings!.some((m) => /^side slit/.test(m.label ?? '')),
    ).toBe(true);
    const front = pieces(
      dress({ skirt: 'a_line', length: 'floor', slit: 'front', slitHeightMm: 500 }),
    );
    const m = tpl(front, 'skirt_front')!.markings!.find((x) => /^front slit/.test(x.label ?? ''))!;
    expect(Math.abs(m.points[1]!.y - m.points[0]!.y)).toBeCloseTo(500, 0);
  });
});

describe('sleeves (G3)', () => {
  const sleeve = (sleeveStyle: 'bell' | 'cape' | 'flutter', len: 'long' | 'elbow' | 'short') =>
    tpl(pieces(dress({ sleeve: len, sleeveStyle })), 'sleeve')!;

  it('bell narrows to the elbow, then widens', () => {
    const s = sleeve('bell', 'long');
    const e = s.edges!.find((x) => x.name === 'underarm_front')!;
    expect(e.to - e.from).toBe(2);
    expect(edgeLen(s, 'hem')).toBeGreaterThan(edgeLen(sleeve('bell', 'long'), 'cap') * 0.6);
  });

  it('cape sleeves stay open under the arm; flutter sleeves are cut on the bias', () => {
    const c = sleeve('cape', 'elbow');
    expect(has(c, 'open_front') && has(c, 'open_back')).toBe(true);
    expect(has(c, 'underarm_front')).toBe(false);
    expect(sleeve('flutter', 'short').notes!.join(' ')).toMatch(/bias/);
  });
});

describe('G3 part 2 (ADR-106)', () => {
  it('princess seams replace the darts; the panels sew together; the waist still fits', () => {
    for (const bodiceSeams of ['princess_shoulder', 'princess_armhole', 'corset'] as const) {
      const spec = dress({ sleeve: bodiceSeams === 'corset' ? 'none' : 'short', bodiceSeams });
      const ps = pieces(spec);
      const centre = tpl(ps, 'bodice_front')!;
      const side = tpl(ps, 'bodice_side_front')!;
      expect(centre.name).toBe('Centre front');
      expect(side.cutQuantity).toBe(2);
      expect(centre.markings!.some((m) => m.kind === 'dart')).toBe(false);
      expect(edgeLen(centre, 'princess')).toBeCloseTo(edgeLen(side, 'princess'), -1);
      expect(bad(spec), bodiceSeams).toEqual([]);
    }
  });

  it('from the shoulder the seam starts on the shoulder; from the armhole the shoulder stays whole', () => {
    const sh = pieces(dress({ bodiceSeams: 'princess_shoulder' }));
    expect(has(tpl(sh, 'bodice_side_front')!, 'shoulder')).toBe(true);
    const ah = pieces(dress({ bodiceSeams: 'princess_armhole' }));
    expect(has(tpl(ah, 'bodice_side_front')!, 'shoulder')).toBe(false);
    expect(has(tpl(ah, 'bodice_side_front')!, 'armhole')).toBe(true);
  });

  it('corset: close fit, boning in every seam, lining, lacing with a modesty panel', () => {
    const spec = dress({ neckline: 'strapless', bodiceSeams: 'corset', closure: 'lacing' });
    const ps = pieces(spec);
    expect(resolve(spec).ease.waist).toBe(0);
    const boned = ps.filter((p) =>
      (p.markings ?? []).some((m) => /^boning channel/.test(m.label ?? '')),
    );
    expect(boned.length).toBeGreaterThanOrEqual(4);
    expect(ps.filter((p) => p.fabricRole === 'lining').length).toBeGreaterThanOrEqual(4);
    expect(tpl(ps, 'modesty_panel')).toBeDefined();
    const back = tpl(ps, 'bodice_back')!;
    expect(back.cutQuantity).toBe(2);
    expect(back.markings!.filter((m) => m.kind === 'drill').length).toBeGreaterThanOrEqual(4);
  });

  it('one-shoulder: whole front and back, the covered shoulder on the chosen side, side zip', () => {
    const d = draftPattern(dress({ neckline: 'one_shoulder' }));
    const ps = draftToState(null, d).patternPieces;
    const front = tpl(ps, 'bodice_front')!;
    const back = tpl(ps, 'bodice_back')!;
    expect(front.cutQuantity).toBe(1);
    expect(front.foldLine).toBeNull();
    // Left shoulder: on the front at x > 0, on the back at x < 0.
    const top = (p: PatternPiece) => p.outline.reduce((m, q) => (q.y < m.y ? q : m));
    expect(top(front).x).toBeGreaterThan(0);
    expect(top(back).x).toBeLessThan(0);
    expect(d.notes.join(' ')).toMatch(/zip goes in the left side seam/);
    expect(bad(dress({ neckline: 'one_shoulder', shoulderSide: 'right' }))).toEqual([]);
    const right = pieces(dress({ neckline: 'one_shoulder', shoulderSide: 'right' }));
    expect(top(tpl(right, 'bodice_front')!).x).toBeLessThan(0);
  });

  it('cowl: a bias drape, wider at its fold than at the neckline', () => {
    const ps = pieces(dress({ neckline: 'cowl' }));
    const cowl = tpl(ps, 'cowl')!;
    expect(edgeLen(cowl, 'neck')).toBeGreaterThan(0);
    expect(cowl.draft!.inputs!['drape']).toBe(110);
    const g = cowl.grainline!;
    expect(Math.abs(g.to.x - g.from.x)).toBeGreaterThan(30);
    expect(tpl(ps, 'bodice_front')!.markings!.filter((m) => m.label === 'cowl drape')).toHaveLength(
      3,
    );
  });

  it('kimono: no sleeve piece, matching overarm and underarm seams', () => {
    const spec = dress({ neckline: 'boat', sleeve: 'elbow', sleeveCut: 'kimono' });
    const ps = pieces(spec);
    expect(tpl(ps, 'sleeve')).toBeUndefined();
    const f = tpl(ps, 'bodice_front')!;
    expect(has(f, 'overarm') && has(f, 'underarm') && has(f, 'sleeve_hem')).toBe(true);
    expect(bad(spec)).toEqual([]);
  });

  it('raglan: the shoulder wedge moves to the sleeve; seams and neckline still add up', () => {
    const spec = dress({ sleeve: 'long', sleeveCut: 'raglan' });
    const ps = pieces(spec);
    const s = tpl(ps, 'sleeve')!;
    expect(s.name).toBe('Raglan sleeve');
    expect(has(s, 'neck_front') && has(s, 'shoulder_front')).toBe(true);
    expect(has(tpl(ps, 'bodice_front')!, 'shoulder')).toBe(false);
    expect(bad(spec)).toEqual([]);
    expect(garmentFlat(ps, 'front').shapes.some((x) => x.role === 'sleeve')).toBe(true);
  });
});
