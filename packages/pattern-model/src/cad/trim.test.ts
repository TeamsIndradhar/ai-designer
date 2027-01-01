import { type PatternPiece, type Trim, TrimKinds, trimSchema } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';
import { garmentFlats } from '../flat/flat.js';
import { flatSvg } from '../flat/svg.js';
import { flatTrims } from '../flat/trims.js';

import { outwardSign, pieceTrimDecor, trimDecor, trimLength, trimLine, trimUses } from './trim.js';

const rect = (cut = 1): PatternPiece =>
  ({
    pieceId: 'pat_rect01',
    componentId: 'cmp_rect01',
    name: 'Panel',
    outline: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 0, y: 100 },
    ],
    edges: [
      { name: 'top', from: 0, to: 1, intakeMm: 0 },
      { name: 'side', from: 1, to: 2, intakeMm: 0 },
      { name: 'hem', from: 2, to: 3, intakeMm: 0 },
      { name: 'centre', from: 3, to: 0, intakeMm: 0 },
    ],
    notches: [],
    seamAllowanceMm: 10,
    cutQuantity: cut,
    grainline: null,
    foldLine: null,
    source: 'generated',
  }) as unknown as PatternPiece;

const trim = (t: Partial<Trim>): Trim =>
  trimSchema.parse({
    id: 'tr_test00000001',
    kind: 'lace_edging',
    pieceId: 'pat_rect01',
    edge: 'hem',
    points: [
      { x: 200, y: 100 },
      { x: 0, y: 100 },
    ],
    widthMm: 30,
    color: '#f5f0e6',
    ...t,
  });

describe('trims on pieces (ADR-083)', () => {
  it('runs along the seam as the piece is now, and measures it', () => {
    const p = rect();
    expect(trimLength(p, trim({}))).toBeCloseTo(200, 0);
    // The hem gets longer: the trim follows.
    const wider = { ...p, outline: p.outline.map((q) => ({ x: q.x * 1.25, y: q.y })) };
    expect(trimLength(wider, trim({}))).toBeCloseTo(250, 0);
    // A drawn trim keeps its own points.
    const drawn = trim({
      edge: null,
      points: [
        { x: 10, y: 50 },
        { x: 110, y: 50 },
      ],
    });
    expect(trimLine(p, drawn)).toHaveLength(2);
    expect(trimLength(p, drawn)).toBeCloseTo(100, 5);
  });

  it('knows which side is outside the piece', () => {
    const p = rect();
    const hem = trimLine(p, trim({}));
    const s = outwardSign(p, hem);
    // The left normal times the sign points down (out of the hem).
    const a = hem[0]!;
    const b = hem[hem.length - 1]!;
    const ny = (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y);
    expect(ny * s).toBeGreaterThan(0);
    // Lace edging hangs below the hem.
    const ys = pieceTrimDecor(p, trim({}))[0]!
      .d.match(/-?\d+(\.\d+)?/g)!
      .map(Number)
      .filter((_, i) => i % 2 === 1);
    expect(Math.max(...ys)).toBeGreaterThan(120);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(99);
  });

  it('draws every kind of trim', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 160, y: 40 },
    ];
    for (const kind of TrimKinds) {
      const prims = trimDecor(line, { kind, widthMm: 20, color: '#336699' });
      expect(prims.length, kind).toBeGreaterThan(0);
      for (const p of prims) expect(p.d, kind).not.toMatch(/NaN|Infinity/);
    }
  });

  it('adds up lengths for the bill of materials (pieces cut twice count twice)', () => {
    const uses = trimUses([rect(2)], [trim({}), trim({ id: 'tr_test00000002', edge: 'side' })]);
    expect(uses).toHaveLength(1);
    expect(uses[0]!.lengthMm).toBeCloseTo((200 + 100) * 2, 0);
    expect(uses[0]!.placements).toEqual(['Panel — hem', 'Panel — side']);
  });

  it('carries trims onto the garment flat, on both halves', () => {
    const ps = draftToState(
      null,
      draftPattern({ family: 'skirt', audience: 'women', size: 'M', style: {} }),
    ).patternPieces;
    const front = ps.find((p) => /front/i.test(p.name) && p.edges?.some((e) => e.name === 'hem'))!;
    const t = trim({ pieceId: front.pieceId, edge: 'hem' });
    const flats = garmentFlats(ps);
    const ft = flatTrims(flats.front, ps, [t]);
    expect(ft).toHaveLength(1);
    // Lace prims for both halves.
    expect(ft[0]!.prims.length).toBeGreaterThanOrEqual(8);
    expect(flatTrims(flats.back, ps, [t])).toHaveLength(0);
    const svg = flatSvg(flats.front, { trims: ft });
    expect(svg).toContain('data-trim="lace_edging"');
    expect(svg).not.toMatch(/NaN/);
  });

  it('sleeve and shirt trims land on the flat', () => {
    const ps = draftToState(
      null,
      draftPattern({
        family: 'top',
        audience: 'women',
        size: 'M',
        style: { topType: 'shirt', sleeve: 'long', cuff: 'shirt', collar: 'shirt' },
      }),
    ).patternPieces;
    const sleeve = ps.find((p) => p.draft?.template === 'sleeve')!;
    const cuff = ps.find((p) => p.draft?.template === 'cuff');
    const ts = [
      trim({
        id: 'tr_sleeve000001',
        kind: 'piping',
        pieceId: sleeve.pieceId,
        edge: 'hem',
        widthMm: 3,
      }),
      ...(cuff
        ? [
            trim({
              id: 'tr_cuff00000001',
              kind: 'ric_rac',
              pieceId: cuff.pieceId,
              edge: cuff.edges![0]!.name,
              widthMm: 8,
            }),
          ]
        : []),
    ];
    const ft = flatTrims(garmentFlats(ps).front, ps, ts);
    expect(ft.map((x) => x.kind)).toContain('piping');
    for (const x of ft) for (const p of x.prims) expect(p.d).not.toMatch(/NaN/);
  });
});

