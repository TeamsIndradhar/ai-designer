import type { LayerInput, PatternPiece, PatternSpecInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { garmentFlats } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { edgeLength } from './geom.js';
import { draftToState } from './state.js';

/** G6 part 1 (ADR-112): underskirts, overskirts and capes. */

const dress = (layers: LayerInput[], style: PatternSpecInput['style'] = {}): PatternSpecInput => ({
  family: 'dress',
  audience: 'women',
  size: 'M',
  style: { closure: 'back_zip', sleeve: 'none', skirt: 'a_line', length: 'midi', layers, ...style },
});
const pieces = (spec: PatternSpecInput) => draftToState(null, draftPattern(spec)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t);
const edgeLen = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name);
  return e ? edgeLength(p.outline, e) : 0;
};
/** The skirt's finished waist (front + back halves on the fold). */
const skirtWaist = (ps: PatternPiece[]) =>
  ['skirt_front', 'skirt_back'].reduce((t, k) => {
    const p = tpl(ps, k)!;
    const e = p.edges!.find((x) => x.name === 'waist')!;
    return t + (edgeLength(p.outline, e) - e.intakeMm) * (p.foldLine ? 2 : p.cutQuantity);
  }, 0);

describe('layers (ADR-112)', () => {
  it('gathers an underskirt and an overskirt into the skirt waist, in their own fabrics', () => {
    const spec = dress([
      { id: 'u', kind: 'underskirt', tiers: 2 },
      { id: 'o', kind: 'overskirt', shape: 'gathered', gather: 2 },
    ]);
    const ps = pieces(spec);
    const W = skirtWaist(ps);
    const t1 = tpl(ps, 'underskirt_tier_1')!;
    expect(t1.fabricRole).toBe('tulle');
    expect(Math.abs(edgeLen(t1, 'top') * 2 - W * 2.5)).toBeLessThan(3);
    expect(tpl(ps, 'underskirt_tier_2')).toBeDefined();
    const over = tpl(ps, 'overskirt_front')!;
    expect(over.fabricRole).toBe('sheer');
    const e = over.edges!.find((x) => x.name === 'waist')!;
    // Gathered to a quarter of the waist (cut on the fold: half the front).
    expect(Math.abs(edgeLength(over.outline, e) - e.intakeMm - W / 4)).toBeLessThan(2);
    expect(seamChecks(ps, draftPattern(spec).spec).filter((c) => c.status === 'error')).toEqual([]);
  });

  it('cuts a circle overskirt whose waist is the skirt waist, open at the front as a pair', () => {
    const ps = pieces(dress([{ id: 'o', kind: 'overskirt', shape: 'circle', open: 'front' }]));
    const W = skirtWaist(ps);
    const front = tpl(ps, 'overskirt_front')!;
    const back = tpl(ps, 'overskirt_back')!;
    expect(front.cutQuantity).toBe(2);
    expect(front.edges!.some((e) => e.name === 'front_edge')).toBe(true);
    expect(Math.abs(2 * edgeLen(front, 'waist') + 2 * edgeLen(back, 'waist') - W)).toBeLessThan(3);
  });

  it('cuts a cape whose neck is the neckline, as long as asked', () => {
    const spec = dress([{ id: 'c', kind: 'cape', length: 'waist', fullness: 'half_circle' }]);
    const ps = pieces(spec);
    const cape = tpl(ps, 'cape')!;
    const neck =
      2 * edgeLen(tpl(ps, 'bodice_front')!, 'neck') + 2 * edgeLen(tpl(ps, 'bodice_back')!, 'neck');
    expect(Math.abs(2 * edgeLen(cape, 'neck') - neck)).toBeLessThan(3);
    expect(cape.foldLine).not.toBeNull();
    expect(edgeLen(cape, 'front_edge')).toBeGreaterThan(350);
  });

  it('says so when a layer has nothing to hang from', () => {
    const d = draftPattern({
      family: 'top',
      audience: 'women',
      size: 'M',
      style: { topType: 'blouse', layers: [{ id: 'o', kind: 'overskirt' }] },
    });
    expect(d.notes).toContain('Overskirt: the garment has no skirt to attach it to');
    const strapless = draftPattern(dress([{ id: 'c', kind: 'cape' }], { neckline: 'strapless' }));
    expect(strapless.notes.some((n) => n.startsWith('Cape: the garment has no neckline'))).toBe(
      true,
    );
  });

  it('draws the overskirt over the skirt and the cape over the shoulders', () => {
    const ps = pieces(
      dress([
        { id: 'o', kind: 'overskirt', shape: 'half_circle', open: 'front' },
        { id: 'c', kind: 'cape', length: 'hip' },
      ]),
    );
    const flats = garmentFlats(ps);
    expect(flats.notDrawn).toEqual([]);
    const order = flats.front.shapes.map((s) => s.template);
    // Overlays come after the shell they cover.
    expect(order.lastIndexOf('overskirt_front')).toBeGreaterThan(order.lastIndexOf('skirt_front'));
    expect(order.lastIndexOf('cape')).toBe(order.length - 1);
  });
});

