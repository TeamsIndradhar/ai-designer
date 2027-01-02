import type { Material } from '@ai-designer/garment-model';

import { TECHPACK_CSS, techPackHtml } from './techpack-html.js';
import type { SizeChartSection } from './techpack-sizes.js';
import {
  amountText,
  type Costing,
  groupMaterials,
  MATERIAL_GROUP_TITLES,
  tolerance,
} from './techpack-v2.js';
import type { TechPackDocument, TechPackImage } from './techpack.js';

/**
 * The build-only documents (owner request R7, ADR-098), printed to A4 PDF by the worker:
 * - **tech pack** — cover (facts + the look, large), size chart (garment points of measure with
 *   tolerances, no body measurements), bill of materials with pictures, patterns (≤ 2 pages) with
 *   the cutting list, one cutting layout per fabric;
 * - **body measurements** — the body measurements of the chosen sizes;
 * - **garment details & sewing instructions** — construction order, stitching, finishing, quality
 *   and care.
 * `assetSrc` turns a stored asset id into a data URI.
 */

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const cm = (mm: number | null | undefined) =>
  mm === null || mm === undefined ? '—' : (mm / 10).toFixed(1);

/** Table rows by kind of material, each kind under its own heading (ADR-129). */
const groupedRows = <T extends { type: Material['type'] }>(
  rows: readonly T[],
  columns: number,
  row: (r: T) => string,
): string => {
  let last: string | null = null;
  return groupMaterials(rows)
    .map((r) => {
      const head =
        r.type === last
          ? ''
          : `<tr class="group" data-group="${r.type}"><th colspan="${columns}">${esc(MATERIAL_GROUP_TITLES[r.type])}</th></tr>`;
      last = r.type;
      return head + row(r);
    })
    .join('');
};
const human = (s: string) => s.replaceAll('_', ' ');

const CSS_V2 = `
  .cover2 { display: flex; flex-direction: column; height: 258mm; overflow: hidden; }
  .cover2 .company { display: flex; align-items: center; gap: 4mm; padding-bottom: 3mm; margin-bottom: 4mm; border-bottom: 0.5px solid var(--rule); }
  .cover2 .company img { max-height: 14mm; max-width: 45mm; object-fit: contain; }
  .cover2 .company strong { font-size: 13pt; letter-spacing: .02em; }
  .cover2 .specs { margin: 3mm 0 0; font-size: 8.5pt; color: var(--ink); }
  .cover2 .specs strong { display: block; font-size: 6.8pt; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); font-weight: 600; }
  td.body { background: var(--accent-soft); font-weight: 600; } th.body { background: var(--accent-soft); }
  table.cost tr.total td { font-weight: 700; border-top: 1px solid var(--ink); }
  table.cost .type { display: block; color: var(--muted); font-size: 6.5pt; text-transform: uppercase; letter-spacing: .08em; }
  tr.group th { background: var(--soft); text-align: left; font-size: 7.5pt; padding-top: 2mm; }
  tr.group { break-after: avoid; }
  .total-line { font-size: 11pt; margin: 4mm 0 1mm; }
  .cover2 .top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid var(--ink); padding-bottom: 3mm; margin-bottom: 5mm; }
  .cover2 h1 { margin: 0; }
  .cover2 .look { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: var(--soft); border-radius: 2mm; padding: 4mm; }
  .cover2 .look img, .cover2 .look .svg svg { max-height: 100%; max-width: 100%; object-fit: contain; }
  .cover2 .look .svg { width: 100%; height: 100%; }
  .cover2 .look .svg svg { display: block; width: 100%; height: 100%; }
  table.data + table.data { margin-top: 6mm; }
  .cover2 dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0 4mm; margin: 5mm 0 0; border-top: 1.5px solid var(--ink); }
  .cover2 dl div { padding: 2mm 0; border-bottom: 0.5px solid var(--rule); }
  .cover2 dt { font-size: 6.8pt; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); }
  .cover2 dd { margin: 0.5mm 0 0; font-size: 9.5pt; font-weight: 600; }
  td.pic { width: 16mm; } td.pic img { width: 14mm; height: 14mm; object-fit: cover; border-radius: 1mm; border: 0.5px solid var(--rule); display: block; }
  td.pic .nopic { width: 14mm; height: 14mm; border: 0.5px dashed #cbd5e1; border-radius: 1mm; }
  .tbs { background: #fee2e2; color: #991b1b; font-size: 6.5pt; text-transform: uppercase; letter-spacing: .08em; padding: 0.3mm 1.4mm; border-radius: 1mm; font-weight: 600; }
  .fabric-head { display: flex; gap: 3mm; align-items: center; margin: 2mm 0; }
  .fabric-head img { width: 14mm; height: 14mm; object-fit: cover; border-radius: 1mm; border: 0.5px solid var(--rule); }
  dl.order { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0 4mm; margin: 0 0 4mm; }
  dl.order div { padding: 1.5mm 0; border-bottom: 0.5px solid var(--rule); }
  dl.order dt { font-size: 6.8pt; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); }
  dl.order dd { margin: 0.5mm 0 0; font-weight: 600; }
  td.tol { color: var(--muted); }
  table.compare th.pair { text-align: center; border-left: 1px solid var(--rule); }
  table.compare .first { border-left: 1px solid var(--rule); }
  .sys { color: var(--muted); }
  .fabric-block { page-break-inside: avoid; margin-bottom: 6mm; }
  .fabric-block figure.marker .svg svg { max-height: 85mm; }
`;

