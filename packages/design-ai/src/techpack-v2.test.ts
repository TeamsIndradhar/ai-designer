import { materialSchema, patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, withSurface } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { bodyMeasurementsHtml, documentHtml, sizeChartRows } from './techpack-html-v2.js';
import {
  buildDocumentV2,
  costing,
  fabricMarkers,
  neededMaterials,
  usedMaterials,
} from './techpack-v2.js';

const header = {
  designName: 'Oxford shirt',
  designDisplayId: 'DSN-7',
  revisionLabel: 'R002',
  revisionId: 'r',
  projectName: 'Spring',
  generatedAt: '2026-11-23T10:00:00Z',
  provider: 'fake',
};

/** A women's shirt with a striped body and plain cuffs (R5 materials), buttons marked. */
function shirt() {
  const spec = patternSpecSchema.parse({
    family: 'top',
    audience: 'women',
    size: 'M',
    style: { topType: 'shirt', sleeve: 'long', cuff: 'shirt' },
  });
  const s = patternDesignState(draftPattern(spec), { createdFrom: 'ai' });
  const striped = materialSchema.parse({
    id: 'mtl_str123def456',
    type: 'fabric',
    name: 'Striped poplin',
    assetIds: ['asset-stripes'],
    widthCm: 145,
    composition: '100% cotton',
  });
  const plain = materialSchema.parse({
    id: 'mtl_pln123def456',
    type: 'fabric',
    name: 'Plain white',
    widthCm: 150,
  });
  const button = materialSchema.parse({
    id: 'mtl_btn123def456',
    type: 'button',
    name: 'Shell 11 mm',
  });
  const label = materialSchema.parse({ id: 'mtl_lbl123def456', type: 'label', name: 'Main label' });
  let next = withSurface(s.patternSpec!, 'main', null, {
    materialId: striped.id,
    fabricName: striped.name,
  });
  next = withSurface(next, 'main', 'cuff', { materialId: plain.id, fabricName: plain.name });
  const front = s.patternPieces!.findIndex((p) => p.name === 'Front');
  const pieces = s.patternPieces!.map((p, i) =>
    i === front
      ? {
          ...p,
          markings: [
            ...(p.markings ?? []),
            { kind: 'button' as const, points: [{ x: 10, y: 50 }], label: null },
            { kind: 'button' as const, points: [{ x: 10, y: 150 }], label: null },
          ],
        }
      : p,
  );
  return {
    ...s,
    patternSpec: next,
    patternPieces: pieces,
    materials: [striped, plain, button, label],
  };
}

