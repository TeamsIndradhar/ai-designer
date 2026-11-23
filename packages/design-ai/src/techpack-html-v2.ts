import { TECHPACK_CSS, techPackHtml } from './techpack-html.js';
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
  .cover2 { display: flex; flex-direction: column; min-height: 255mm; }
  .cover2 .top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1.5px solid var(--ink); padding-bottom: 3mm; margin-bottom: 5mm; }
  .cover2 h1 { margin: 0; }
  .cover2 .look { flex: 1; display: flex; align-items: center; justify-content: center; background: var(--soft); border-radius: 2mm; padding: 4mm; }
  .cover2 .look img, .cover2 .look .svg svg { max-height: 175mm; max-width: 100%; object-fit: contain; }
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
  sections.push(`<section class="cover2">
    <div class="top"><div><p class="eyebrow">Technical package · ${esc(h.revisionLabel)}</p><h1>${esc(h.designName)}</h1></div><span class="muted">${esc(h.projectName)}</span></div>
    <div class="look" data-cover="${look ? 'look' : c?.flatSvg ? 'flat' : 'none'}">${look || (c?.flatSvg ? `<div class="svg">${c.flatSvg}</div>` : '<span class="muted">No look yet</span>')}</div>
    <dl>${(c?.facts ?? []).map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>
  </section>`);

  // ── size chart: garment points of measure only ──
  if (sz?.pom.length) {
    const head = `<thead><tr><th>Point of measure (cm)</th><th class="r">± mm</th>${sz.sizes.map((s) => `<th class="r${s === sz.baseSize ? ' base' : ''}">${esc(s)}</th>`).join('')}</tr></thead>`;
    const base = sz.sizes.indexOf(sz.baseSize);
    sections.push(
      section(
        `Size chart — ${sz.standard}`,
        `<table class="data grade">${head}<tbody>${sz.pom
          .map(
            (p) =>
              `<tr><td>${esc(p.label)}</td><td class="r tol">${tolerance(p.values[base] ?? p.values.find((v) => v !== null) ?? null)}</td>${p.values.map((v, i) => `<td class="r${sz.sizes[i] === sz.baseSize ? ' base' : ''}">${cm(v)}</td>`).join('')}</tr>`,
          )
          .join('')}</tbody></table>
        <p class="fine chart-notes">Finished garment measurements, measured flat. Base size ${esc(sz.baseSize)} is the drawn pattern; other sizes are graded from it.</p>`,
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
          ? `<table class="data grade bom"><thead><tr><th></th><th>Material</th><th>Placement</th>${bom.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}<th>Supplier · price</th></tr></thead><tbody>${bom.rows
              .map(
                (r) =>
                  `<tr data-status="${r.status}"><td class="pic">${img(r.pictureAssetId) || '<div class="nopic"></div>'}</td><td><strong>${esc(r.name)}</strong>${r.status === 'to_be_specified' ? ' <span class="tbs">To be specified</span>' : ''}<span class="type">${esc(r.type)}</span>${r.notes ? `<span class="muted"> ${esc(r.notes)}</span>` : ''}</td><td>${esc(r.placement)}</td>${r.perSize.map((q) => `<td class="r">${esc(q)}</td>`).join('')}<td class="notes">${esc([r.supplier, r.price].filter(Boolean).join(' · ') || '—')}</td></tr>`,
              )
              .join('')}</tbody></table>
            <p class="fine">Fabric quantities from each size's cutting layout + 5 % (planning estimate).</p>`
          : '<p class="muted">No materials yet — add them in the editor’s Materials tab.</p>',
      ),
    );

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
