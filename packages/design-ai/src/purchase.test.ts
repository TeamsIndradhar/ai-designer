import {
  materialChoiceSchema,
  materialSchema,
  patternSpecSchema,
  type GarmentDesignState,
  trimSchema,
} from '@ai-designer/garment-model';
import {
  addPlacement,
  draftPattern,
  metresToBuy,
  patternDesignState,
  trimLength,
} from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { purchaseOrdersHtml, purchasePlan } from './purchase.js';
import { bomBySize } from './techpack-bom.js';
import {
  costing,
  fabricMarkers,
  materialQuantity,
  materialsBom,
  patternBomRows,
  usedMaterials,
} from './techpack-v2.js';

const sizing = { system: 'intl', baseSize: 'M', sizes: ['M', 'L'] } as never;

const material = (id: string, patch: Record<string, unknown>) =>
  materialSchema.parse({ id: `mtl_${id}`, ...patch });

function shirt(choice: Record<string, unknown> = {}): GarmentDesignState {
  const spec = patternSpecSchema.parse({
    family: 'top',
    audience: 'women',
    size: 'M',
    style: { topType: 'shirt', sleeve: 'long', cuff: 'shirt' },
    surface: { main: { base: { color: '#ffffff', materialId: 'mtl_poplin01' }, parts: {} } },
  });
  return {
    ...patternDesignState(draftPattern(spec), { createdFrom: 'ai' }),
    materials: [
      material('poplin01', { type: 'fabric', name: 'Poplin', price: 100, supplier: 'Arvind' }),
      material('button01', {
        type: 'button',
        name: 'Shell button',
        price: 2,
        supplier: 'Buttonco',
      }),
      material('lace0001', { type: 'trim', name: 'Cluny lace', price: 40, supplier: 'Arvind' }),
      material('patch001', { type: 'other', name: 'Crest patch', price: 15 }),
    ],
    materialChoice: materialChoiceSchema.parse({ production: { M: 10 }, ...choice }),
  };
}

const plan = (s: GarmentDesignState) => {
  const layouts = fabricMarkers(s, sizing);
  const bom = materialsBom(s, layouts);
  const rows = [...bom.rows, ...patternBomRows(s, bomBySize(s, sizing))];
  return purchasePlan(s, { sizes: bom.sizes, rows }, costing(s, layouts), {
    numberPrefix: 'DSN-7',
  });
};

const front = (s: GarmentDesignState) => s.patternPieces!.find((p) => p.name === 'Front')!;
const lace = (s: GarmentDesignState, patch: Record<string, unknown> = {}) =>
  trimSchema.parse({
    id: 'tr_lace0001',
    kind: 'lace_edging',
    pieceId: front(s).pieceId,
    edge: 'hem',
    points: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    widthMm: 30,
    color: '#f5f0e6',
    ...patch,
  });

describe('markings made of a material (ADR-133)', () => {
  it('counts the metres of a lace from where it is sewn, once and for every size', () => {
    const plain = shirt();
    const s = { ...plain, trims: [lace(plain, { materialId: 'mtl_lace0001' })] };
    const m = s.materials!.find((x) => x.id === 'mtl_lace0001')!;
    expect(materialQuantity(plain, m)).toEqual({ n: null, source: 'unknown' });
    const q = materialQuantity(s, m);
    expect(q.source).toBe('pattern');
    // The front is drawn as a half: its hem is twice the line, with 5 % to spare.
    expect(q.n).toBe(metresToBuy(trimLength(front(s), s.trims[0]!) * 2));
    expect(q.n).toBeGreaterThan(0.5);
    const layouts = fabricMarkers(s, sizing);
    const row = materialsBom(s, layouts).rows.find((r) => r.materialId === m.id)!;
    expect(row.system![0]).toBe(q.n);
    expect(row.system![1]).toBeGreaterThanOrEqual(q.n!);
    expect(row.placement).toBe('Front — hem');
    // Not a second time as a trim of the pattern, in the bill of materials or in the costing.
    expect(patternBomRows(s, bomBySize(s, sizing)).some((r) => /lace/i.test(r.name))).toBe(false);
    const ct = costing(s, layouts);
    expect(ct.rows.filter((r) => /lace/i.test(r.name))).toHaveLength(1);
    expect(ct.rows.find((r) => r.materialId === m.id)!.cost[0]).toBeCloseTo(q.n! * 40, 2);
  });

  it('a lace without a material, or whose material is gone, keeps its own row', () => {
    const plain = shirt();
    for (const t of [lace(plain), lace(plain, { materialId: 'mtl_deleted1' })]) {
      const s = { ...plain, trims: [t] };
      expect(
        patternBomRows(s, bomBySize(s, sizing)).filter((r) => /lace edging/i.test(r.name)),
      ).toHaveLength(1);
      expect(costing(s, fabricMarkers(s, sizing)).rows.some((r) => r.name === 'Lace edging')).toBe(
        true,
      );
    }
  });

  it('counts patches on every piece cut, and a button given to a material apart', () => {
    const plain = shirt();
    const sleeve = plain.patternPieces!.find((p) => p.name === 'Sleeve')!;
    expect(sleeve.cutQuantity).toBe(2);
    const marked = addPlacement(sleeve, { x: 0, y: 200 }, 50, 50, 'patch');
    const other = material('button02', { type: 'button', name: 'Cuff button' });
    const s: GarmentDesignState = {
      ...plain,
      materials: [...plain.materials!, other],
      patternPieces: plain.patternPieces!.map((p) =>
        p.pieceId === sleeve.pieceId
          ? {
              ...marked,
              markings: [
                ...marked.markings!.map((m) =>
                  m.label === 'patch' ? { ...m, materialId: 'mtl_patch001' } : m,
                ),
                {
                  kind: 'button' as const,
                  points: [{ x: 5, y: 5 }],
                  label: null,
                  materialId: other.id,
                },
              ],
            }
          : p,
      ),
    };
    const of = (id: string) =>
      materialQuantity(
        s,
        s.materials!.find((m) => m.id === id)!,
      );
    const before = materialQuantity(
      plain,
      plain.materials!.find((m) => m.id === 'mtl_button01')!,
    );
    expect(of('mtl_patch001')).toEqual({ n: 2, source: 'pattern' });
    expect(of(other.id)).toEqual({ n: 1, source: 'pattern' });
    expect(of('mtl_button01')).toEqual(before);
    expect(usedMaterials(s).map((m) => m.id)).toContain(other.id);
  });
});

