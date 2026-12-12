import { TECHPACK_CSS, techPackHtml } from './techpack-html.js';
import type { SizeChartSection } from './techpack-sizes.js';
import { tolerance } from './techpack-v2.js';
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
  .total-line { font-size: 11pt; margin: 4mm 0 1mm; }
  .cover2 .top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid var(--ink); padding-bottom: 3mm; margin-bottom: 5mm; }
  .cover2 h1 { margin: 0; }
  .cover2 .look { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: var(--soft); border-radius: 2mm; padding: 4mm; }
  .cover2 .look img, .cover2 .look .svg svg { max-height: 100%; max-width: 100%; object-fit: contain; }
  .cover2 .look .svg { height: 100%; display: flex; align-items: center; }
  .cover2 dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0 4mm; margin: 5mm 0 0; border-top: 1.5px solid var(--ink); }
  .cover2 dl div { padding: 2mm 0; border-bottom: 0.5px solid var(--rule); }
  .cover2 dt { font-size: 6.8pt; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); }
  .cover2 dd { margin: 0.5mm 0 0; font-size: 9.5pt; font-weight: 600; }
  td.pic { width: 16mm; } td.pic img { width: 14mm; height: 14mm; object-fit: cover; border-radius: 1mm; border: 0.5px solid var(--rule); display: block; }
  td.pic .nopic { width: 14mm; height: 14mm; border: 0.5px dashed #cbd5e1; border-radius: 1mm; }
  .tbs { background: #fee2e2; color: #991b1b; font-size: 6.5pt; text-transform: uppercase; letter-spacing: .08em; padding: 0.3mm 1.4mm; border-radius: 1mm; font-weight: 600; }
  .fabric-head { display: flex; gap: 3mm; align-items: center; margin: 2mm 0; }
  .fabric-head img { width: 14mm; height: 14mm; object-fit: cover; border-radius: 1mm; border: 0.5px solid var(--rule); }
  td.tol { color: var(--muted); }
  .fabric-block { page-break-inside: avoid; margin-bottom: 6mm; }
  .fabric-block figure.marker .svg svg { max-height: 85mm; }
`;

/**
 * Size chart rows (S6): every body measurement with the matching finished garment measurement per
 * size (bust ↔ “Bust / chest (finished)”…) and the base size's body value; then the garment
 * measurements that have no body counterpart (lengths, openings).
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
      garment: match ? match.values : (b.garment ?? sz.sizes.map(() => null)),
      body: b.values[base] ?? null,
    };
  });
  for (const p of sz.pom)
    if (!used.has(p.label)) rows.push({ label: p.label, garment: p.values, body: null });
  return rows;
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
    <div class="top"><div><p class="eyebrow">Technical package · ${esc(h.revisionLabel)}</p><h1>${esc(h.designName)}</h1></div><span class="muted">${esc(h.projectName)}</span></div>
    <div class="look" data-cover="${look ? 'look' : c?.flatSvg ? 'flat' : 'none'}">${look || (c?.flatSvg ? `<div class="svg">${c.flatSvg}</div>` : '<span class="muted">No look yet</span>')}</div>
    <dl>${(c?.facts ?? []).map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
    ${specsNote ? `<p class="specs"><strong>Specifications</strong>${esc(specsNote)}</p>` : ''}
  </section>`);

  // ── design brief (doc 14): intent, how each element is made and worn, open questions ──
  const br = doc.brief ?? null;
  if (br && br.elements.length)
    sections.push(
      section(
        'Design intent & construction',
        `${br.concept ? `<p class="brief-concept" data-brief><strong>${esc(br.label)}</strong> — ${esc(br.concept)}</p>` : ''}${br.silhouette ? `<p class="muted">${esc(br.silhouette)}</p>` : ''}${br.intent.length ? `<ul>${br.intent.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <table class="data compact brief"><thead><tr><th>Element</th><th>Made as</th><th>Placement &amp; drape</th><th>Material</th></tr></thead><tbody>${br.elements
          .map(
            (e) =>
              `<tr><td><strong>${esc(e.name)}</strong><span class="type">${esc(e.kind)}</span>${e.size ? `<span class="muted"> ${esc(e.size)}</span>` : ''}</td><td>${esc(e.treatment)}</td><td>${esc(e.placement)}${e.instructions.length ? `<ol>${e.instructions.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}</td><td>${esc(e.material)}</td></tr>`,
          )
          .join('')}</tbody></table>
        ${br.answers.length ? `<p><strong>Designer's answers</strong></p><ul>${br.answers.map((a) => `<li>${esc(a.question)} — <strong>${esc(a.answer)}</strong></li>`).join('')}</ul>` : ''}
        ${br.open.length ? `<p><strong>Open questions</strong></p><ul class="open">${br.open.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <p class="fine">From the AI design reading, reviewed by the designer. Draped textiles are cut as flat lengths (sizes are estimates — check) and draped as described; free-form pieces are traced from the design and must be checked.</p>`,
      ),
    );

  // ── size chart (S6): every body measurement, the garment per size, the base size's body ──
  if (sz && (sz.pom.length || sz.body.length)) {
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
        <p class="fine chart-notes">Garment columns: finished garment measurements per size, measured flat, ease included. Body: the actual body measurements of the base size ${esc(sz.baseSize)} — the drawn pattern; other sizes are graded from it.</p>`,
      ),
    );
  }

  // ── bill of materials with pictures ──
  const bom = doc.materialsBom;
  if (bom)
    sections.push(
      section(
        'Bill of materials',
        bom.rows.length
          ? `<table class="data grade bom"><thead><tr><th></th><th>Material</th><th>Placement</th>${bom.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}</tr></thead><tbody>${bom.rows
              .map(
                (r) =>
                  `<tr data-status="${r.status}"><td class="pic">${img(r.pictureAssetId) || '<div class="nopic"></div>'}</td><td><strong>${esc(r.name)}</strong>${r.status === 'to_be_specified' ? ' <span class="tbs">To be specified</span>' : ''}<span class="type">${esc(r.type)}</span>${r.notes ? `<span class="muted"> ${esc(r.notes)}</span>` : ''}</td><td>${esc(r.placement)}</td>${r.perSize.map((q) => `<td class="r">${esc(q)}</td>`).join('')}</tr>`,
              )
              .join('')}</tbody></table>
            <p class="fine">Materials used in this garment only. Fabric quantities from each size's cutting layout + 5 % (planning estimate).</p>`
          : '<p class="muted">No materials yet — add them in the editor’s Materials tab.</p>',
      ),
    );

  // ── costing (S6): materials × rates, unit cost per size, production cost ──
  const ct = doc.costing;
  if (ct && ct.rows.length) {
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
        .join('')}</tbody></table>`,
    ),
  );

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
          <table class="data grade"><thead><tr><th>Metres to buy (+5 %)</th>${fm.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}</tr></thead><tbody><tr><td>${esc(m.name)}</td>${m.metres.map((x) => `<td class="r">${x === null ? '—' : x.toFixed(2)}</td>`).join('')}</tr></tbody></table></div>`,
          )
          .join(''),
      ),
    );

  return page(`${h.designName} — tech pack`, sections);
}