describe('ruching and sculptural trims (ADR-113)', () => {
  const ruched = dress([{ id: 'd', kind: 'drape', piece: 'bodice_front', gather: 2 }], {
    neckline: 'sweetheart',
    ornaments: [
      { id: 'b1', kind: 'bow', piece: 'bodice_front', at: { landmark: 'cf_waist' }, sizeMm: 140 },
    ],
  });

  it('cuts a drape gathered into the side seams over the base, to be checked on a toile', () => {
    const ps = pieces(ruched);
    const base = tpl(ps, 'bodice_front')!;
    const drape = tpl(ps, 'bodice_front~drape')!;
    expect(drape.status).toBe('needs_review');
    expect(Math.abs(edgeLen(drape, 'side') / edgeLen(base, 'side') - 2)).toBeLessThan(0.02);
    const side = drape.edges!.find((e) => e.name === 'side')!;
    // Gathered back to the base's finished side seam (its bust dart becomes gathers too).
    const baseSide = base.edges!.find((e) => e.name === 'side')!;
    expect(
      Math.abs(
        edgeLen(drape, 'side') - side.intakeMm - (edgeLen(base, 'side') - baseSide.intakeMm),
      ),
    ).toBeLessThan(2);
    expect(drape.notes.some((n) => /Make a toile/.test(n))).toBe(true);
    // The drape is not part of the base's seams: the checks are unchanged.
    expect(seamChecks(ps, draftPattern(ruched).spec).filter((c) => c.status === 'error')).toEqual(
      [],
    );
  });

  it('drafts a bow (loops, tails, knot) marked on its piece, and draws trims on the flats', () => {
    const ps = pieces(ruched);
    const names = ps
      .filter((p) => p.draft?.template.startsWith('bodice_front~b1'))
      .map((p) => p.name);
    expect(names).toEqual(['Bow loops', 'Bow tails', 'Bow knot']);
    expect(tpl(ps, 'bodice_front~b1')!.status).toBe('needs_review');
    expect(tpl(ps, 'bodice_front')!.markings!.some((m) => m.label === 'bow [b1]')).toBe(true);
    const flats = garmentFlats(ps);
    expect(flats.notDrawn).toEqual([]);
    expect(flats.front.shapes.some((s) => s.template === 'bodice_front~b1')).toBe(true);
  });

  it('cuts flower petals in pairs and notes a trim on a missing piece', () => {
    const d = draftPattern(
      dress([], {
        ornaments: [
          {
            id: 'f',
            kind: 'flower',
            piece: 'bodice_front',
            at: { seam: 'shoulder', at: 0.5 },
            count: 5,
          },
          { id: 'x', kind: 'rosette', piece: 'trouser_front', at: { landmark: 'cf_waist' } },
        ],
      }),
    );
    const petal = d.parts.flatMap((p) => p.pieces).find((p) => p.template === 'bodice_front~f')!;
    expect(petal.cutQuantity).toBe(10);
    expect(d.notes).toContain('Rosette: the garment has no piece "trouser_front" to sew it on');
  });
});
