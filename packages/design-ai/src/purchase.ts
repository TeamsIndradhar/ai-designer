import {
  DEFAULT_CURRENCY,
  type GarmentDesignState,
  type Material,
  type PurchaseHead,
  type PurchaseSplit,
} from '@ai-designer/garment-model';

import {
  type Costing,
  groupMaterials,
  MATERIAL_GROUP_TITLES,
  type MaterialBomRow,
  productionBom,
} from './techpack-v2.js';

/**
 * Purchase orders (ADR-133): the bill of materials turned into what somebody has to buy. One order
 * for everything, one per kind of material, one per supplier, or shared out by hand. Quantities are
 * those of the production order with its wastage (verified amounts included); a quantity or a rate
 * changed here counts on the purchase order only. Pure.
 */

export interface PurchaseLine {
  /** The row of the bill of materials. */
  key: string;
  materialId: string | null;
  type: Material['type'];
  name: string;
  /** Composition, width, size, colour, remark: what the supplier must match. */
  details: string;
  article: string;
  supplier: string;
  color: string | null;
  pictureAssetId: string | null;
  unit: string;
  /** What the order needs, before anything was changed here (null: not known). */
  needed: number | null;
  qty: number | null;
  /** The material's own price in the order's currency. */
  listRate: number | null;
  rate: number | null;
  amount: number | null;
  skipped: boolean;
  /** Not chosen yet: nothing can be ordered. */
  open: boolean;
  /** Priced in another currency, so its price is not used. */
  foreign: string | null;
}

export interface PurchaseTotals {
  subtotal: number;
  discount: number;
  tax: number;
  freight: number;
  total: number;
  /** Lines without a quantity or a rate, left out of the sums. */
  unpriced: string[];
}

export interface PurchaseOrder {
  key: string;
  title: string;
  /** PO-1, PO-2… unless a number was typed. */
  number: string;
  head: PurchaseHead;
  lines: PurchaseLine[];
  totals: PurchaseTotals;
}

export interface PurchasePlan {
  currency: string;
  /** Garments on the production order; 0: the quantities are for one garment. */
  garments: number;
  wastagePct: number;
  orders: PurchaseOrder[];
  /** Every line, also the ones left out. */
  lines: PurchaseLine[];
}

export const PURCHASE_SPLIT_LABELS: Record<PurchaseSplit, string> = {
  all: 'One order for everything',
  type: 'One per kind of material',
  supplier: 'One per supplier',
  own: 'My own split',
};

/** The order a line goes on when nobody put it on one. */
export const DEFAULT_PURCHASE_GROUP = 'Order 1';

const round2 = (n: number) => Math.round(n * 100) / 100;

const parse = (text: string | undefined): number | null => {
  const m = /^([\d.]+)/.exec((text ?? '').trim());
  return m ? Number(m[1]) : null;
};

export function purchasePlan(
  state: GarmentDesignState,
  bom: { sizes: string[]; rows: MaterialBomRow[] },
  cost: Costing,
  opts: { numberPrefix?: string } = {},
): PurchasePlan {
  const saved = state.materialChoice?.purchase ?? null;
  const split = saved?.split ?? 'all';
  const currency = cost.currency ?? DEFAULT_CURRENCY;
  const order = productionBom(state, bom);
  const mats = new Map((state.materials ?? []).map((m) => [m.id, m]));
  const base = Math.max(0, bom.sizes.indexOf(cost.baseSize ?? ''));
  const lines = bom.rows.flatMap((r, i): PurchaseLine[] => {
    // Cut from the garment's own fabric: nothing to buy.
    if (!r.key) return [];
    const m = r.materialId ? (mats.get(r.materialId) ?? null) : null;
    const buy = order.rows[i]!;
    const priced = cost.rows.find((c) => c.key === r.key);
    const own = saved?.lines[r.key];
    const needed = order.garments ? buy.toBuy : parse(r.perSize[base]);
    const listRate = priced?.rate ?? null;
    const qty = own?.qty ?? needed;
    const rate = own?.rate ?? listRate;
    return [
      {
        key: r.key,
        materialId: r.materialId,
        type: r.type,
        name: r.name,
        details: [r.buyNotes ?? r.notes, r.remark].filter(Boolean).join(' · '),
        article: m?.article ?? '',
        supplier: m ? (m.supplier ?? '') : r.supplier,
        color: m?.color ?? null,
        pictureAssetId: r.pictureAssetId,
        unit: r.unit ?? buy.unit,
        needed,
        qty,
        listRate,
        rate,
        amount: qty !== null && rate !== null ? round2(qty * rate) : null,
        // What is not chosen yet cannot be ordered, unless a person ticks it.
        skipped: own?.skip ?? r.status === 'to_be_specified',
        open: r.status === 'to_be_specified',
        foreign: m?.currency && m.price !== null && m.currency !== currency ? m.currency : null,
      },
    ];
  });
  const groupOf = (l: PurchaseLine): { key: string; title: string } => {
    if (split === 'type') return { key: `type:${l.type}`, title: MATERIAL_GROUP_TITLES[l.type] };
    if (split === 'supplier')
      return l.supplier.trim()
        ? { key: `supplier:${l.supplier.trim().toLowerCase()}`, title: l.supplier.trim() }
        : { key: 'supplier:', title: 'No supplier yet' };
    if (split === 'own') {
      const name = saved?.lines[l.key]?.group?.trim() || DEFAULT_PURCHASE_GROUP;
      return { key: `own:${name.toLowerCase()}`, title: name };
    }
    return { key: 'all', title: 'All materials' };
  };
  const groups = new Map<string, { title: string; lines: PurchaseLine[] }>();
  for (const l of groupMaterials(lines)) {
    const g = groupOf(l);
    const at = groups.get(g.key) ?? { title: g.title, lines: [] };
    at.lines.push(l);
    groups.set(g.key, at);
  }
  const prefix = opts.numberPrefix?.trim() || 'PO';
  const orders = [...groups].map(([key, g], i): PurchaseOrder => {
    const head = saved?.heads[key] ?? {};
    // Every line from the same supplier: that is who the order goes to.
    const suppliers = [...new Set(g.lines.map((l) => l.supplier.trim()).filter(Boolean))];
    return {
      key,
      title: g.title,
      number: head.number?.trim() || `${prefix}-${i + 1}`,
      head: {
        ...head,
        supplier: head.supplier ?? (suppliers.length === 1 ? suppliers[0]! : null),
      },
      lines: g.lines,
      totals: purchaseTotals(g.lines, head),
    };
  });
  return { currency, garments: order.garments, wastagePct: order.wastagePct, orders, lines };
}