describe('self-fabric trims, the pattern sheet and prices (ADR-084)', () => {
  it('a ruffle is cut from fabric by default; piping is bought unless chosen', async () => {
    const { trimSource } = await import('@ai-designer/garment-model');
    expect(trimSource(trim({ kind: 'ruffle' }))).toBe('self');
    expect(trimSource(trim({ kind: 'piping' }))).toBe('bought');
    expect(trimSource(trim({ kind: 'piping', source: 'self' }))).toBe('self');
    // Lace cannot be cut from the fabric.
    expect(trimSource(trim({ kind: 'lace_edging', source: 'self' }))).toBe('bought');
  });

  it('turns self-fabric trims into strips to cut, split into joinable lengths', async () => {
    const { trimStripPieces } = await import('./trim-strips.js');
    const p = rect(2);
    // Ruffle on the 200 mm hem: 2 × 200 + 20 = 420 mm, one straight strip 50 + 20 = 70 mm wide.
    const [ruffle] = trimStripPieces([p], [trim({ kind: 'ruffle', widthMm: 50 })]);
    expect(ruffle).toMatchObject({ grain: 'straight', widthMm: 70, lengthMm: 420, count: 1 });
    expect(ruffle!.piece.cutQuantity).toBe(2);
    expect(ruffle!.piece.pieceId).toMatch(/^pat_strip[a-z0-9]{8,}$/);
    // Bias binding round the whole outline (600 mm): two 60 cm-max bias strips, 4 × 10 mm wide.
    const [bind] = trimStripPieces(
      [p],
      [
        trim({
          kind: 'bias_binding',
          widthMm: 10,
          edge: null,
          closed: true,
          source: 'self',
          points: p.outline,
        }),
      ],
    );
    expect(bind).toMatchObject({ grain: 'bias', widthMm: 40, count: 2 });
    expect(bind!.piece.cutQuantity).toBe(4);
    // Bought trims make no strips.
    expect(trimStripPieces([p], [trim({ kind: 'bias_binding' })])).toHaveLength(0);
  });

  it('draws trims on the pattern sheet', async () => {
    const { patternSheetSvg } = await import('../svg.js');
    const svg = patternSheetSvg([rect()], { trims: [trim({})] });
    expect(svg).toContain('data-trim="lace_edging"');
  });

  it('keeps supplier and price apart in the uses', () => {
    const uses = trimUses(
      [rect()],
      [
        trim({ supplier: 'Lace & Co', article: 'CL-30', pricePerMetre: 2.4, currency: 'EUR' }),
        trim({ id: 'tr_test00000002', edge: 'side' }),
      ],
    );
    expect(uses).toHaveLength(2);
    expect(uses[0]).toMatchObject({ supplier: 'Lace & Co', pricePerMetre: 2.4, source: 'bought' });
  });

  it('counts both halves of a piece cut on the fold, except along the fold (ADR-133)', () => {
    const half = { ...rect(1), foldLine: { from: { x: 0, y: 0 }, to: { x: 0, y: 200 } } };
    const t = trim({});
    const whole = trimUses([rect(1)], [t])[0]!.lengthMm;
    expect(trimUses([half], [t])[0]!.lengthMm).toBeCloseTo(whole * 2, 3);
    const onFold = trim({
      edge: null,
      points: [
        { x: 0, y: 10 },
        { x: 0, y: 110 },
      ],
    });
    expect(trimUses([half], [onFold])[0]!.lengthMm).toBeCloseTo(100, 3);
  });

  it('can run further in, along the seam, over the whole width of the piece (ADR-133)', () => {
    const t = trim({ offsetMm: 30 });
    const line = trimLine(rect(), t);
    expect(line.filter((q) => Math.abs(q.y - 70) > 0.01)).toEqual([]);
    expect(trimLength(rect(), t)).toBeCloseTo(200, 0);
    expect(trimUses([rect()], [t])[0]!.placements).toEqual(['Panel — 3 cm in from the hem']);
    // Deeper than the piece: it stays on the seam.
    expect(trimLine(rect(), trim({ offsetMm: 500 }))[0]!.y).toBe(100);
  });
});