/** Girths the pieces are drafted to with ease, although no one piece shows them. */
const GIRTHS = /^(bust \/ chest|waist|hip)$/i;

/**
 * Size chart rows (S6): every body measurement with the matching finished garment measurement per
 * size (bust ↔ “Bust / chest (finished)”…) and the base size's body value; then the garment
 * measurements that have no body counterpart (lengths, openings). A body measurement no piece shows
 * has no garment value (ADR-131): before, the body's own was repeated there.
 */
export function sizeChartRows(
  sz: SizeChartSection,
): { label: string; garment: (number | null)[]; body: number | null }[] {
  const base = sz.sizes.indexOf(sz.baseSize);
  const key = (l: string) =>
    l
      .toLowerCase()
      .replace(/\(finished\)/g, '')
      .replace(/[^a-z]+/g, ' ')
      .trim();
  const used = new Set<string>();
  const rows = sz.body.map((b) => {
    const match = sz.pom.find((p) => !used.has(p.label) && key(p.label) === key(b.label));
    if (match) used.add(match.label);
    return {
      label: b.label,
      garment:
        match?.values ??
        sz.onPieces?.[b.label] ??
        (sz.onPieces && !GIRTHS.test(b.label) ? null : b.garment) ??
        sz.sizes.map(() => null),
      body: b.values[base] ?? null,
    };
  });
  for (const p of sz.pom)
    if (!used.has(p.label)) rows.push({ label: p.label, garment: p.values, body: null });
  return rows;
}

export interface ComparisonRow {
  label: string;
  /** Body measurement per size (null: a garment measure with no body counterpart). */
  body: (number | null)[];
  /** The same place on the pattern pieces per size. */
  pattern: (number | null)[];
  /** Read off the pieces; false when it is the width they are drafted to (body + ease). */
  measured: boolean;
}

/**
 * Body against pattern, size by size (ADR-131): the same rows as the size chart, with the body
 * measurement of every size and not only of the base.
 */
export function comparisonRows(sz: SizeChartSection): ComparisonRow[] {
  const bodies = new Map(sz.body.map((b) => [b.label, b.values]));
  return sizeChartRows(sz).map((r) => ({
    label: r.label,
    body: r.body === null ? sz.sizes.map(() => null) : (bodies.get(r.label) ?? []),
    pattern: r.garment,
    // Lengths, hems and openings are measured on the pieces; girths are what they are drafted to.
    measured: r.body === null ? !/\(finished\)/.test(r.label) : !!sz.onPieces?.[r.label],
  }));
}

/** At most this many sizes side by side: two columns each on an A4 page. */
const COMPARE_SIZES = 4;