describe('purchase orders (ADR-133)', () => {
  it('one order for everything: the order quantity with its wastage, and the sums', () => {
    const s = shirt({
      order: { wastagePct: 10 },
      purchase: { heads: { all: { discountPct: 10, taxPct: 5, freight: 100 } } },
    });
    const p = plan(s);
    expect(p.orders.map((o) => o.number)).toEqual(['DSN-7-1']);
    const o = p.orders[0]!;
    const fabric = o.lines.find((l) => l.name === 'Poplin')!;
    const one = fabricMarkers(s, sizing).markers[0]!.metres[0]!;
    expect(fabric.qty).toBeGreaterThanOrEqual(one * 11 - 0.01);
    expect(fabric.qty).toBeLessThanOrEqual(one * 11 + 0.11);
    expect(fabric.amount).toBeCloseTo(fabric.qty! * 100, 2);
    const t = o.totals;
    expect(t.discount).toBeCloseTo(t.subtotal * 0.1, 1);
    expect(t.total).toBeCloseTo((t.subtotal * 0.9 + 100) * 1.05, 1);
    // Two suppliers on it: nobody is filled in.
    expect(o.head.supplier).toBeNull();
    expect(t.unpriced).toContain('Cluny lace');
  });

  it('splits by kind, by supplier, or as the person shares it out', () => {
    const titles = (purchase: unknown) => plan(shirt({ purchase })).orders.map((o) => o.title);
    expect(titles({ split: 'type' }).slice(0, 2)).toEqual(['Fabrics', 'Buttons']);
    const bySupplier = plan(shirt({ purchase: { split: 'supplier' } })).orders;
    const arvind = bySupplier.find((o) => o.title === 'Arvind')!;
    expect(arvind.head.supplier).toBe('Arvind');
    expect(arvind.lines.map((l) => l.name)).toEqual(['Poplin', 'Cluny lace']);
    expect(titles({ split: 'own', lines: { mtl_button01: { group: 'Ravi' } } })).toEqual([
      'Order 1',
      'Ravi',
    ]);
  });

  it('a changed quantity or rate, and a line not bought, stay on the purchase order', () => {
    const s = shirt({
      purchase: { lines: { mtl_button01: { qty: 144, rate: 1.5 }, mtl_poplin01: { skip: true } } },
    });
    const o = plan(s).orders[0]!;
    expect(o.lines.find((l) => l.key === 'mtl_button01')).toMatchObject({
      qty: 144,
      listRate: 2,
      amount: 216,
    });
    expect(o.totals.subtotal).toBe(216);
    expect(
      costing(s, fabricMarkers(s, sizing)).rows.find((r) => r.name === 'Shell button')!.rate,
    ).toBe(2);
    const html = purchaseOrdersHtml([o], {
      company: { name: 'Mills & Co <b>' },
      style: { name: 'Shirt', number: 'DSN-7' },
      currency: 'INR',
      garments: 10,
    });
    expect(html).toContain('Shell button');
    expect(html).not.toContain('Poplin');
    expect(html).toContain('Mills &amp; Co &lt;b&gt;');
  });

  it('leaves out what is not chosen yet, until a person ticks it', () => {
    const open = (purchase?: unknown) => {
      const s = { ...shirt({ purchase }), materials: [] };
      return plan(s).orders[0]!.lines.find((l) => l.type === 'fabric')!;
    };
    expect(open()).toMatchObject({ open: true, skipped: true });
    expect(open({ lines: { [open().key]: { skip: false } } }).skipped).toBe(false);
  });

  it('without quantities on order it lists what one garment needs', () => {
    const p = plan(shirt({ production: {} }));
    expect(p.garments).toBe(0);
    expect(p.lines.find((l) => l.name === 'Poplin')!.qty).toBeCloseTo(
      fabricMarkers(shirt(), sizing).markers[0]!.metres[0]!,
      2,
    );
  });
});

describe('references of the production order (ADR-133)', () => {
  it('are never counted, priced or bought', () => {
    const references = [{ id: 'ref_button01', kind: 'button', name: 'Like this', assetIds: ['a'] }];
    const a = plan(shirt());
    const b = plan(shirt({ order: { references } }));
    expect(b.lines).toEqual(a.lines);
  });
});
