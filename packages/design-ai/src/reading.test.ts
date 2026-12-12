import { FakeProvider } from '@ai-designer/ai';
import { draftPattern, draftToState, patternDesignState } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { briefLookLines, drapedPieceIds, techPackBrief, withBriefPieces } from './brief-pieces.js';
import { fakeResponders } from './fake-responders.js';
import {
  briefOf,
  classificationFromReading,
  designReadingSchema,
  normalizeReading,
} from './reading.js';
import { readSketch } from './sketch.js';
import { documentHtml } from './techpack-html-v2.js';
import { buildDocumentV2 } from './techpack-v2.js';

const png = { mediaType: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71]) };

describe('design reading (doc 14)', () => {
  it('reads a saree look without forcing it into a garment, and drafts the sewn parts', async () => {
    const r = await readSketch(
      { images: [png], garmentHint: 'saree with choli', audience: 'women', size: 'M' },
      { provider: new FakeProvider(fakeResponders) },
    );
    const reading = r.designReading!;
    expect(reading.look.symmetry).toBe('asymmetric');
    const saree = reading.elements.find((e) => e.key === 'saree')!;
    expect(saree.kind).toBe('draped_textile');
    expect(saree.engineType).toBeNull();
    expect(saree.measurementsMm['fabric_length']).toBe(5500);
    expect(saree.relations.map((x) => x.target)).toEqual(['petticoat', 'choli']);
    expect(reading.questions[0]!.elementKey).toBe('saree');
    // The choli and the petticoat are drafted; the saree stays in the brief.
    expect(r.classification.garments.map((g) => g.type)).toEqual(['blouse', 'skirt']);
    expect(r.spec.family).toBe('top');
    const brief = briefOf(reading);
    expect(brief.treatments).toEqual({ choli: 'draft', petticoat: 'draft', saree: 'free_form' });
  });

  it('keeps the classic flow for an everyday set', async () => {
    const r = await readSketch(
      { images: [png], garmentHint: 'shirt and shorts set' },
      { provider: new FakeProvider(fakeResponders) },
    );
    expect(r.classification.garments.map((g) => g.type)).toEqual(['shirt', 'shorts']);
    expect(r.designReading!.elements).toHaveLength(2);
  });

  it('is tolerant: unknown kinds, bad keys, dangling relations and parents', () => {
    const r = normalizeReading(
      designReadingSchema.parse({
        look: { label: 'Runway look' },
        elements: [
          { key: 'Cape!', name: 'Cape', kind: 'cape', layer: 3 },
          {
            key: 'gown',
            name: 'Gown',
            kind: 'constructed_garment',
            engineType: 'ball gown',
            relations: [{ kind: 'under', target: 'nothing' }],
            parentKey: 'missing',
          },
          { key: 'gown', name: 'Second', kind: 'structure', engineType: 'dress' },
        ],
      }),
    );
    expect(r.elements.map((e) => e.key)).toEqual(['gown', 'gown_2', 'cape']);
    expect(r.elements[0]!.engineType).toBeNull();
    expect(r.elements[0]!.relations).toEqual([]);
    expect(r.elements[0]!.parentKey).toBeNull();
    expect(r.elements[1]!.engineType).toBeNull();
    expect(r.elements[2]!.kind).toBe('constructed_garment');
    expect(classificationFromReading(r)).toBeNull();
  });

  it('part 3: a draped saree becomes a flat length with drape instructions, kept on redraft', async () => {
    const r = await readSketch(
      { images: [png], garmentHint: 'saree with choli', audience: 'women', size: 'M' },
      { provider: new FakeProvider(fakeResponders) },
    );
    const base = patternDesignState(draftPattern(r.spec), { createdFrom: 'ai' });
    const brief = briefOf(r.designReading!);
    const { state, brief: kept } = withBriefPieces(base, brief);
    const saree = state.patternPieces!.find((p) => p.name === 'Saree')!;
    expect(saree.source).toBe('inferred');
    expect(saree.status).toBe('needs_review');
    expect(saree.seamAllowanceMm).toBe(0);
    const xs = saree.outline.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(5500);
    expect(saree.notes.join(' ')).toMatch(/7 knife pleats/);
    expect(saree.notes.join(' ')).toMatch(/Tucked into Petticoat/);
    expect(kept.pieces?.['saree']).toBe(saree.pieceId);
    const group = state.components.find((c) => c.componentId === saree.componentId)!;
    expect(group.componentType).toBe('set_garment');
    expect(state.patternPieces!.every((p) => p.canvas)).toBe(true);
    // Brief stored on the design: the tech pack and the look use it.
    const withMeta = { ...state, metadata: { brief: JSON.parse(JSON.stringify(kept)) } };
    expect(drapedPieceIds(withMeta).has(saree.pieceId)).toBe(true);
    const tp = techPackBrief(withMeta)!;
    expect(tp.elements.find((e) => e.name === 'Saree')).toMatchObject({
      kind: 'Draped textile',
      treatment: 'Free-form piece',
      size: '550 × 115 cm flat',
    });
    expect(tp.open.length).toBeGreaterThan(0);
    expect(briefLookLines(withMeta)).toMatch(/NOT sewn into a standard garment[\s\S]*Saree/);
    // Tech pack: the brief page; the 5.5 m length is in the cutting list, not the scaled overview.
    const doc = buildDocumentV2(
      {
        state: withMeta,
        header: {
          designName: 'Red saree',
          designDisplayId: 'DSN-1',
          revisionLabel: 'R001',
          revisionId: 'r',
          projectName: 'P',
          generatedAt: '2026-12-01T10:00:00Z',
          provider: 'fake',
        },
        artifacts: new Map(),
        text: null,
        views: [],
        componentImages: {},
      },
      { kind: 'techpack', cuttingLayout: false },
    );
    expect(doc.patterns.pieces.map((p) => p.name)).toContain('Saree');
    const html = documentHtml(
      doc,
      () => null,
      () => null,
    );
    expect(html).toContain('Design intent &amp; construction');
    expect(html).toMatch(/7 knife pleats/);
    // A redraft of the sewn garments keeps the free-form piece.
    const again = draftToState(state, draftPattern(r.spec));
    expect(again.patternPieces.some((p) => p.pieceId === saree.pieceId)).toBe(true);
    expect(again.components.some((c) => c.componentId === saree.componentId)).toBe(true);
  });

  it('part 3: a free-form overlay is traced from its outline and scaled', () => {
    const reading = normalizeReading(
      designReadingSchema.parse({
        look: { label: 'Caped gown' },
        elements: [
          {
            key: 'cape',
            name: 'Cape',
            kind: 'panel_or_overlay',
            measurementsMm: { length: 1200 },
            region: { imageIndex: 0, x: 0.2, y: 0.1, width: 0.3, height: 0.6 },
            outline: [
              { x: 0.5, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
          },
        ],
      }),
    );
    const base = patternDesignState(
      draftPattern({ family: 'dress', audience: 'women', size: 'M' }),
      { createdFrom: 'ai' },
    );
    const { state } = withBriefPieces(base, briefOf(reading));
    const cape = state.patternPieces!.find((p) => p.name === 'Cape')!;
    const ys = cape.outline.map((p) => p.y);
    const xs = cape.outline.map((p) => p.x);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(1200);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(600);
    expect(cape.notes[0]).toMatch(/Free-form piece/);
  });
});
