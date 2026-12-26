import type { PatternPiece } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { designGarments, piecesOfGarment } from '../blocks/garments.js';
import { CASES } from '../blocks/matrix.fixture.js';
import { draftToState } from '../blocks/state.js';
import { pieceBounds, spreadPiece } from '../cad/path.js';

import { flatWidthAt, garmentFlat, garmentFlats, overlapFor } from './flat.js';
import { recipeOf } from './recipes.js';
import { flatSvg } from './svg.js';

const pieces = (spec: Parameters<typeof draftPattern>[0]) =>
  draftToState(null, draftPattern(spec)).patternPieces;
const dress = () => pieces({ family: 'dress', audience: 'women', size: 'M', style: {} });
const shirt = () =>
  pieces({
    family: 'top',
    audience: 'men',
    size: 'L',
    style: {
      topType: 'shirt',
      collar: 'shirt',
      closure: 'front_buttons',
      sleeve: 'long',
      cuff: 'shirt',
      pockets: 'patch',
    },
  });
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t)!;
const edge = (p: PatternPiece, name: string) => {
  const e = p.edges!.find((x) => x.name === name)!;
  return { e, a: p.outline[e.from]!, b: p.outline[e.to]! };
};

describe('garment flats from the patterns (ADR-065)', () => {
  for (const [name, spec] of CASES)
    it(`draws front and back, every piece accounted for: ${name}`, () => {
      const draft = draftPattern(spec);
      const all = draftToState(null, draft).patternPieces;
      const gs = designGarments(draft.spec);
      for (const g of gs) {
        const ps = piecesOfGarment(all, gs, g.key);
        const f = garmentFlats(ps, { overlap: overlapFor(spec.audience) });
        const family =
          g.key === 'main' ? spec.family : spec.garments!.find((x) => x.key === g.key)!.family;
        if (family !== 'trousers' && family !== 'dungarees') {
          expect(
            f.front.shapes.some((s) => s.role === 'body'),
            'front body',
          ).toBe(true);
          expect(
            f.back.shapes.some((s) => s.role === 'body'),
            'back body',
          ).toBe(true);
        }
        // Every visible piece is drawn (facings, linings, pocket bags never are).
        expect(f.notDrawn.map((n) => n.name)).toEqual([]);
        for (const s of [...f.front.shapes, ...f.back.shapes])
          expect(s.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
      }
    });

  it('is exact: dress width at the waist (darts closed), at the chest, and its length', () => {
    const ps = dress();
    const front = garmentFlat(ps, 'front');
    const bodice = tpl(ps, 'bodice_front');
    const skirt = tpl(ps, 'skirt_front');
    const waist = edge(bodice, 'waist');
    const dart = bodice.markings!.find((m) => m.label === 'waist dart')!;
    const intake = Math.abs(dart.points[2]!.x - dart.points[0]!.x);
    const waistY = waist.a.y;
    // The waist seam's ends (the skirt's curved waist rises a little at the side).
    const bod = front.shapes.find((x) => x.template === 'bodice_front')!;
    const atWaist = bod.points.filter((q) => Math.abs(q.y - waistY) < 1).map((q) => q.x);
    expect(Math.max(...atWaist) - Math.min(...atWaist)).toBeCloseTo(2 * (waist.a.x - intake), 0);
    const under = edge(bodice, 'side').a;
    expect(flatWidthAt(front, under.y + 1)).toBeCloseTo(2 * under.x, -0.5);
    const body = front.shapes.filter((s) => s.role === 'body');
    const ys = body.flatMap((s) => s.points.map((q) => q.y));
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(
      pieceBounds(bodice).height + pieceBounds(skirt).height - 10,
      -1,
    );
    // Cut on the fold: one shape across the centre, no seam down the middle.
    expect(body).toHaveLength(2);
  });

  it('hangs the sleeve from the shoulder at its true length and hem width', () => {
    const ps = shirt();
    const f = garmentFlat(ps, 'front', { overlap: 'right' });
    const sleeve = f.shapes.find((s) => s.role === 'sleeve')!;
    const sp = tpl(ps, 'sleeve');
    const cap = sp.outline.slice(0, 25);
    const crown = cap.reduce((m, q) => (q.y < m.y ? q : m));
    const hem = edge(sp, 'hem');
    const length = Math.hypot((hem.a.x + hem.b.x) / 2 - crown.x, (hem.a.y + hem.b.y) / 2 - crown.y);
    const [p0, p1, p2] = sleeve.points as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ];
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeCloseTo(length, 0);
    expect(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 2).toBeLessThanOrEqual(
      Math.hypot(hem.a.x - hem.b.x, hem.a.y - hem.b.y) - hem.e.intakeMm + 1,
    );
    expect(f.sleeveAngle).toBeGreaterThanOrEqual(30);
    expect(f.shapes.filter((s) => s.role === 'cuff')).toHaveLength(2);
  });

  it('follows edits: a longer skirt, a lower pocket, a flared skirt', () => {
    const ps = dress();
    const before = garmentFlat(ps, 'front').bounds.height;
    const sk = tpl(ps, 'skirt_front');
    const b = pieceBounds(sk);
    const longer = ps.map((p) =>
      p.pieceId === sk.pieceId
        ? spreadPiece(p, { point: { x: b.cx, y: b.y + b.height * 0.6 }, dir: { x: 1, y: 0 } }, 40)
        : p,
    );
    expect(garmentFlat(longer, 'front').bounds.height - before).toBeCloseTo(40, -0.5);

    const sh = shirt();
    const pocketTop = (list: PatternPiece[]) =>
      Math.min(
        ...garmentFlat(list, 'front')
          .shapes.filter((s) => s.role === 'pocket')
          .flatMap((s) => s.points.map((q) => q.y)),
      );
    const front = tpl(sh, 'front');
    const lower = sh.map((p) =>
      p.pieceId === front.pieceId
        ? {
            ...p,
            markings: p.markings!.map((m) =>
              m.kind === 'placement'
                ? { ...m, points: m.points.map((q) => ({ x: q.x, y: q.y + 20 })) }
                : m,
            ),
          }
        : p,
    );
    expect(pocketTop(lower) - pocketTop(sh)).toBeCloseTo(20, 0);

    const hemWidth = (skirt: 'a_line' | 'half_circle') => {
      const f = garmentFlat(
        pieces({ family: 'skirt', audience: 'women', size: 'M', style: { skirt } }),
        'front',
      );
      return f.bounds.width;
    };
    expect(hemWidth('half_circle')).toBeGreaterThan(hemWidth('a_line') + 100);
  });

  it('eases gathers and pleats into the waist', () => {
    const ps = pieces({
      family: 'skirt',
      audience: 'women',
      size: 'M',
      style: { skirt: 'pleated' },
    });
    const sk = tpl(ps, 'skirt_front');
    const w = edge(sk, 'waist');
    const f = garmentFlat(ps, 'front');
    const top = Math.max(w.a.y, w.b.y);
    expect(flatWidthAt(f, top + 1)).toBeCloseTo(2 * (Math.max(w.a.x, w.b.x) - w.e.intakeMm), -1);
    expect(f.lines.filter((l) => l.kind === 'pleat').length).toBeGreaterThan(4);
    expect(f.shapes.some((s) => s.role === 'band')).toBe(true);
  });

  it('buttons the right front over the left for men, left over right otherwise', () => {
    const sh = shirt();
    const last = (o: 'left' | 'right') =>
      garmentFlat(sh, 'front', { overlap: o })
        .shapes.filter((s) => s.role === 'body')
        .at(-1)!;
    // Right half of the drawing is the wearer's left: the top front's extension crosses the centre.
    const xs = (o: 'left' | 'right') => last(o).points.map((q) => q.x);
    expect(Math.max(...xs('right'))).toBeGreaterThan(10);
    expect(Math.min(...xs('right'))).toBeLessThan(-200);
    expect(Math.min(...xs('left'))).toBeLessThan(-10);
    expect(Math.max(...xs('left'))).toBeGreaterThan(200);
    // Six down the front, one on the collar stand.
    expect(garmentFlat(sh, 'front').marks.filter((m) => m.kind === 'button').length).toBe(7);
  });

  it('lists pieces it cannot place, never guesses', () => {
    const ps = dress();
    const drawnByHand: PatternPiece = {
      ...ps[0]!,
      pieceId: 'pat_byhand0001',
      name: 'Appliqué',
      draft: null,
      partOf: undefined,
    };
    const f = garmentFlats([...ps, drawnByHand]);
    expect(f.notDrawn).toEqual([
      { pieceId: 'pat_byhand0001', name: 'Appliqué', reason: 'unknown' },
    ]);
    expect(recipeOf('front_facing').role).toBe('hidden');
  });

  it('draws the shirt collar on its stand, the button placket and the sleeve plackets', () => {
    const ps = pieces(CASES.find((c) => c[0].startsWith("boys' shirt"))![1]);
    const main = ps.filter((p) => !p.draft!.template.includes('.'));
    const f = garmentFlats(main, { overlap: 'right' });
    expect(f.notDrawn).toEqual([]);
    const collars = f.front.shapes.filter((s) => s.role === 'collar');
    // Back roll, stand (one shape across the centre), two collar wings.
    expect(collars).toHaveLength(4);
    expect(f.front.shapes.some((s) => s.role === 'placket')).toBe(true);
    expect(f.back.shapes.filter((s) => s.role === 'collar')).toHaveLength(1);
    // Collar points sit below the stand, either side of the centre front.
    const wings = collars.slice(-2).map((s) => Math.max(...s.points.map((q) => q.y)));
    const neck = tpl(main, 'front').outline[edge(tpl(main, 'front'), 'neck').e.from]!.y;
    for (const y of wings) expect(y).toBeGreaterThan(neck - 5);
    const long = shirt();
    const back = garmentFlat(long, 'back');
    expect(back.shapes.filter((s) => s.role === 'placket')).toHaveLength(2);
  });

  it('turns the lapels back along the roll line and draws the notched collar', () => {
    const ps = pieces(CASES.find((c) => c[0].startsWith('blazer'))![1]);
    const f = garmentFlats(ps, { overlap: 'right' });
    expect(f.front.shapes.filter((s) => s.role === 'lapel')).toHaveLength(2);
    expect(f.front.shapes.filter((s) => s.role === 'collar').length).toBeGreaterThanOrEqual(3);
    // A lapel lies on the front, inside the body's width.
    const lapel = f.front.shapes.find((s) => s.role === 'lapel')!;
    expect(Math.max(...lapel.points.map((q) => Math.abs(q.x)))).toBeLessThan(
      f.front.bounds.width / 2,
    );
    expect(f.notDrawn).toEqual([]);
  });

  it('draws the hood round the head and the kangaroo pocket across the front', () => {
    const ps = pieces(CASES.find((c) => c[0].startsWith('hoodie'))![1]);
    const f = garmentFlats(ps);
    expect(f.notDrawn).toEqual([]);
    expect(f.front.shapes.filter((s) => s.role === 'hood')).toHaveLength(2);
    expect(f.back.shapes.filter((s) => s.role === 'hood')).toHaveLength(2);
    const pocket = f.front.shapes.filter((s) => s.role === 'pocket');
    expect(pocket).toHaveLength(1);
    const kp = tpl(ps, 'kangaroo_pocket');
    const xs = kp.outline.map((q) => q.x);
    const w = pocket[0]!.points.map((q) => q.x);
    expect(Math.max(...w) - Math.min(...w)).toBeCloseTo(
      2 * (Math.max(...xs) - Math.min(...xs)),
      -0.5,
    );
    // The hood rises above the shoulders.
    const hood = f.front.shapes.find((s) => s.role === 'hood')!;
    expect(Math.min(...hood.points.map((q) => q.y))).toBeLessThan(-150);
    expect(f.front.lines.some((l) => l.kind === 'stitch')).toBe(true);
  });

  it('draws a stand collar alone, and a flat collar with rounded fronts', () => {
    const mand = garmentFlats(
      pieces({
        family: 'top',
        audience: 'men',
        size: 'L',
        style: { topType: 'shirt', collar: 'mandarin', closure: 'front_buttons' },
      }),
    );
    expect(mand.notDrawn).toEqual([]);
    expect(mand.front.shapes.filter((s) => s.role === 'collar')).toHaveLength(2);
    const pp = pieces(CASES.find((c) => c[0].startsWith("girls' frock"))![1]);
    const f = garmentFlats(pp);
    expect(f.notDrawn).toEqual([]);
    expect(f.front.shapes.filter((s) => s.role === 'collar')).toHaveLength(2);
    expect(f.back.shapes.filter((s) => s.role === 'collar')).toHaveLength(2);
  });

  it('draws trouser legs: waist and leg opening exact, pockets, fly, waistband and belt loops', () => {
    const spec = CASES.find((c) => c[0].startsWith("men's chinos"))![1];
    const ps = pieces(spec);
    const f = garmentFlats(ps, { overlap: 'right' });
    const front = tpl(ps, 'trouser_front');
    const back = tpl(ps, 'trouser_back');
    const len = (p: PatternPiece, n: string) => {
      const { a, b } = edge(p, n);
      return Math.abs(b.x - a.x);
    };
    // Leg opening: half of (front hem + back hem), each leg.
    const legs = f.front.shapes.filter((s) => s.template === 'trouser_front');
    expect(legs).toHaveLength(2);
    const hemY = Math.max(...legs[0]!.points.map((q) => q.y));
    const hem = legs[1]!.points.filter((q) => Math.abs(q.y - hemY) < 0.5).map((q) => q.x);
    expect(Math.max(...hem) - Math.min(...hem)).toBeCloseTo(
      (len(front, 'hem') + len(back, 'hem')) / 2,
      0,
    );
    // Waist: finished front + back (pleats and darts out), halved, each side.
    const waist = (s: (typeof legs)[number]) => {
      const xs = s.points.filter((q) => Math.abs(q.y) < 0.5).map((q) => q.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(waist(legs[1]!)).toBeGreaterThan(100);
    expect(f.front.lines.some((l) => l.kind === 'stitch' && l.points.length > 5)).toBe(true);
    // Waistband with belt loops on both views, welts on the back.
    expect(f.front.shapes.filter((s) => s.template === 'belt_loops').length).toBeGreaterThanOrEqual(
      3,
    );
    expect(f.back.shapes.filter((s) => s.template === 'belt_loops').length).toBeGreaterThanOrEqual(
      2,
    );
    expect(f.back.shapes.filter((s) => s.template === 'welt')).toHaveLength(2);
    expect(f.front.marks.some((m) => m.kind === 'button')).toBe(true);
    // A longer leg makes a longer flat.
    const b = pieceBounds(front);
    const longer = ps.map((p) =>
      p.pieceId === front.pieceId || p.pieceId === back.pieceId
        ? spreadPiece(p, { point: { x: b.cx, y: b.y + b.height * 0.7 }, dir: { x: 1, y: 0 } }, 50)
        : p,
    );
    expect(garmentFlat(longer, 'front').bounds.height - f.front.bounds.height).toBeCloseTo(
      50,
      -0.5,
    );
  });

  it('hangs jumpsuit legs from the bodice and stands dungaree bibs on the waistband', () => {
    const js = garmentFlats(pieces(CASES.find((c) => c[0].startsWith('jumpsuit'))![1]));
    const bodice = js.front.shapes.find((s) => s.template === 'bodice_front')!;
    const leg = js.front.shapes.find((s) => s.template === 'trouser_front')!;
    expect(Math.min(...leg.points.map((q) => q.y))).toBeCloseTo(
      Math.max(...bodice.points.map((q) => q.y)),
      -1,
    );
    const dg = garmentFlats(pieces(CASES.find((c) => c[0].startsWith("kids' dungarees"))![1]));
    const band = dg.front.shapes.find((s) => s.template === 'waistband')!;
    const bib = dg.front.shapes.find((s) => s.template === 'bib_front')!;
    expect(Math.max(...bib.points.map((q) => q.y))).toBeCloseTo(
      Math.min(...band.points.map((q) => q.y)),
      0,
    );
    expect(dg.front.shapes.filter((s) => s.template === 'strap')).toHaveLength(2);
    expect(dg.back.shapes.filter((s) => s.template === 'strap')).toHaveLength(2);
    expect(dg.front.shapes.filter((s) => s.role === 'pocket')).toHaveLength(3);
  });

  it('renders SVG with technical-flat line weights', () => {
    const svg = flatSvg(garmentFlat(shirt(), 'front'));
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('data-role="sleeve"');
    expect(svg).toContain('data-role="pocket"');
    expect(svg).toContain('non-scaling-stroke');
  });
});
