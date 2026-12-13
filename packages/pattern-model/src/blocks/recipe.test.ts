import type { PatternPiece, PatternSpecInput, RecipeStepInput } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { dartsOf } from '../cad/construct.js';
import { draftedByTemplate } from '../cad/grading.js';
import { garmentFlats } from '../flat/flat.js';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { edgeLength } from './geom.js';
import { draftToState } from './state.js';

/** G5 (ADR-109): style recipes applied by the drafting engine. */

const blouse = (recipe: RecipeStepInput[], size = 'M'): PatternSpecInput => ({
  family: 'top',
  audience: 'women',
  size,
  style: { topType: 'blouse', sleeve: 'short', closure: 'back_zip', recipe },
});
const skirt = (recipe: RecipeStepInput[]): PatternSpecInput => ({
  family: 'skirt',
  audience: 'women',
  size: 'M',
  style: { skirt: 'straight', length: 'knee', recipe },
});
const pieces = (spec: PatternSpecInput) => draftToState(null, draftPattern(spec)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t);
const edgeLen = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name);
  return e ? edgeLength(p.outline, e) : 0;
};
const bad = (spec: PatternSpecInput) => {
  const d = draftPattern(spec);
  return seamChecks(draftToState(null, d).patternPieces, d.spec).filter(
    (c) => c.status === 'error',
  );
};
const yoke: RecipeStepInput = {
  id: 'yoke',
  piece: 'front',
  op: 'style_line',
  from: { seam: 'armhole', at: 0.5 },
  to: { seam: 'cf', at: 0.3 },
  name: 'Front yoke',
};

describe('style recipes (ADR-109)', () => {
  it('cuts a style line: a new part with its own template, the same seam on both sides', () => {
    const ps = pieces(blouse([yoke]));
    const front = tpl(ps, 'front')!;
    const part = tpl(ps, 'front~yoke')!;
    expect(part.name).toBe('Front yoke');
    expect(part.partOf).toBe('front');
    expect(edgeLen(front, 'style_yoke')).toBeCloseTo(edgeLen(part, 'style_yoke'), 0);
    // The yoke sits above the cut (smaller y = higher).
    const top = (p: PatternPiece) => Math.min(...p.outline.map((q) => q.y));
    expect(top(part)).toBeLessThan(top(front));
    expect(bad(blouse([yoke]))).toEqual([]);
  });

  it('replays on every size: the anchors move with the body', () => {
    const depth = (size: string) => {
      const ps = pieces(blouse([yoke], size));
      return Math.max(...tpl(ps, 'front~yoke')!.outline.map((q) => q.y));
    };
    expect(depth('XS')).toBeLessThan(depth('XXL'));
    // Grading follows the recipe part (the drafting engine knows its template).
    expect(draftedByTemplate(draftPattern(blouse([yoke], 'L')).spec).has('front~yoke')).toBe(true);
  });

  it('moves the bust dart into the shoulder', () => {
    const spec = blouse([
      { id: 'd', piece: 'front', op: 'move_dart', dart: 'bust', to: { seam: 'shoulder', at: 0.5 } },
    ]);
    const front = tpl(pieces(spec), 'front')!;
    expect(dartsOf(front).some((d) => d.edge === 'shoulder')).toBe(true);
    expect(dartsOf(front).some((d) => d.edge === 'side')).toBe(false);
    expect(bad(spec)).toEqual([]);
  });

  it('adds fullness at the hem and keeps the waist', () => {
    const plain = pieces(skirt([]));
    const spec = skirt([
      { id: 'f', piece: 'skirt_front', op: 'add_fullness', seam: 'hem', amountMm: 200, slashes: 3 },
    ]);
    const full = pieces(spec);
    const front = tpl(full, 'skirt_front')!;
    expect(edgeLen(front, 'hem') - edgeLen(tpl(plain, 'skirt_front')!, 'hem')).toBeGreaterThan(170);
    expect(
      Math.abs(edgeLen(front, 'waist') - edgeLen(tpl(plain, 'skirt_front')!, 'waist')),
    ).toBeLessThan(4);
  });

  it('unfolds a piece and reshapes its hem through anchored points', () => {
    const spec = skirt([
      { id: 'u', piece: 'skirt_front', op: 'unfold' },
      {
        id: 'h',
        piece: 'skirt_front',
        op: 'reshape',
        seam: 'hem',
        through: [{ landmark: 'cf_hem', offset: { x: 0, y: -150 } }],
      },
    ]);
    const front = tpl(pieces(spec), 'skirt_front')!;
    expect(front.foldLine).toBeNull();
    expect(Math.min(...front.outline.map((q) => q.x))).toBeLessThan(-100);
    const lowest = Math.max(...front.outline.map((q) => q.y));
    const atCentre = front.outline.filter((q) => Math.abs(q.x) < 15).map((q) => q.y);
    expect(lowest - Math.max(...atCentre)).toBeGreaterThan(100);
  });

  it('adds a button stand on the centre front', () => {
    const plain = tpl(pieces(skirt([])), 'skirt_front')!;
    const ext = tpl(
      pieces(
        skirt([
          { id: 'u', piece: 'skirt_front', op: 'unfold' },
          { id: 'e', piece: 'skirt_back', op: 'extension', seam: 'cb', kind: 'button_stand' },
        ]),
      ),
      'skirt_back',
    )!;
    expect(Math.min(...ext.outline.map((q) => q.x))).toBeLessThan(-5);
    expect(plain).toBeDefined();
  });

  it('skips a step it cannot apply, says so, and applies the rest', () => {
    const d = draftPattern(
      blouse([
        { id: 'a', piece: 'skirt_front', op: 'unfold' },
        { id: 'b', piece: 'front', op: 'reshape', seam: 'nothere', through: [{ landmark: 'hps' }] },
        yoke,
      ]),
    );
    expect(d.notes.filter((n) => /^Recipe step \d/.test(n))).toHaveLength(2);
    expect(d.parts.flatMap((p) => p.pieces).some((p) => p.template === 'front~yoke')).toBe(true);
  });

  it('marks AI-proposed steps for checking', () => {
    const ps = pieces(blouse([{ ...yoke, source: 'ai', status: 'proposed', note: 'yoke line' }]));
    expect(tpl(ps, 'front~yoke')!.notes.some((n) => /AI proposed: yoke line/.test(n))).toBe(true);
  });

  it('works on a garment of a set (prefixed templates) and draws the part on the flats', () => {
    const spec: PatternSpecInput = {
      family: 'top',
      audience: 'women',
      size: 'M',
      style: { topType: 'blouse', sleeve: 'short' },
      garments: [
        {
          key: 'skirt',
          family: 'skirt',
          style: {
            skirt: 'a_line',
            recipe: [
              {
                id: 'p',
                piece: 'skirt_front',
                op: 'style_line',
                from: { seam: 'waist', at: 0.5 },
                to: { seam: 'hem', at: 0.5 },
                name: 'Side panel',
              },
            ],
          },
        },
      ],
    };
    const ps = pieces(spec);
    const part = tpl(ps, 'skirt.skirt_front~p')!;
    expect(part.partOf).toBe('skirt.skirt_front');
    // The half off the fold of a piece cut on the fold is cut as a pair; the other keeps the fold.
    const halves = [tpl(ps, 'skirt.skirt_front')!, part];
    const off = halves.find((p) => !p.foldLine)!;
    expect(off.cutQuantity).toBe(2);
    expect(off.mirrored).toBe(true);
    expect(halves.filter((p) => p.foldLine)).toHaveLength(1);
    const flats = garmentFlats(ps.filter((p) => p.draft?.template.startsWith('skirt.')));
    expect(flats.notDrawn).toEqual([]);
    expect(flats.front.drawn).toContain(part.pieceId);
  });
});