/** Discount comes off the goods, tax is on goods and freight. */
export function purchaseTotals(
  lines: readonly PurchaseLine[],
  head: Pick<PurchaseHead, 'discountPct' | 'taxPct' | 'freight'>,
): PurchaseTotals {
  const bought = lines.filter((l) => !l.skipped);
  const subtotal = round2(bought.reduce((a, l) => a + (l.amount ?? 0), 0));
  const discount = round2((subtotal * (head.discountPct ?? 0)) / 100);
  const freight = head.freight ?? 0;
  const tax = round2(((subtotal - discount + freight) * (head.taxPct ?? 0)) / 100);
  return {
    subtotal,
    discount,
    tax,
    freight,
    total: round2(subtotal - discount + freight + tax),
    unpriced: bought.filter((l) => l.amount === null).map((l) => l.name),
  };
}

// ── print ───────────────────────────────────────────────────────────────────

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const amount = (n: number | null, unit: string) =>
  n === null ? '' : `${unit === 'm' ? n.toFixed(2) : String(round2(n))} ${unit}`;

export interface PurchasePrint {
  company: { name: string; logoUrl?: string | null };
  style: { name: string; number: string };
  billTo?: string | null;
  shipTo?: string | null;
  taxId?: string | null;
  /** The production order it buys for. */
  productionOrderNo?: string | null;
  currency: string;
  garments: number;
  /** Picture of a material, by asset id. */
  imageUrl?: (assetId: string) => string;
}

const CSS = `
@page{size:A4;margin:14mm 12mm}
*{box-sizing:border-box}
body{margin:0;font:10pt/1.4 system-ui,'Segoe UI',Arial,sans-serif;color:#111827}
.po{page-break-after:always}.po:last-child{page-break-after:auto}
header{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #1e3a5f;padding-bottom:8px}
header img{max-height:44px;max-width:180px}
h1{font-size:16pt;margin:0;color:#1e3a5f}
.num{text-align:right}.num b{display:block;font-size:12pt}
.boxes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}
.box{border:1px solid #cbd5e1;border-radius:4px;padding:7px 9px;min-height:60px;white-space:pre-line}
.box h2{font-size:8.5pt;margin:0 0 3px;color:#475569}
.facts{display:flex;flex-wrap:wrap;gap:4px 20px;margin-bottom:10px}.facts span b{font-weight:600}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
th{background:#1e3a5f;color:#fff;font-size:8.5pt;text-align:left;padding:6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
td{border-bottom:1px solid #e2e8f0;padding:6px;vertical-align:top}
tr{page-break-inside:avoid}
.r{text-align:right;white-space:nowrap}
.pic{width:34px;height:34px;object-fit:cover;border:1px solid #cbd5e1;border-radius:3px}
.sub{color:#475569;font-size:8.5pt}
.sum{margin:8px 0 0 auto;width:auto;min-width:240px}.sum td{border:0;padding:2px 6px}
.sum tr.t td{border-top:1.5px solid #1e3a5f;font-weight:700;font-size:11pt;padding-top:5px}
.notes{margin-top:10px;white-space:pre-line}
.sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:44px;page-break-inside:avoid}
.sign div{border-top:1px solid #64748b;padding-top:4px;font-size:8.5pt;color:#475569}
`;