/** Under each size a Pattern and a Body column (ADR-131). */
function comparisonHtml(sz: SizeChartSection): string {
  const rows = comparisonRows(sz);
  const base = sz.sizes.indexOf(sz.baseSize);
  const groups: number[][] = [];
  for (let i = 0; i < sz.sizes.length; i += COMPARE_SIZES)
    groups.push(sz.sizes.map((_, k) => k).slice(i, i + COMPARE_SIZES));
  const tables = groups.map(
    (g) =>
      `<table class="data grade compare" data-compare><thead><tr><th rowspan="2">Measurement (cm)</th><th class="r" rowspan="2">± mm</th>${g
        .map(
          (i) =>
            `<th class="pair${sz.sizes[i] === sz.baseSize ? ' base' : ''}" colspan="2">${esc(sz.sizes[i])}</th>`,
        )
        .join('')}</tr><tr>${g
        .map(() => '<th class="r first">Pattern</th><th class="r body">Body</th>')
        .join('')}</tr></thead><tbody>${rows
        .map(
          (r) =>
            `<tr><td>${esc(r.label)}${r.measured || r.pattern.every((v) => v === null) ? '' : ' *'}</td><td class="r tol">${r.pattern.some((v) => v !== null) ? tolerance(r.pattern[base] ?? r.pattern.find((v) => v !== null) ?? null) : ''}</td>${g
              .map(
                (i) =>
                  `<td class="r first">${cm(r.pattern[i])}</td><td class="r body">${cm(r.body[i])}</td>`,
              )
              .join('')}</tr>`,
        )
        .join('')}</tbody></table>`,
  );
  return `${tables.join('')}
    <p class="fine chart-notes">Pattern: the finished garment from the pattern pieces, without seam allowance; ± is its tolerance. Body: the measurements of the person the size is made for. The patterns are drawn in ${esc(sz.baseSize)}, the other sizes are graded from it. * The width the pieces are drafted to: body plus ease. —: no piece shows it on its own.</p>`;
}

