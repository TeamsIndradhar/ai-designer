import { patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, withSurface } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { lookPrompt } from './look.js';
import { patternDescription } from './techpack-pattern.js';
import { patternFlatViews, surfaceFabricIds, surfaceLines } from './techpack-surface.js';
import { buildTechPack } from './techpack.js';

const coloured = () => {
  let spec = patternSpecSchema.parse({
    family: 'top',
    audience: 'men',
    size: 'L',
    style: { topType: 'shirt', collar: 'shirt', closure: 'front_buttons', sleeve: 'long' },
  });
  spec = withSurface(spec, 'main', null, {
    color: '#1e3a8a',
    print: { kind: 'checks', colors: ['#ffffff'], scaleMm: 12 },
    fabricName: 'Cotton poplin',
  });
  spec = withSurface(spec, 'main', 'collar', { color: '#ffffff', fabricAssetId: 'ast_fab' });
  return patternDesignState(draftPattern(spec), { createdFrom: 'ai' });
};

describe('colours, prints and fabrics in the tech pack and looks (ADR-079)', () => {
  it('describes the colours for the AI text and images', () => {
    const s = coloured();
    expect(surfaceLines(s)).toHaveLength(2);
    expect(surfaceFabricIds(s)).toEqual(['ast_fab']);
    expect(patternDescription(s)).toMatch(/Colours, prints and fabrics: whole garment — navy/);
    expect(patternDescription(s)).toContain('collar — solid white (#ffffff)');
  });

  it('draws coloured flats from the patterns, with the fabric picture', () => {
    const views = patternFlatViews(coloured(), (id) => `data:image/png;base64,${id}`);
    expect(views.map((v) => v.key)).toEqual(['flat_main_front', 'flat_main_back']);
    expect(views[0]!.svg).toContain('<pattern id="paint-');
    expect(views[0]!.svg).toContain('href="data:image/png;base64,ast_fab"');
    expect(views[0]!.title).toContain('colours');
  });

  it('puts the colours into the bill of materials', () => {
    const doc = buildTechPack({
      state: coloured(),
      header: {
        designName: 'Shirt',
        designDisplayId: 'DSN-1',
        revisionLabel: 'R001',
        revisionId: 'r',
        projectName: 'P',
        generatedAt: '2026-11-16T10:00:00Z',
        provider: 'fake',
      },
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
    });
    const main = doc.bom.find((b) => b.item === 'Main fabric')!;
    expect(main.notes).toMatch(/^navy \(#1e3a8a\) ground with white \(#ffffff\) vertical checks/);
    expect(doc.bom).toContainEqual(
      expect.objectContaining({ item: 'Contrast fabric', placement: 'collar' }),
    );
  });

  it('dresses the model in the colours, with the coloured flat and fabric as references', () => {
    const p = lookPrompt('front', {
      state: coloured(),
      style: 'model',
      reference: 'back',
      colours: { flat: true, fabrics: 1 },
    });
    expect(p).toContain('Reference image 2 is the COLOURED FLAT');
    expect(p).toContain('Reference image 3 is the BACK view');
    expect(p).toContain('Reference image 4 is the fabric picture');
    expect(p).toContain('- collar — solid white');
    expect(p).not.toContain('neutral off-white');
    const sketch = lookPrompt('front', { state: coloured(), style: 'sketch', reference: null });
    expect(sketch).toContain('BLACK LINES ONLY');
    expect(sketch).not.toContain('COLOURED FLAT');
  });
});