describe('build-only tech pack (R7)', () => {
  it('lists what the garment still needs (labels), and lays out each fabric on its own', () => {
    const s = shirt();
    const need = neededMaterials(s);
    expect(need.find((n) => n.key === 'main_fabric')?.found).toBe(true);
    expect(need.find((n) => n.key === 'buttons')?.found).toBe(true);
    expect(need.find((n) => n.key === 'main_label')?.found).toBe(true);
    expect(need.find((n) => n.key === 'care_label')?.found).toBe(false);
    const fm = fabricMarkers(s, { system: 'eu', baseSize: 'M', sizes: ['S', 'M', 'L'] } as never);
    expect(fm.markers.map((m) => m.name)).toEqual(['Striped poplin', 'Plain white']);
    const cuffs = fm.markers[1]!;
    expect(cuffs.fabricWidthMm).toBe(1500);
    expect(cuffs.metres.every((x) => x !== null && x > 0)).toBe(true);
  });

  it('cover with the look, garment size chart, BOM with pictures, patterns, layouts per fabric', () => {
    const s = shirt();
    const doc = buildDocumentV2(
      {
        state: s,
        header,
        artifacts: new Map(),
        text: null,
        views: [],
        componentImages: {},
      },
      {
        kind: 'techpack',
        toBeSpecified: ['care_label'],
        look: { assetId: 'look-front', title: 'LOOK-1' },
        designerName: 'Dana',
      },
    );
    expect(doc.layout).toBe(2);
    expect(doc.cover?.facts.find((f) => f.label === 'Fabric')?.value).toBe(
      'Striped poplin, Plain white',
    );
    const care = doc.materialsBom!.rows.find((r) => r.name === 'Care label')!;
    expect(care.status).toBe('to_be_specified');
    const striped = doc.materialsBom!.rows.find((r) => r.name === 'Striped poplin')!;
    expect(striped.pictureAssetId).toBe('asset-stripes');
    expect(striped.perSize[0]).toMatch(/^\d+\.\d\d m$/);
    expect(
      Number(doc.materialsBom!.rows.find((r) => r.name === 'Shell 11 mm')!.perSize[0]),
    ).toBeGreaterThanOrEqual(2);
    expect(doc.patterns.pieces.find((p) => /cuff/i.test(p.name))?.fabric).toBe('Plain white');
    const src = (id: string) => `data:image/png;base64,${id}`;
    const html = documentHtml(doc, () => null, src);
    expect(html).toContain('data-cover="look"');
    expect(html).toContain('src="data:image/png;base64,look-front"');
    expect(html).toContain('Measurement (cm)');
    expect(html).not.toContain('Construction');
    expect(html).not.toContain('Open items');
    expect(html).toContain('To be specified');
    expect(html).toContain('Cutting layout — Striped poplin');
    expect(html).toContain('Cutting layout — Plain white');
    // 6–8 pages: cover, size chart, BOM, costing, patterns (≤ 2), cutting list, layouts per fabric.
    const pages = (html.match(/<section/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(6);
    expect(pages).toBeLessThanOrEqual(8);
  });

  it('body measurements and garment details are their own documents', () => {
    const s = shirt();
    const input = {
      state: s,
      header,
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
    };
    const body = buildDocumentV2(input, { kind: 'body' });
    expect(bodyMeasurementsHtml(body)).toContain('Body (cm)');
    const details = buildDocumentV2(input, { kind: 'details' });
    const html = documentHtml(
      details,
      () => null,
      () => null,
    );
    expect(html).toContain('Construction order');
    expect(html).toContain('Quality points');
  });
});

describe('tech pack refinements (owner request S6)', () => {
  const input = (s: ReturnType<typeof shirt>) => ({
    state: s,
    header,
    artifacts: new Map(),
    text: null,
    views: [],
    componentImages: {},
    sizing: { system: 'eu', baseSize: 'M', sizes: ['M', 'L'] } as never,
  });

  it('lists only the materials the garment uses', () => {
    const s = shirt();
    const spare = materialSchema.parse({
      id: 'mtl_spr123def456',
      type: 'fabric',
      name: 'Unused denim',
    });
    const spareBtn = materialSchema.parse({ id: 'mtl_spb123def456', type: 'button', name: 'Horn' });
    const st = {
      ...s,
      materials: [...s.materials, spare, spareBtn],
      materialChoice: {
        model: null,
        buttons: 'mtl_btn123def456',
        zip: null,
        zipLengthCm: null,
        notes: null,
        production: {},
      },
    };
    const names = usedMaterials(st).map((m) => m.name);
    expect(names).toEqual(['Striped poplin', 'Plain white', 'Shell 11 mm', 'Main label']);
    const doc = buildDocumentV2(input(st), { kind: 'techpack' });
    expect(doc.materialsBom!.rows.map((r) => r.name)).not.toContain('Unused denim');
    expect(doc.materialsBom!.rows.map((r) => r.name)).not.toContain('Horn');
  });

  it('costs each garment per size and the production from the configuration', () => {
    const s = shirt();
    const priced = s.materials.map((m) =>
      m.type === 'fabric'
        ? { ...m, price: 8, currency: 'EUR' }
        : m.type === 'button'
          ? { ...m, price: 0.25, currency: 'EUR' }
          : m,
    );
    const st = {
      ...s,
      materials: priced,
      materialChoice: {
        model: null,
        buttons: null,
        zip: null,
        zipLengthCm: null,
        notes: 'Wash at 30 °C.',
        production: { M: 200, L: 300 },
      },
    };
    const layouts = fabricMarkers(st, { system: 'eu', baseSize: 'M', sizes: ['M', 'L'] } as never);
    const c = costing(st, layouts);
    expect(c.currency).toBe('EUR');
    expect(c.sizes).toEqual(['M', 'L']);
    expect(c.production).toEqual([200, 300]);
    const fabric = c.rows.find((r) => r.name === 'Striped poplin')!;
    expect(fabric.cost[0]).toBeCloseTo(fabric.qty[0]! * 8, 2);
    expect(c.unitCost.every((u) => u !== null && u > 0)).toBe(true);
    expect(c.total).toBeCloseTo(c.unitCost[0]! * 200 + c.unitCost[1]! * 300, 1);
    expect(c.noRate).toEqual(['Main label']);
    const doc = buildDocumentV2(input(st), {
      kind: 'techpack',
      company: { name: 'Indradhar Studio', logoAssetId: 'logo-1' },
    });
    const html = documentHtml(
      doc,
      () => null,
      (id) => `data:image/png;base64,${id}`,
    );
    expect(html).toContain('data-company');
    expect(html).toContain('Indradhar Studio');
    expect(html).toContain('src="data:image/png;base64,logo-1"');
    expect(html).toContain('Wash at 30 °C.');
    expect(html).toContain('Total production cost: EUR');
    expect(html).not.toContain('Supplier');
    // The size chart starts after the cover (its own page).
    expect(html.indexOf('Size chart')).toBeGreaterThan(html.indexOf('class="cover2"'));
  });

  it('size chart rows: every body measurement, garment per size, base body last', () => {
    const rows = sizeChartRows({
      standard: 'EU',
      baseSize: 'M',
      sizes: ['M', 'L'],
      pom: [
        { label: 'Bust / chest (finished)', values: [1040, 1080] },
        { label: 'Centre back length', values: [700, 710] },
      ],
      body: [
        { label: 'Height', values: [1680, 1700] },
        { label: 'Bust / chest', values: [920, 960] },
      ],
      notes: [],
    });
    expect(rows).toEqual([
      { label: 'Height', garment: [null, null], body: 1680 },
      { label: 'Bust / chest', garment: [1040, 1080], body: 920 },
      { label: 'Centre back length', garment: [700, 710], body: null },
    ]);
  });
});
