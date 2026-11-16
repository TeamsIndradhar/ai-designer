import { describe, expect, it } from 'vitest';

import { pieceBounds, spreadPiece } from '../cad/path.js';

import { draftPattern } from './draft-pattern.js';
import {
  applyLibraryItem,
  facetSimilarity,
  libraryFacets,
  libraryPayload,
  libraryPreview,
} from './library-items.js';
import { draftToState } from './state.js';

const shirtSpec = (style = {}, size = 'L') =>
  draftPattern({
    family: 'top',
    audience: 'men',
    size,
    style: {
      topType: 'shirt',
      collar: 'shirt',
      closure: 'front_buttons',
      sleeve: 'long',
      cuff: 'shirt',
      ...style,
    },
  }).spec;
const stateOf = (spec: ReturnType<typeof shirtSpec>) => ({
  ...draftToState(null, draftPattern(spec)),
  patternSpec: spec,
});

describe('pattern library items (ADR-078)', () => {
  it('describes a garment and a part with searchable facets and readable names', () => {
    const spec = shirtSpec({ collar: 'mandarin' });
    const f = libraryFacets(spec);
    expect(f.facets).toEqual(
      expect.arrayContaining([
        'family:top',
        'audience:men',
        'collar:mandarin',
        'sleeve:long',
        'part:collar',
      ]),
    );
    expect(f.labels).toEqual(expect.arrayContaining(['Mandarin collar']));
    expect(f.text).toContain('mandarin');
    const collar = libraryFacets(spec, 'main', 'collar');
    expect(collar.facets).toContain('part:collar');
    expect(collar.facets).not.toContain('part:sleeve');
  });

  it('scores similar garments higher, never across families', () => {
    const a = libraryFacets(shirtSpec()).facets;
    const b = libraryFacets(shirtSpec({ sleeve: 'short' })).facets;
    const c = libraryFacets(
      shirtSpec({ collar: 'mandarin', sleeve: 'short', cuff: 'none', fit: 'relaxed' }),
    ).facets;
    const d = libraryFacets(
      draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }).spec,
    ).facets;
    expect(facetSimilarity(a, a).score).toBe(1);
    expect(facetSimilarity(a, b).score).toBeGreaterThan(facetSimilarity(a, c).score);
    expect(facetSimilarity(a, b).matched).toContain('collar:shirt');
    expect(facetSimilarity(a, d).score).toBe(0);
  });

  it('stores one garment of a set without its prefix, and a part alone', () => {
    const spec = draftPattern({
      family: 'top',
      audience: 'men',
      size: 'L',
      style: { collar: 'shirt' },
      garments: [{ key: 'trousers', family: 'trousers', style: {} }],
    }).spec;
    const pieces = draftToState(null, draftPattern(spec)).patternPieces;
    const trousers = libraryPayload(spec, pieces, 'trousers');
    expect(trousers.patternSpec.family).toBe('trousers');
    expect(trousers.patternSpec.garments).toEqual([]);
    expect(trousers.patternPieces.every((p) => !p.draft!.template.includes('.'))).toBe(true);
    expect(trousers.patternPieces.some((p) => p.draft!.template === 'trouser_front')).toBe(true);
    const collar = libraryPayload(spec, pieces, 'main', 'collar');
    expect(collar.patternPieces.map((p) => p.draft!.template).sort()).toEqual([
      'collar',
      'collar_stand',
    ]);
    expect(libraryPreview(pieces).length).toBeLessThanOrEqual(8);
  });

  it('puts a saved collar into another shirt: its style, its exact (edited) pieces, graded', () => {
    const src = shirtSpec({ collar: 'mandarin' }, 'M');
    const srcPieces = draftToState(null, draftPattern(src)).patternPieces;
    // The house mandarin collar: 10 mm taller than drafted.
    const band = srcPieces.find((p) => p.draft?.template === 'collar_band')!;
    const b = pieceBounds(band);
    const taller = spreadPiece(
      band,
      { point: { x: b.cx, y: b.y + b.height / 2 }, dir: { x: 1, y: 0 } },
      10,
    );
    const item = {
      ...libraryPayload(
        src,
        srcPieces.map((p) => (p.pieceId === band.pieceId ? taller : p)),
        'main',
        'collar',
      ),
      partId: 'collar' as const,
    };
    const target = shirtSpec({}, 'L');
    const out = applyLibraryItem(stateOf(target), target, 'main', item);
    expect(out.patternSpec.style.collar).toBe('mandarin');
    expect(out.patternSpec.size).toBe('L');
    expect(out.replaced).toBe(1);
    const put = out.patternPieces.find((p) => p.draft?.template === 'collar_band')!;
    expect(put.source).toBe('library');
    const drafted = draftToState(
      null,
      draftPattern(shirtSpec({ collar: 'mandarin' }, 'L')),
    ).patternPieces.find((p) => p.draft?.template === 'collar_band')!;
    // Graded to L (longer), still 10 mm taller than the drafted L band.
    expect(pieceBounds(put).width).toBeGreaterThan(pieceBounds(taller).width);
    expect(pieceBounds(put).height - pieceBounds(drafted).height).toBeGreaterThan(6);
    // The other parts follow the new collar (the stand of the shirt collar is gone).
    expect(out.patternPieces.some((p) => p.draft?.template === 'collar_stand')).toBe(false);
  });

  it('a saved garment replaces a garment of the same family only', () => {
    const src = shirtSpec({ sleeve: 'short', cuff: 'none' });
    const item = {
      ...libraryPayload(src, draftToState(null, draftPattern(src)).patternPieces),
      partId: null,
    };
    const target = shirtSpec();
    const out = applyLibraryItem(stateOf(target), target, 'main', item);
    expect(out.patternSpec.style.sleeve).toBe('short');
    expect(out.replaced).toBeGreaterThan(3);
    const dress = draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }).spec;
    expect(() => applyLibraryItem(stateOf(dress), dress, 'main', item)).toThrow(/cannot replace/);
  });
});
