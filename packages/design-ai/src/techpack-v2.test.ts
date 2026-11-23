import { materialSchema, patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, withSurface } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { bodyMeasurementsHtml, documentHtml } from './techpack-html-v2.js';
import { buildDocumentV2, fabricMarkers, neededMaterials } from './techpack-v2.js';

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
    expect(html).toContain('Point of measure');
    expect(html).not.toContain('Body (cm)');
    expect(html).not.toContain('Construction');
    expect(html).not.toContain('Open items');
    expect(html).toContain('To be specified');
    expect(html).toContain('Cutting layout — Striped poplin');
    expect(html).toContain('Cutting layout — Plain white');
    // 5–7 pages: cover, size chart, BOM, patterns (≤ 2), cutting list, the layouts per fabric.
    const pages = (html.match(/<section/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(5);
    expect(pages).toBeLessThanOrEqual(7);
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
