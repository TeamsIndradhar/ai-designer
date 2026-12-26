import {
  garmentSpec,
  patternSpecSchema,
  surfaceAssetIds,
  surfaceOf,
} from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { libraryFacets } from '../blocks/library-items.js';
import { withPartStyle } from '../blocks/part-library.js';
import { draftToState } from '../blocks/state.js';
import { colorName, describeSurface, withSurface } from '../blocks/surface.js';

import { garmentFlats } from './flat.js';
import { flatPainter, paintFor, shapePart } from './paint.js';
import { flatSvg } from './svg.js';

const shirtSpec = () =>
  patternSpecSchema.parse({
    family: 'top',
    audience: 'men',
    size: 'L',
    style: {
      topType: 'shirt',
      collar: 'shirt',
      closure: 'front_buttons',
      sleeve: 'long',
      cuff: 'shirt',
    },
  });
const striped = (spec = shirtSpec()) =>
  withSurface(
    withSurface(spec, 'main', null, {
      color: '#1e3a8a',
      print: { kind: 'stripes', colors: ['#ffffff'], scaleMm: 8 },
    }),
    'main',
    'collar',
    { color: '#ffffff', colorName: 'Optic white' },
  );

describe('colours, prints and fabrics (ADR-079)', () => {
  it('keeps the surface in the spec through redrafts, style changes and single-garment specs', () => {
    const spec = striped();
    expect(spec.surface?.main?.base?.print?.kind).toBe('stripes');
    expect(spec.surface?.main?.parts.collar?.color).toBe('#ffffff');
    expect(draftPattern(spec).spec.surface).toEqual(spec.surface);
    expect(withPartStyle(spec, 'main', 'sleeve', 'short').surface).toEqual(spec.surface);
    expect(garmentSpec(spec, 'main').surface).toEqual(spec.surface);
    expect(surfaceOf(spec.surface, 'main', 'collar')?.colorName).toBe('Optic white');
    expect(surfaceOf(spec.surface, 'main', 'sleeve')?.color).toBe('#1e3a8a');
  });

  it('leaves specs without colours (and their content) untouched', () => {
    const spec = shirtSpec();
    expect('surface' in spec).toBe(false);
    const cleared = withSurface(
      withSurface(spec, 'main', 'collar', { color: '#ffffff' }),
      'main',
      'collar',
      null,
    );
    expect('surface' in cleared).toBe(false);
  });

  it('lists fabric pictures so the design pins them', () => {
    const spec = withSurface(striped(), 'main', 'cuff', {
      fabricAssetId: 'ast_1',
      fabricName: 'Denim',
    });
    expect(surfaceAssetIds(spec.surface)).toEqual(['ast_1']);
  });

  it('paints each flat shape with its part, the rest with the garment', () => {
    const spec = striped();
    const pieces = draftToState(null, draftPattern(spec)).patternPieces;
    const { front } = garmentFlats(pieces, { overlap: 'right' });
    const paint = flatPainter(spec.surface!.main!)!;
    const collar = front.shapes.find((s) => shapePart(s) === 'collar')!;
    const body = front.shapes.find((s) => shapePart(s) === 'front')!;
    expect(paint(collar)).toEqual({ kind: 'solid', color: '#ffffff' });
    expect(paint(body).kind).toBe('pattern');
    const svg = flatSvg(front, { paint });
    expect(svg).toContain('<pattern id="paint-');
    expect(svg).toContain('fill="#ffffff"');
    // Same paint, same id: several flats on one page never clash.
    expect(paintFor(spec.surface!.main!.base)).toEqual(paint(body));
    expect(flatPainter(undefined)).toBeNull();
  });

  it('draws a fabric picture when there is a URL for it', () => {
    const p = paintFor(
      { color: null, colorName: null, print: null, fabricAssetId: 'ast_1', fabricName: null },
      (id) => `https://x/${id}.png`,
    );
    expect(p.kind === 'pattern' && p.marks[0]?.tag).toBe('image');
    expect(
      paintFor({
        color: '#111827',
        colorName: null,
        print: null,
        fabricAssetId: 'ast_1',
        fabricName: null,
      }),
    ).toEqual({ kind: 'solid', color: '#111827' });
  });

  it('puts colours into words for the tech pack and the looks', () => {
    const lines = describeSurface(
      withSurface(striped(), 'main', 'cuff', { fabricName: 'Cotton poplin 120 gsm' }),
    );
    expect(lines[0]).toMatch(
      /^whole garment — navy \(#1e3a8a\) ground with white \(#ffffff\) vertical stripes print/,
    );
    expect(lines).toContain('collar — solid Optic white (#ffffff)');
    expect(lines.some((l) => l.startsWith('cuff — fabric: Cotton poplin'))).toBe(true);
    expect(colorName('#20398a')).toBe('Navy');
  });

  it('makes colours and prints searchable in the library', () => {
    const f = libraryFacets(striped());
    expect(f.facets).toEqual(expect.arrayContaining(['print:stripes', 'color:navy']));
    expect(f.text).toContain('stripes');
    expect(f.text).toContain('navy');
  });
});