function page(title: string, sections: string[]): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${esc(title)}</title><style>${TECHPACK_CSS}${CSS_V2}</style></head><body>${sections.join('\n')}</body></html>`;
}

/** The right renderer for a stored document (older tech packs keep their own layout). */
export function documentHtml(
  doc: TechPackDocument,
  imageSrc: (img: TechPackImage) => string | null,
  assetSrc: (assetId: string) => string | null,
): string {
  if (doc.layout !== 2) return techPackHtml(doc, imageSrc);
  if (doc.kind === 'body') return bodyMeasurementsHtml(doc);
  if (doc.kind === 'details') return garmentDetailsHtml(doc);
  return techPackV2Html(doc, assetSrc);
}

export function techPackV2Html(
  doc: TechPackDocument,
  assetSrc: (assetId: string) => string | null,
): string {
  const h = doc.header;
  const sz = doc.sizing ?? null;
  let n = 0;
  const section = (title: string, body: string) =>
    `<section><header class="sec"><span class="num">${String(++n).padStart(2, '0')}</span><h2>${esc(title)}</h2></header>${body}</section>`;
  const sections: string[] = [];
  const img = (id: string | null | undefined, cls = '') => {
    const src = id ? assetSrc(id) : null;
    return src ? `<img class="${cls}" src="${esc(src)}" alt=""/>` : '';
  };

  // ── cover: the facts and the look, large ──
  const c = doc.cover;
  const look = c?.lookAssetId ? img(c.lookAssetId) : '';
  const co = doc.company ?? null;
  const logo = co?.logoAssetId ? img(co.logoAssetId) : '';
  const specsNote = doc.specifications ?? null;
  sections.push(`<section class="cover2">
    ${co ? `<div class="company" data-company>${logo}<strong>${esc(co.name)}</strong></div>` : ''}
    <div class="top"><div><p class="eyebrow">Technical package</p><h1>${esc(h.designName)}</h1></div><span class="muted">${esc(h.projectName)}</span></div>
    <div class="look" data-cover="${look ? 'look' : c?.flatSvg ? 'flat' : 'none'}">${look || (c?.flatSvg ? `<div class="svg">${c.flatSvg}</div>` : '<span class="muted">No look yet</span>')}</div>
    <dl>${(c?.facts ?? []).map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
    ${specsNote ? `<p class="specs"><strong>Specifications</strong>${esc(specsNote)}</p>` : ''}
  </section>`);

  // ── with body measurements: body against pattern, size by size (ADR-131) ──
  if (sz && doc.bodyMeasurements)
    sections.push(section(`Body and pattern measurements — ${sz.standard}`, comparisonHtml(sz)));
  // ── size chart (S6): every body measurement, the garment per size, the base size's body ──
  else if (sz && (sz.pom.length || sz.body.length)) {
    const base = sz.sizes.indexOf(sz.baseSize);
    const rows = sizeChartRows(sz);
    const head = `<thead><tr><th>Measurement (cm)</th><th class="r">± mm</th>${sz.sizes.map((s) => `<th class="r${s === sz.baseSize ? ' base' : ''}">${esc(s)}<br/><span class="muted">garment</span></th>`).join('')}<th class="r body">Body<br/><span class="muted">${esc(sz.baseSize)}</span></th></tr></thead>`;
    sections.push(
      section(
        `Size chart — ${sz.standard}`,
        `<table class="data grade size-chart">${head}<tbody>${rows
          .map(
            (r) =>
              `<tr><td>${esc(r.label)}</td><td class="r tol">${r.garment.some((v) => v !== null) ? tolerance(r.garment[base] ?? r.garment.find((v) => v !== null) ?? null) : ''}</td>${r.garment.map((v, i) => `<td class="r${sz.sizes[i] === sz.baseSize ? ' base' : ''}">${cm(v)}</td>`).join('')}<td class="r body">${cm(r.body)}</td></tr>`,
          )
          .join('')}</tbody></table>
        <p class="fine chart-notes">Garment columns: finished garment measurements per size, measured flat, ease included; — where no piece shows it. Body: the actual body measurements of the base size ${esc(sz.baseSize)} — the drawn pattern; other sizes are graded from it.</p>`,
      ),
    );
  }

  // ── bill of materials: one garment, then the production order (ADR-126) ──
  const bom = doc.materialsBom;
  const buy = doc.productionBom;
  if (bom && buy) {
    const i = Math.max(0, bom.sizes.indexOf(sz?.baseSize ?? bom.sizes[0]!));
    const size = bom.sizes[i]!;
    // Two quantity columns as soon as one amount was verified by a person (ADR-131).
    const checked = bom.rows.some((r) => r.verified);
    const checkedName = bom.verified?.name ?? 'Verified';
    const by = checked && bom.verified?.by ? ` Verified by ${esc(bom.verified.by)}.` : '';
    sections.push(
      section(
        'Bill of materials (BoM) — single piece',
        bom.rows.length
          ? `<p class="muted">For one garment in the base size ${esc(size)}.</p>
            <table class="data grade bom" data-bom="single"><thead><tr><th></th><th>Material</th><th>Placement</th>${checked ? `<th class="r">System generated</th><th class="r body">${esc(checkedName)}</th>` : '<th class="r">Quantity</th>'}</tr></thead><tbody>${groupedRows(
              bom.rows,
              checked ? 5 : 4,
              (r) =>
                `<tr data-status="${r.status}"><td class="pic">${img(r.pictureAssetId) || '<div class="nopic"></div>'}</td><td><strong>${esc(r.name)}</strong>${tbs(r.status)}<span class="type">${esc(r.type)}</span>${r.notes ? `<span class="muted"> ${esc(r.notes)}</span>` : ''}${r.remark ? `<span class="muted"> · ${esc(r.remark)}</span>` : ''}</td><td>${esc(r.placement)}</td>${checked ? `<td class="r sys">${esc(r.verified ? amountText(r.system?.[i], r.unit ?? '') : (r.perSize[i] ?? '—'))}</td><td class="r body">${r.verified ? `<strong>${esc(r.perSize[i] ?? '—')}</strong>` : ''}</td>` : `<td class="r"><strong>${esc(r.perSize[i] ?? '—')}</strong></td>`}</tr>`,
            )}</tbody></table>
            <p class="fine">Materials used in this garment only. Fabric quantity from the cutting layout + 5 % (planning estimate).${checked ? ` Where an amount was verified, it is the one the order and the costing use.${by}` : ''}</p>`
          : '<p class="muted">No materials yet — add them in the editor’s Fabric library and Material library tabs.</p>',
      ),
    );
    const n = (q: number | null, unit: string) =>
      q === null ? '—' : unit === 'm' ? q.toFixed(2) : String(Math.round(q * 100) / 100);
    const facts = buy.facts.length
      ? `<dl class="order">${buy.facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`
      : '';
    sections.push(
      section(
        'Bill of materials (BoM) — production',
        buy.garments
          ? `${facts}<table class="data grade" data-bom="order"><thead><tr><th>Garments to produce</th>${buy.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}<th class="r">Total</th></tr></thead><tbody><tr><td>Quantity</td>${buy.quantities.map((q) => `<td class="r">${q}</td>`).join('')}<td class="r"><strong>${buy.garments}</strong></td></tr></tbody></table>
            <table class="data grade bom" data-bom="production"><thead><tr><th>What to buy</th>${buy.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}<th class="r">Needed</th><th class="r body">To buy</th></tr></thead><tbody>${groupedRows(
              buy.rows,
              buy.sizes.length + 3,
              (r) =>
                `<tr data-status="${r.status}"><td><strong>${esc(r.name)}</strong>${tbs(r.status)}<span class="type">${esc(r.type)}${r.verified ? ' · verified quantity' : ''}</span>${r.details ? `<span class="muted"> ${esc(r.details)}</span>` : ''}${r.supplier ? `<span class="muted"> · from ${esc(r.supplier)}</span>` : ''}</td>${r.perSize.map((q) => `<td class="r">${n(q, r.unit)}</td>`).join('')}<td class="r">${r.needed === null ? '—' : `${n(r.needed, r.unit)} ${esc(r.unit)}`}</td><td class="r body">${r.toBuy === null ? 'To be confirmed' : `${n(r.toBuy, r.unit)} ${esc(r.unit)}`}</td></tr>`,
            )}</tbody></table>
            <p class="fine">Needed = quantity per garment × garments of that size (fabric already includes 5 % for the layout, unless its quantity was verified). To buy${buy.wastagePct ? ` adds ${buy.wastagePct} % wastage and` : ''} is rounded up. “To be confirmed”: the pattern does not say how much is used.${buy.notCounted.length ? ` <strong>Not counted: ${buy.notCounted.map(esc).join(', ')}</strong> — ordered sizes that are not in this tech pack.` : ''}</p>`
          : `${facts}<p class="muted">No production quantities yet — fill in the Production order in the editor.</p>`,
      ),
    );
  }
  // Tech packs made before ADR-126 keep their one table.
  if (bom && !buy)
    sections.push(
      section(
        'Bill of materials (BoM)',
        bom.rows.length
          ? `<table class="data grade bom"><thead><tr><th></th><th>Material</th><th>Placement</th>${bom.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}</tr></thead><tbody>${bom.rows
              .map(
                (r) =>
                  `<tr data-status="${r.status}"><td class="pic">${img(r.pictureAssetId) || '<div class="nopic"></div>'}</td><td><strong>${esc(r.name)}</strong>${r.status === 'to_be_specified' ? ' <span class="tbs">To be specified</span>' : ''}<span class="type">${esc(r.type)}</span>${r.notes ? `<span class="muted"> ${esc(r.notes)}</span>` : ''}</td><td>${esc(r.placement)}</td>${r.perSize.map((q) => `<td class="r">${esc(q)}</td>`).join('')}</tr>`,
              )
              .join('')}</tbody></table>
            <p class="fine">Materials used in this garment only. Fabric quantities from each size's cutting layout + 5 % (planning estimate).</p>`
          : '<p class="muted">No materials yet — add them in the editor’s Material library tab.</p>',
      ),
    );

  // ── costing (S6): materials × rates, unit cost per size, production cost ──
  const ct = doc.costing;
  if (ct?.breakdown) {
    sections.push(section('Costing — single piece', costingSingle(ct)));
    sections.push(section('Costing — production', costingProduction(ct)));
  } else if (ct && ct.rows.length) {
    const money = (n: number | null) =>
      n === null ? '—' : `${ct.currency ? `${esc(ct.currency)} ` : ''}${n.toFixed(2)}`;
    const qty = (q: number | null, unit: string) =>
      q === null ? '—' : unit === 'm' ? `${q.toFixed(2)} m` : String(q);
    sections.push(
      section(
        'Costing',
        `<table class="data grade cost"><thead><tr><th>Material</th><th class="r">Rate</th>${ct.sizes.map((s) => `<th class="r">${esc(s)} qty</th><th class="r">${esc(s)} cost</th>`).join('')}</tr></thead><tbody>${ct.rows
          .map(
            (r) =>
              `<tr><td><strong>${esc(r.name)}</strong><span class="type">${esc(r.type)}</span></td><td class="r">${r.rate === null ? '—' : `${money(r.rate)}/${esc(r.unit)}`}</td>${ct.sizes.map((_, i) => `<td class="r">${qty(r.qty[i] ?? null, r.unit)}</td><td class="r">${money(r.cost[i] ?? null)}</td>`).join('')}</tr>`,
          )
          .join('')}
          <tr class="total"><td>Unit cost per garment</td><td></td>${ct.sizes.map((_, i) => `<td></td><td class="r">${money(ct.unitCost[i] ?? null)}</td>`).join('')}</tr>
          <tr><td>Production quantity</td><td></td>${ct.sizes.map((_, i) => `<td></td><td class="r">${ct.production[i] ?? 0}</td>`).join('')}</tr>
          <tr><td>Production cost</td><td></td>${ct.sizes.map((_, i) => `<td></td><td class="r">${ct.production[i] && ct.unitCost[i] !== null ? money(Math.round(ct.unitCost[i]! * ct.production[i]! * 100) / 100) : '—'}</td>`).join('')}</tr>
          </tbody></table>
          <p class="total-line"><strong>Total production cost: ${ct.total === null ? '—' : money(ct.total)}</strong> · ${ct.production.reduce((a, b) => a + b, 0)} garments</p>
          <p class="fine">Unit cost = quantity per garment × rate, summed over the materials. Production quantities from the design's Configuration.${ct.noRate.length ? ` No rate yet (left out): ${ct.noRate.map((x) => esc(x)).join(', ')}.` : ''}${ct.currency ? '' : ' Rates in different currencies are not added up.'}</p>`,
      ),
    );
  }

  // ── patterns (≤ 2 pages) and the cutting list ──
  const ov = doc.patterns.overview;
  ov?.sheets.forEach((svg, i) =>
    sections.push(
      section(
        ov.sheets.length > 1 ? `Patterns (${i + 1} of ${ov.sheets.length})` : 'Patterns',
        `<figure class="bare overview"><div class="svg">${svg}</div></figure>`,
      ),
    ),
  );
  const fabricOf = new Map<string, string>();
  for (const m of doc.fabricMarkers?.markers ?? []) fabricOf.set(m.key, m.name);
  sections.push(
    section(
      'Cutting list',
      `<table class="data compact"><thead><tr><th>Piece</th><th>Fabric</th><th>Cut</th><th>Mirrored</th><th>Grain</th><th class="r">Size (cm)</th></tr></thead><tbody>${doc.patterns.pieces
        .map(
          (p) =>
            `<tr><td><strong>${esc(p.name)}</strong></td><td>${esc(p.fabric ?? human(p.fabricRole ?? 'main'))}</td><td>${p.cutQuantity}${p.onFold ? ' on fold' : ''}</td><td>${p.mirrored ? 'Yes (pair)' : 'No'}</td><td>Along the length</td><td class="r">${cm(p.widthMm)} × ${cm(p.heightMm)}</td></tr>`,
        )
        .join('')}</tbody></table>
        <p class="fine">Made from revision ${esc(h.revisionLabel)} of the design.</p>`,
    ),
  );

  if (doc.sewingInstructions)
    sections.push(section('Garment details & sewing instructions', sewingHtml(doc)));

  // ── one cutting layout per fabric (two to a page when they fit) ──
  const fm = doc.fabricMarkers;
  if (fm?.markers.length)
    sections.push(
      section(
        fm.markers.length > 1 ? 'Cutting layouts' : 'Cutting layout',
        fm.markers
          .map(
            (m) => `<div class="fabric-block"><h3>Cutting layout — ${esc(m.name)}</h3>
          <div class="fabric-head">${img(m.pictureAssetId)}<div><strong>${esc(m.name)}</strong><br/><span class="muted">${m.fabricWidthMm / 10} cm wide · ${m.pieceCount} pieces · ${Math.round(m.efficiency * 100)} % used · base size, grain along the length</span></div></div>
          <figure class="wide bare marker"><div class="svg">${m.svg}</div></figure>
          <table class="data grade"><thead><tr><th>Metres to buy (+5 %)</th>${fm.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}</tr></thead><tbody><tr><td>${esc(m.name)}</td>${m.metres.map((x) => `<td class="r">${x === null ? '—' : x.toFixed(2)}</td>`).join('')}</tr>${m.verified ? `<tr><td><strong>${esc(bom?.verified?.name ?? 'Verified')}</strong></td>${m.verified.map((x) => `<td class="r"><strong>${x === null ? '—' : x.toFixed(2)}</strong></td>`).join('')}</tr>` : ''}</tbody></table></div>`,
          )
          .join(''),
      ),
    );

  return page(`${h.designName} — tech pack`, sections);
}