/** The purchase orders as a printable page, one after the other. Lines not bought are left out. */
export function purchaseOrdersHtml(orders: readonly PurchaseOrder[], p: PurchasePrint): string {
  const money = (n: number | null) =>
    n === null
      ? ''
      : n.toLocaleString(p.currency === 'INR' ? 'en-IN' : 'en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
  const one = (o: PurchaseOrder) => {
    const h = o.head;
    const lines = o.lines.filter((l) => !l.skipped);
    const supplier = [
      h.supplier,
      h.supplierContact,
      h.supplierAddress,
      h.supplierPhone,
      h.supplierEmail,
      h.supplierTaxId ? `Tax no. ${h.supplierTaxId}` : null,
    ].filter(Boolean);
    const buyer = [p.company.name, p.billTo, p.taxId ? `Tax no. ${p.taxId}` : null].filter(Boolean);
    const facts: [string, string | null | undefined][] = [
      ['Style', [p.style.number, p.style.name].filter(Boolean).join(' · ')],
      ['Production order', p.productionOrderNo],
      ['Garments', p.garments ? String(p.garments) : null],
      ['Bought by', h.buyer],
      ['Payment', h.paymentTerms],
      ['Delivery', h.deliveryTerms],
    ];
    const t = o.totals;
    const sum = (label: string, n: number, cls = '') =>
      `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(label)}</td><td class="r">${money(n)}</td></tr>`;
    return `<section class="po">
<header><div>${p.company.logoUrl ? `<img src="${esc(p.company.logoUrl)}" alt=""/>` : `<strong>${esc(p.company.name)}</strong>`}</div>
<div class="num"><h1>Purchase order</h1><b>${esc(o.number)}</b>${h.date ? `Date: ${esc(day(h.date))}<br/>` : ''}${h.requiredBy ? `Required by: ${esc(day(h.requiredBy))}` : ''}</div></header>
<div class="boxes"><div class="box"><h2>Supplier</h2>${supplier.map(esc).join('\n')}</div>
<div class="box"><h2>Bill to</h2>${buyer.map(esc).join('\n')}${p.shipTo ? `\n\n<h2>Ship to</h2>${esc(p.shipTo)}` : ''}</div></div>
<div class="facts">${facts
      .filter(([, v]) => v)
      .map(([k, v]) => `<span><b>${esc(k)}:</b> ${esc(v)}</span>`)
      .join('')}</div>
<table><thead><tr><th>#</th><th></th><th>Material</th><th>Article no.</th><th class="r">Quantity</th><th class="r">Rate (${esc(p.currency)})</th><th class="r">Amount (${esc(p.currency)})</th></tr></thead>
<tbody>${lines
      .map(
        (l, i) =>
          `<tr><td>${i + 1}</td><td>${l.pictureAssetId && p.imageUrl ? `<img class="pic" src="${esc(p.imageUrl(l.pictureAssetId))}" alt=""/>` : ''}</td><td><strong>${esc(l.name)}</strong>${l.details ? `<div class="sub">${esc(l.details)}</div>` : ''}</td><td>${esc(l.article)}</td><td class="r">${esc(amount(l.qty, l.unit))}</td><td class="r">${money(l.rate)}</td><td class="r">${money(l.amount)}</td></tr>`,
      )
      .join('')}</tbody></table>
<table class="sum"><tbody>${sum('Subtotal', t.subtotal)}${t.discount ? sum(`Discount (${h.discountPct} %)`, -t.discount) : ''}${t.freight ? sum('Freight', t.freight) : ''}${t.tax ? sum(`Tax (${h.taxPct} %)`, t.tax) : ''}${sum(`Total ${p.currency}`, t.total, 't')}</tbody></table>
${t.unpriced.length ? `<p class="sub">Not in the total, no quantity or rate: ${esc(t.unpriced.join(', '))}.</p>` : ''}
${h.notes ? `<div class="notes"><strong>Notes</strong>\n${esc(h.notes)}</div>` : ''}
<div class="sign"><div>For ${esc(p.company.name)}</div><div>Accepted by the supplier</div></div>
</section>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${esc(orders.length === 1 ? `Purchase order ${orders[0]!.number}` : 'Purchase orders')}</title><style>${CSS}</style></head><body>${orders
    .filter((o) => o.lines.some((l) => !l.skipped))
    .map(one)
    .join('\n')}</body></html>`;
}
