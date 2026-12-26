import { patternSpecSchema } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { draftPattern } from './draft-pattern.js';
import {
  GARMENT_TYPE_GROUPS,
  garmentFamily,
  garmentTypeOf,
  withGarmentType,
} from './garment-types.js';
import { garmentName } from './resolve.js';
import { draftToState } from './state.js';

const dress = patternSpecSchema.parse({ family: 'dress', audience: 'women', size: 'M' });

describe('garment types (ADR-124)', () => {
  it('every type in the drop-down drafts and is still itself afterwards', () => {
    for (const g of GARMENT_TYPE_GROUPS)
      for (const { type } of g.types)
        for (const audience of ['women', 'boys'] as const) {
          const size = audience === 'boys' ? '8y' : 'M';
          const spec = withGarmentType({ ...dress, audience, size }, type);
          expect(spec.family, type).toBe(garmentFamily(type));
          expect(garmentTypeOf(spec), type).toBe(type);
          const drafted = draftPattern(patternSpecSchema.parse(spec));
          expect(draftToState(null, drafted).patternPieces.length, type).toBeGreaterThan(0);
          expect(garmentTypeOf(drafted.spec), type).toBe(type);
        }
  });

  it('dress, frock and gown are three garments', () => {
    const frock = withGarmentType(dress, 'frock');
    const gown = withGarmentType(frock, 'gown');
    expect([dress, frock, gown].map(garmentName)).toEqual(['Dress', 'Frock', 'Gown']);
    expect(frock.style).toMatchObject({ yoke: true, skirt: 'gathered' });
    // What the frock had set does not stay on the gown.
    expect(gown.style).toMatchObject({ yoke: false, skirt: 'a_line', length: 'floor' });
  });

  it('keeps the options of the garment within a family and drops the previous type’s own', () => {
    const hoodie = withGarmentType(dress, 'hoodie');
    expect(hoodie.style.hood).toBe(true);
    const blazer = withGarmentType(
      { ...hoodie, style: { ...hoodie.style, fit: 'oversized' } },
      'blazer',
    );
    expect(blazer.style).toMatchObject({ hood: false, ribbing: false, fit: 'oversized' });
  });

  it('a stored type gives way when the style becomes another garment', () => {
    const jeans = withGarmentType(dress, 'jeans');
    expect(garmentTypeOf({ ...jeans, style: { ...jeans.style, length: 'shorts' } })).toBe('shorts');
  });
});