const tbs = (status: string) =>
  status === 'to_be_specified' ? ' <span class="tbs">To be specified</span>' : '';

const moneyOf = (ct: Costing) => (n: number | null | undefined) =>
  n === null || n === undefined
    ? '—'
    : `${ct.currency ? `${esc(ct.currency)} ` : ''}${n.toLocaleString(ct.currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const costingNotes = (ct: Costing) =>
  [
    ct.rows.some((r) => r.verified) ? 'Verified quantities are used where there are any.' : '',
    ct.noRate.length ? `No rate or quantity yet (left out): ${ct.noRate.map(esc).join(', ')}.` : '',
    ct.otherCurrency?.length
      ? `Priced in another currency (left out): ${ct.otherCurrency.map(esc).join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

/** One garment in the base size: every material, the making costs, overhead, margin (ADR-126). */
function costingSingle(ct: Costing): string {
  const money = moneyOf(ct);
  const i = Math.max(0, ct.sizes.indexOf(ct.baseSize ?? ct.sizes[0]!));
  const b = ct.breakdown?.[i] ?? null;
  const line = (label: string, amount: number, total = false) =>
    `<tr${total ? ' class="total"' : ''}><td>${esc(label)}</td><td></td><td></td><td class="r">${money(amount)}</td></tr>`;
  return `<p class="muted">For one garment in the base size ${esc(ct.sizes[i])}.</p>
    <table class="data grade cost" data-costing="single"><thead><tr><th>Item</th><th class="r">Rate</th><th class="r">Quantity</th><th class="r">Cost</th></tr></thead><tbody>${groupedRows(
      ct.rows,
      4,
      (r) => {
        const q = r.qty[i] ?? null;
        return `<tr><td><strong>${esc(r.name)}</strong><span class="type">${esc(r.type)}</span></td><td class="r">${r.rate === null ? '—' : `${money(r.rate)}/${esc(r.unit)}`}</td><td class="r">${q === null ? '—' : r.unit === 'm' ? `${q.toFixed(2)} m` : q}</td><td class="r">${money(r.cost[i])}</td></tr>`;
      },
    )}${
      b
        ? [
            line('Materials', b.materials, true),
            b.wastage ? line(`Wastage (${ct.wastagePct} %)`, b.wastage) : '',
            ...(ct.making ?? []).map((m) => line(m.label, m.amount)),
            b.overhead ? line(`Overhead (${ct.overheadPct} %)`, b.overhead) : '',
            line('Cost of one garment', b.cost, true),
            b.margin ? line(`Margin (${ct.marginPct} %)`, b.margin) : '',
            b.margin ? line('Selling price of one garment', b.price, true) : '',
          ].join('')
        : ''
    }</tbody></table>
    ${b ? '' : '<p class="muted">No rates yet — add prices and making costs in Product costing.</p>'}
    <p class="fine">${costingNotes(ct)}</p>`;
}

/** The whole order: each size's garments × its cost, and the totals (ADR-126). */
function costingProduction(ct: Costing): string {
  const money = moneyOf(ct);
  const garments = ct.production.reduce((a, n) => a + n, 0);
  if (!garments)
    return '<p class="muted">No production quantities yet — fill in the Production order in the editor.</p>';
  type Key = 'materials' | 'wastage' | 'making' | 'overhead' | 'cost' | 'margin' | 'price';
  const of = (i: number, k: Key) => {
    const b = ct.breakdown?.[i];
    return !ct.production[i] ? 0 : b ? Math.round(b[k] * ct.production[i]! * 100) / 100 : null;
  };
  const row = (label: string, k: Key, total = false) => {
    const values = ct.sizes.map((_, i) => of(i, k));
    const sum = values.every((v) => v !== null)
      ? Math.round(values.reduce<number>((a, v) => a + v!, 0) * 100) / 100
      : null;
    if (!total && !sum && k !== 'materials') return '';
    return `<tr${total ? ' class="total"' : ''}><td>${esc(label)}</td>${values.map((v) => `<td class="r">${money(v)}</td>`).join('')}<td class="r body">${money(sum)}</td></tr>`;
  };
  return `<table class="data grade cost" data-costing="production"><thead><tr><th>Whole order</th>${ct.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}<th class="r body">Total</th></tr></thead><tbody>
      <tr><td>Garments</td>${ct.production.map((q) => `<td class="r">${q}</td>`).join('')}<td class="r body">${garments}</td></tr>
      <tr><td>Cost of one garment</td>${ct.unitCost.map((c) => `<td class="r">${money(c)}</td>`).join('')}<td class="r body"></td></tr>
      ${row('Materials', 'materials')}${row(`Wastage (${ct.wastagePct} %)`, 'wastage')}${row('Making and other costs', 'making')}${row(`Overhead (${ct.overheadPct} %)`, 'overhead')}${row('Production cost', 'cost', true)}${ct.marginPct ? row(`Margin (${ct.marginPct} %)`, 'margin') + row('Order value', 'price', true) : ''}
    </tbody></table>
    <p class="total-line"><strong>Total production cost: ${money(ct.total)}</strong> · ${garments} garments</p>
    <p class="fine">${costingNotes(ct)}</p>`;
}

/** Body measurements of every size of the tech pack. */
const bodyTable = (sz: SizeChartSection) =>
  `<table class="data grade" data-body><thead><tr><th>Body (cm)</th>${sz.sizes.map((s) => `<th class="r${s === sz.baseSize ? ' base' : ''}">${esc(s)}</th>`).join('')}</tr></thead><tbody>${sz.body
    .map(
      (b) =>
        `<tr><td>${esc(b.label)}</td>${b.values.map((v, i) => `<td class="r${sz.sizes[i] === sz.baseSize ? ' base' : ''}">${cm(v)}</td>`).join('')}</tr>`,
    )
    .join(
      '',
    )}</tbody></table><p class="fine chart-notes">${sz.notes.map((x) => esc(x)).join(' ')}</p>`;

/** Body measurements of the chosen sizes (their own download, not in the tech pack). */
export function bodyMeasurementsHtml(doc: TechPackDocument): string {
  const h = doc.header;
  const sz = doc.sizing ?? null;
  const body = sz ? bodyTable(sz) : '<p class="muted">This design has no size chart.</p>';
  return page(`${h.designName} — body measurements`, [
    `<section><header class="sec"><span class="num">01</span><h2>Body measurements — ${esc(sz?.standard ?? '')}</h2></header><p class="muted">${esc(h.designName)} · ${esc(h.revisionLabel)} · the bodies the sizes are made for.</p>${body}</section>`,
  ]);
}

/** Construction order, stitching, finishing, quality: a page of the tech pack or its own document. */
function sewingHtml(doc: TechPackDocument): string {
  const k = doc.construction;
  return `<div class="flow" data-sewing>
      ${k.aiDrafted ? '<p class="fine">Drafted with AI — review before production.</p>' : ''}
      <h3>Construction order</h3>
      <ol class="steps">${k.steps.map((s) => `<li><strong>${esc(s.title)}</strong>${s.details ? `<span>${esc(s.details)}</span>` : ''}</li>`).join('')}</ol>
      ${k.stitching.length ? `<h3>Stitching</h3><table class="data"><thead><tr><th>Seam</th><th>Stitch</th><th>Notes</th></tr></thead><tbody>${k.stitching.map((s) => `<tr><td>${esc(s.seam)}</td><td>${esc(s.stitch)}</td><td>${esc(s.notes)}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="grid3 lists">
        ${k.finishing.length ? `<div><h3>Finishing</h3><ul>${k.finishing.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
        <div><h3>Quality points</h3><ul>${doc.quality.map((q) => `<li>${esc(q)}</li>`).join('')}</ul></div>
        ${doc.care.length ? `<div><h3>Care</h3><ul>${doc.care.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      </div>
      ${doc.trims?.length ? `<h3>Trims</h3><ul class="trims">${doc.trims.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </div>`;
}

/** Garment details & sewing instructions as a document of their own. */
export function garmentDetailsHtml(doc: TechPackDocument): string {
  const h = doc.header;
  return page(`${h.designName} — garment details`, [
    `<section class="flow"><header class="sec"><span class="num">01</span><h2>Garment details &amp; sewing instructions</h2></header>
      <p class="muted">${esc(h.designName)} · ${esc(h.revisionLabel)}</p>
      ${sewingHtml(doc)}
    </section>`,
  ]);
}
