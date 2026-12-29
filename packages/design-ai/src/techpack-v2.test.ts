import {
  materialChoiceSchema,
  materialSchema,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, withSurface } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import {
  bodyMeasurementsHtml,
  comparisonRows,
  documentHtml,
  sizeChartRows,
} from './techpack-html-v2.js';
import {
  buildDocumentV2,
  chosenSizes,
  costing,
  fabricMarkers,
  materialQuantity,
  neededMaterials,
  usedMaterials,
  verifiedQuantities,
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
    // ADR-126: no fabric and no revision on the first page.
    const facts = doc.cover!.facts.map((f) => f.label);
    expect(facts).not.toContain('Fabric');
    expect(facts).not.toContain('Revision');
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
    // Cover, size chart, BOM and costing (single piece + production), patterns (≤ 2), cutting list, layouts.
    const pages = (html.match(/<section/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(6);
    expect(pages).toBeLessThanOrEqual(10);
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

  it('compares body and pattern under every size (ADR-131)', () => {
    const rows = comparisonRows({
      standard: 'EU',
      baseSize: 'M',
      sizes: ['M', 'L'],
      pom: [
        { label: 'Bust / chest (finished)', values: [1040, 1080] },
        { label: 'Centre back length', values: [700, 710] },
      ],
      body: [{ label: 'Bust / chest', values: [920, 960] }],
      notes: [],
    });
    expect(rows).toEqual([
      { label: 'Bust / chest', body: [920, 960], pattern: [1040, 1080], measured: false },
      { label: 'Centre back length', body: [null, null], pattern: [700, 710], measured: true },
    ]);
  });

  it('shows a garment value only where the pieces have one (ADR-131)', () => {
    const doc = buildDocumentV2(
      { ...input(shirt()), sizing: { system: 'intl', baseSize: 'M', sizes: ['M', 'L'] } as never },
      { kind: 'techpack', bodyMeasurements: true },
    );
    const rows = new Map(comparisonRows(doc.sizing!).map((r) => [r.label, r]));
    const sleeve = rows.get('Sleeve length (cap to hem)')!;
    // The sleeve as drawn, not the arm's own length repeated.
    expect(rows.get('Arm length (shoulder to wrist)')).toMatchObject({
      pattern: sleeve.pattern,
      measured: true,
    });
    expect(rows.get('Bust / chest')!.pattern[0]).toBeGreaterThan(
      rows.get('Bust / chest')!.body[0]!,
    );
    expect(rows.get('Neck')!.pattern[0]).toBeGreaterThan(300);
    expect(rows.get('Nape to waist')!.pattern).toEqual([null, null]);
  });

  it('uses a verified quantity in the BoM, the order, the costing and the tech pack (ADR-131)', () => {
    const s = shirt();
    const fabric = s.materials.find((m) => m.name === 'Striped poplin')!;
    const sizing = { system: 'intl', baseSize: 'M', sizes: ['S', 'M', 'L'] } as never;
    const make = (bom?: unknown) =>
      buildDocumentV2(
        {
          ...input({
            ...s,
            materials: s.materials.map((m) => (m === fabric ? { ...m, price: 100 } : m)),
            materialChoice: materialChoiceSchema.parse({ production: { M: 10 }, bom }),
          }),
          sizing,
        },
        { kind: 'techpack' },
      );
    const row = (d: ReturnType<typeof make>) =>
      d.materialsBom!.rows.find((r) => r.materialId === fabric.id)!;
    const before = make();
    expect(row(before).verified).toBeUndefined();
    const system = row(before).system as number[];
    const m = system[1]!;
    const after = make({
      columnName: 'Master Ji',
      verifiedBy: 'Ramesh',
      rows: { [fabric.id]: { perSize: { M: m * 2 }, note: 'Pre-shrunk' } },
    });
    // The system's own figures stay beside it; the other sizes keep their proportion.
    expect(row(after).system).toEqual(system);
    expect(row(after).perSize[1]).toBe(`${(m * 2).toFixed(2)} m`);
    expect(Number.parseFloat(row(after).perSize[2]!)).toBeCloseTo(system[2]! * 2, 1);
    expect(after.productionBom!.rows.find((r) => r.name === fabric.name)!.needed).toBeCloseTo(
      m * 20,
      1,
    );
    expect(after.costing!.rows.find((r) => r.materialId === fabric.id)!.cost[1]).toBeCloseTo(
      m * 200,
      1,
    );
    // The patterns are not touched.
    expect(after.patterns).toEqual(before.patterns);
    const html = documentHtml(
      after,
      () => null,
      () => null,
    );
    for (const text of ['System generated', 'Master Ji', 'Verified by Ramesh', 'Pre-shrunk'])
      expect(html).toContain(text);
    expect(
      documentHtml(
        before,
        () => null,
        () => null,
      ),
    ).not.toContain('System generated');
  });

  it('a size with its own verified amount keeps it; counted things repeat (ADR-131)', () => {
    const st = {
      ...shirt(),
      materialChoice: materialChoiceSchema.parse({
        bom: {
          rows: { a: { perSize: { M: 3.5, L: 4 } }, b: { perSize: { M: 8 } }, c: { perSize: {} } },
        },
      }),
    };
    const sizes = ['S', 'M', 'L'];
    expect(verifiedQuantities(st, 'a', sizes, 'm', [2.7, 3, 3.3])).toEqual([3.15, 3.5, 4]);
    expect(verifiedQuantities(st, 'b', sizes, 'pc', [6, 6, 7])).toEqual([8, 8, 8]);
    expect(verifiedQuantities(st, 'c', sizes, 'm', [1, 1, 1])).toBeNull();
    expect(verifiedQuantities(st, 'none', sizes, 'm', [1, 1, 1])).toBeNull();
  });

  it('lists the same kind of material together, each kind under its heading (ADR-129)', () => {
    const s = shirt();
    const button = s.materials.find((m) => m.type === 'button')!;
    const label = s.materials.find((m) => m.type === 'label')!;
    // Added in a mixed order: label, button, second button (put on the front), the rest.
    const st = {
      ...s,
      materials: [
        label,
        button,
        { ...button, id: 'mtl_secondbutton', name: 'Cuff button', parts: ['main:front'] },
        ...s.materials.filter((m) => m !== label && m !== button),
      ],
    };
    const doc = buildDocumentV2(input(st), { kind: 'techpack' });
    const kinds = (rows: readonly { type: string }[]) =>
      rows.map((r) => r.type).filter((t, i, all) => t !== all[i - 1]);
    for (const rows of [doc.materialsBom!.rows, doc.productionBom!.rows, doc.costing!.rows]) {
      expect(kinds(rows)).toEqual([...new Set(kinds(rows))]);
      expect(kinds(rows)[0]).toBe('fabric');
    }
    const names = doc.materialsBom!.rows.map((r) => r.name);
    expect(names.indexOf('Cuff button')).toBe(names.indexOf(button.name) + 1);
    const html = documentHtml(
      doc,
      () => null,
      () => null,
    );
    const single = html.slice(html.indexOf('data-bom="single"'));
    expect(single.slice(0, single.indexOf('</table>')).match(/data-group="button"/g)).toHaveLength(
      1,
    );
  });

  it('the tech pack sizes: chosen ones win over the ordered ones, the base always (ADR-129)', () => {
    const all = ['XS', 'S', 'M', 'L', 'XL'];
    const production = { S: 0, XL: 4, L: 2 };
    expect(chosenSizes({ techpackSizes: ['L', 'S'], production }, all, 'M')).toEqual([
      'S',
      'M',
      'L',
    ]);
    expect(chosenSizes({ techpackSizes: null, production }, all, 'M')).toEqual(['M', 'L', 'XL']);
    expect(chosenSizes({ techpackSizes: [], production }, all, 'M')).toEqual(['M']);
    expect(chosenSizes(null, all, 'M')).toEqual(['M']);
  });

  it('splits materials and costing into one garment and the production order (ADR-126)', () => {
    const s = shirt();
    const st = {
      ...s,
      materials: s.materials.map((m) =>
        m.type === 'fabric'
          ? { ...m, price: 100, currency: null }
          : m.type === 'button'
            ? { ...m, price: 2, currency: 'INR' }
            : m,
      ),
      materialChoice: materialChoiceSchema.parse({
        production: { M: 10, L: 20, XXL: 5 },
        order: {
          orderNo: 'PO-7',
          deliveryDate: '2027-01-15',
          cutting: 20,
          stitching: 80,
          wastagePct: 10,
          overheadPct: 5,
          marginPct: 20,
        },
      }),
    };
    const doc = buildDocumentV2(
      {
        ...input(st),
        sizing: { system: 'intl', baseSize: 'M', sizes: ['M', 'L'] } as never,
      },
      { kind: 'techpack', bodyMeasurements: true },
    );
    const buy = doc.productionBom!;
    expect(buy.garments).toBe(30);
    // Only the sizes of the tech pack (ADR-129): the XXL on order is not mentioned.
    expect(buy.notCounted).toEqual([]);
    expect(buy.sizes).toEqual(['M', 'L']);
    expect(doc.costing!.production).toEqual([10, 20]);
    expect(JSON.stringify(doc.materialsBom) + JSON.stringify(buy)).not.toContain('XXL');
    const one = doc.materialsBom!.rows.find((r) => r.name === 'Striped poplin')!;
    const all = buy.rows.find((r) => r.name === 'Striped poplin')!;
    const [m, l] = one.perSize.map((q) => Number.parseFloat(q));
    expect(all.needed).toBeCloseTo(m! * 10 + l! * 20, 1);
    expect(all.toBuy).toBeGreaterThanOrEqual(all.needed! * 1.1 - 0.01);
    expect(all.toBuy! - all.needed! * 1.1).toBeLessThan(0.11);
    const buttons = Number(
      doc.materialsBom!.rows.find((r) => r.name === 'Shell 11 mm')!.perSize[0],
    );
    expect(buy.rows.find((r) => r.name === 'Shell 11 mm')!.needed).toBe(buttons * 30);

    const ct = doc.costing!;
    expect(ct.currency).toBe('INR');
    const b = ct.breakdown![0]!;
    const near = (x: number) => Math.round(x * 100) / 100;
    expect(b.making).toBe(100);
    expect(b.wastage).toBe(near(b.materials * 0.1));
    expect(b.cost).toBeCloseTo((b.materials + b.wastage + 100) * 1.05, 1);
    expect(b.price).toBeCloseTo(b.cost * 1.2, 1);
    expect(ct.total).toBeCloseTo(ct.unitCost[0]! * 10 + ct.unitCost[1]! * 20, 1);

    const html = documentHtml(
      doc,
      () => null,
      () => null,
    );
    for (const text of [
      'Bill of materials (BoM) — single piece',
      'Bill of materials (BoM) — production',
      'Costing — single piece',
      'Costing — production',
      'Body and pattern measurements —',
      'PO-7',
      '15 January 2027',
    ])
      expect(html).toContain(text);
  });

  it('counts typed quantities and named costs (ADR-128)', () => {
    const s = shirt();
    const button = s.materials.find((m) => m.type === 'button')!;
    const marks = materialQuantity(s, button);
    expect(marks.source).toBe('pattern');
    const parts = ['main:front', 'main:sleeve'];
    // Per part, then a typed total over it.
    const perPart = { ...button, parts, partQuantities: { 'main:front': 7, 'main:sleeve': 4 } };
    expect(materialQuantity(s, perPart)).toEqual({ n: 11, source: 'entered' });
    expect(materialQuantity(s, { ...perPart, quantity: 9 }).n).toBe(9);
    // Another button on a part is counted beside the closure.
    const spare = { ...button, id: 'mtl_spare000001', name: 'Spare button', quantity: 2, price: 5 };
    const thread = {
      ...button,
      id: 'mtl_thread00001',
      type: 'thread' as const,
      name: 'Thread',
      quantity: 0.5,
      price: 40,
      currency: 'INR',
    };
    const st = {
      ...s,
      materials: [
        ...s.materials.map((m) =>
          m.id === button.id ? { ...perPart, price: 2, currency: 'INR' } : { ...m, price: null },
        ),
        { ...spare, currency: 'INR' },
        thread,
      ],
      materialChoice: materialChoiceSchema.parse({
        buttons: button.id,
        production: { M: 10 },
        order: { stitching: 50, extra: [{ name: 'Embroidery', amount: 30 }] },
      }),
    };
    const layouts = fabricMarkers(st, null);
    const ct = costing(st, layouts);
    const b = ct.breakdown![0]!;
    expect(b.materials).toBe(11 * 2 + 2 * 5 + 0.5 * 40);
    expect(b.making).toBe(80);
    expect(ct.making).toContainEqual({ label: 'Embroidery', amount: 30 });
    expect(ct.total).toBe((52 + 80) * 10);
    const doc = buildDocumentV2(input(st), { kind: 'techpack', sewingInstructions: true });
    const row = doc.productionBom!.rows.find((r) => r.name === button.name)!;
    expect(row.needed).toBe(110);
    const html = documentHtml(
      doc,
      () => null,
      () => null,
    );
    expect(html).toContain('Embroidery');
    expect(html).toContain('Front (7), Sleeve (4)');
    expect(html).toContain('data-sewing');
    const plain = buildDocumentV2(input(st), { kind: 'techpack', withCosting: false });
    expect(
      documentHtml(
        plain,
        () => null,
        () => null,
      ),
    ).not.toContain('Embroidery');
  });
});
