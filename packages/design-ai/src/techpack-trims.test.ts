import { patternSpecSchema, trimSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { lookPrompt } from './look.js';
import { techPackHtml } from './techpack-html.js';
import { patternDescription } from './techpack-pattern.js';
import { patternFlatViews, trimLines } from './techpack-surface.js';
import { buildTechPack } from './techpack.js';

/** A dress with lace edging on the skirt hem and piping round the neck (ADR-083). */
const trimmed = () => {
  const spec = patternSpecSchema.parse({
    family: 'dress',
    audience: 'women',
    size: 'M',
    style: {},
  });
  const s = patternDesignState(draftPattern(spec), { createdFrom: 'ai' });
  const pieces = s.patternPieces ?? [];
  const withEdge = (name: string) =>
    pieces.filter((p) => p.edges?.some((e) => e.name === name) && p.draft?.template !== 'sleeve');
  const pt = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ];
  s.trims = [
    ...withEdge('hem').map((p, i) =>
      trimSchema.parse({
        id: `tr_hem0000000${i}`,
        kind: 'lace_edging',
        pieceId: p.pieceId,
        edge: 'hem',
        points: pt,
        widthMm: 40,
        color: '#f5f0e6',
        name: 'Cotton Cluny lace',
      }),
    ),
    ...withEdge('neck').map((p, i) =>
      trimSchema.parse({
        id: `tr_nck0000000${i}`,
        kind: 'piping',
        pieceId: p.pieceId,
        edge: 'neck',
        points: pt,
        widthMm: 4,
        color: '#be185d',
      }),
    ),
  ];
  return s;
};

const header = {
  designName: 'Dress',
  designDisplayId: 'DSN-1',
  revisionLabel: 'R001',
  revisionId: 'r',
  projectName: 'P',
  generatedAt: '2026-11-19T10:00:00Z',
  provider: 'fake',
};

describe('trims in the tech pack and looks (ADR-083)', () => {
  it('describes each trim with its place and length', () => {
    const s = trimmed();
    const lines = trimLines(s);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join('\n')).toMatch(
      /Lace edging \(Cotton Cluny lace\), 40 mm wide, colour #f5f0e6, along the hem of the .+ — \d+\.\d cm/,
    );
    expect(patternDescription(s)).toContain('Trims: ');
  });

  it('lists the trims in the bill of materials with metres, and a sewing step', () => {
    const doc = buildTechPack({
      state: trimmed(),
      header,
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
    });
    const lace = doc.bom.find((b) => b.item === 'Lace edging — Cotton Cluny lace')!;
    expect(lace.type).toBe('trim');
    expect(lace.quantity).toMatch(/^\d+\.\d m$/);
    expect(Number(lace.quantity.split(' ')[0])).toBeGreaterThan(0.5);
    expect(lace.placement).toContain('hem');
    expect(lace.notes).toContain('40 mm wide');
    expect(doc.bom.find((b) => b.item === 'Piping')).toBeTruthy();
    expect(doc.construction.steps.map((x) => x.title)).toContain('Attach the trims');
  });

  it('draws the trims on the tech pack flats', () => {
    const views = patternFlatViews(trimmed());
    expect(views[0]!.title).toContain('trims');
    expect(views[0]!.svg).toContain('data-trim="lace_edging"');
    expect(views[0]!.svg).toContain('data-trim="piping"');
  });

  it('asks the look for the trims, in both styles', () => {
    const model = lookPrompt('front', { state: trimmed(), style: 'model', reference: null });
    expect(model).toMatch(
      /Trims — draw each one exactly where it is listed, at its width and in its colour/,
    );
    expect(model).toContain('- Lace edging');
    const sketch = lookPrompt('front', { state: trimmed(), style: 'sketch', reference: null });
    expect(sketch).toContain('(lines only)');
  });

  it('cuts a self-fabric ruffle as strips and prices bought trims (ADR-084)', () => {
    const s = trimmed();
    const hem = s.trims!.find((t) => t.kind === 'lace_edging')!;
    s.trims = [
      { ...hem, supplier: 'Lace & Co', article: 'CL-40', pricePerMetre: 2.5, currency: 'EUR' },
      { ...hem, id: 'tr_ruffle000001', kind: 'ruffle', widthMm: 50, color: '#ffffff', name: '' },
    ];
    const doc = buildTechPack({
      state: s,
      header,
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
    });
    const lace = doc.bom.find((b) => b.item === 'Lace edging — Cotton Cluny lace')!;
    expect(lace.notes).toContain('Lace & Co, CL-40');
    expect(lace.notes).toMatch(/EUR 2\.50\/m → ≈ EUR \d+\.\d\d/);
    expect(doc.bom.find((b) => b.item === 'Trims — estimated cost')!.quantity).toMatch(
      /^EUR \d+\.\d\d$/,
    );
    expect(doc.bom.find((b) => b.item === 'Gathered ruffle (self fabric)')!.quantity).toBe(
      'cut from the main fabric',
    );
    const strip = doc.patterns.pieces.find((p) => p.name.startsWith('Gathered ruffle strip'))!;
    expect(strip.widthMm).toBe(70);
    expect(doc.patterns.markers[0]!.svg).toBeTruthy();
    expect(doc.patterns.sheet!.svg).toContain('data-trim="ruffle"');
    expect(doc.missing.some((m) => m.area.includes('strip'))).toBe(false);
  });

  it('lists the bill of materials per size, graded with the trims (ADR-085)', () => {
    const s = trimmed();
    const doc = buildTechPack({
      state: s,
      header,
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
      sizing: { system: 'intl', baseSize: 'M', sizes: ['S', 'M', 'L', 'XL'] },
    });
    const b = doc.bomBySize!;
    expect(b.sizes).toEqual(['S', 'M', 'L', 'XL']);
    expect(b.baseSize).toBe('M');
    for (const r of b.rows) expect(r.perSize).toHaveLength(4);
    const metres = (item: string) =>
      b.rows.find((r) => r.item === item)!.perSize.map((q) => Number.parseFloat(q));
    const fabric = metres('Main fabric');
    expect(fabric.every((m) => m > 0.3)).toBe(true);
    expect(fabric[3]!).toBeGreaterThanOrEqual(fabric[0]!);
    // The lace on the hem grows with the hem.
    const lace = metres('Lace edging — Cotton Cluny lace');
    expect(lace[3]!).toBeGreaterThan(lace[0]!);
    expect(b.rows.find((r) => r.item === 'Size label')!.perSize).toEqual([
      '1 × S',
      '1 × M',
      '1 × L',
      '1 × XL',
    ]);
    const html = techPackHtml(doc, () => null);
    expect(html).toContain('Bill of materials (BoM) — per size');
    expect(html).toContain('<h3>Trims</h3>');
  });
});