/** Body measurements of the chosen sizes (their own download, not in the tech pack). */
export function bodyMeasurementsHtml(doc: TechPackDocument): string {
  const h = doc.header;
  const sz = doc.sizing ?? null;
  const body = sz
    ? `<table class="data grade"><thead><tr><th>Body (cm)</th>${sz.sizes.map((s) => `<th class="r${s === sz.baseSize ? ' base' : ''}">${esc(s)}</th>`).join('')}</tr></thead><tbody>${sz.body
        .map(
          (b) =>
            `<tr><td>${esc(b.label)}</td>${b.values.map((v, i) => `<td class="r${sz.sizes[i] === sz.baseSize ? ' base' : ''}">${cm(v)}</td>`).join('')}</tr>`,
        )
        .join(
          '',
        )}</tbody></table><p class="fine chart-notes">${sz.notes.map((x) => esc(x)).join(' ')}</p>`
    : '<p class="muted">This design has no size chart.</p>';
  return page(`${h.designName} — body measurements`, [
    `<section><header class="sec"><span class="num">01</span><h2>Body measurements — ${esc(sz?.standard ?? '')}</h2></header><p class="muted">${esc(h.designName)} · ${esc(h.revisionLabel)} · the bodies the sizes are made for.</p>${body}</section>`,
  ]);
}

/** Garment details & sewing instructions: construction order, stitching, finishing, quality. */
export function garmentDetailsHtml(doc: TechPackDocument): string {
  const h = doc.header;
  const k = doc.construction;
  return page(`${h.designName} — garment details`, [
    `<section class="flow"><header class="sec"><span class="num">01</span><h2>Garment details &amp; sewing instructions</h2></header>
      <p class="muted">${esc(h.designName)} · ${esc(h.revisionLabel)}</p>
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
    </section>`,
  ]);
}