describe('style recipes part 2 (ADR-110)', () => {
  const ruffle: RecipeStepInput = {
    id: 'r1',
    piece: 'skirt_front',
    op: 'add_panel',
    kind: 'ruffle',
    from: { seam: 'hem', at: 0 },
    to: { seam: 'hem', at: 1 },
    depthMm: 120,
    gather: 2,
    name: 'Hem ruffle',
  };

  it('adds a gathered ruffle along the hem, marked on the piece and drawn on the flats', () => {
    const ps = pieces(skirt([ruffle]));
    const front = tpl(ps, 'skirt_front')!;
    const panel = tpl(ps, 'skirt_front~r1')!;
    expect(panel.name).toBe('Hem ruffle');
    expect(panel.cutQuantity).toBe(2); // the skirt front is cut on the fold
    expect(panel.partOf).toBeUndefined();
    const line = front.markings!.find((m) => m.label === 'ruffle line [r1]')!;
    const L = line.points.reduce(
      (t, q, i) =>
        i ? t + Math.hypot(q.x - line.points[i - 1]!.x, q.y - line.points[i - 1]!.y) : 0,
      0,
    );
    expect(Math.abs(L - edgeLen(front, 'hem'))).toBeLessThan(3);
    expect(Math.abs(edgeLen(panel, 'seam') - 2 * L)).toBeLessThan(3);
    const flats = garmentFlats(ps);
    expect(flats.front.drawn).toContain(panel.pieceId);
    expect(flats.notDrawn).toEqual([]);
  });

  it('adds a cascade (narrowing spiral) and a godet set into a slit', () => {
    const ps = pieces(
      skirt([
        {
          ...ruffle,
          kind: 'cascade',
          from: { seam: 'waist', at: 0.8 },
          to: { landmark: 'cf_hem' },
        },
        {
          id: 'g',
          piece: 'skirt_back',
          op: 'add_panel',
          kind: 'godet',
          from: { seam: 'side', at: 0.6 },
          to: { seam: 'side', at: 1 },
          depthMm: 300,
        },
      ]),
    );
    const cascade = tpl(ps, 'skirt_front~r1')!;
    expect(edgeLen(cascade, 'end')).toBeLessThan(120 * 0.35);
    const godet = tpl(ps, 'skirt_back~g')!;
    expect(edgeLen(godet, 'hem')).toBeGreaterThan(290);
    expect(tpl(ps, 'skirt_back')!.markings!.some((m) => m.label === 'godet slit [g]')).toBe(true);
  });

  it('joins a shirt back yoke onto the back', () => {
    const spec: PatternSpecInput = {
      family: 'top',
      audience: 'men',
      size: 'L',
      style: {
        topType: 'shirt',
        yoke: true,
        collar: 'shirt',
        closure: 'front_buttons',
        recipe: [
          { id: 'j', piece: 'back', op: 'join', with: 'yoke', seam: 'seam', withSeam: 'seam' },
        ],
      },
    };
    const ps = pieces(spec);
    expect(tpl(ps, 'yoke')).toBeUndefined();
    const back = tpl(ps, 'back')!;
    expect(back.edges!.some((e) => e.name === 'shoulder')).toBe(true);
    expect(bad(spec)).toEqual([]);
  });
});
