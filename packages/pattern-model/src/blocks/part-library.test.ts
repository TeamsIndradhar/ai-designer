import { describe, expect, it } from 'vitest';

import { draftPattern } from './draft-pattern.js';
import {
  effectsLabel,
  libraryParts,
  partEffects,
  partFor,
  partInfo,
  partPieces,
  partOfTemplate,
  partPreview,
  partStyles,
  withPartStyle,
} from './part-library.js';

const shirt = () =>
  draftPattern({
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
  }).spec;

describe('part library (ADR-073)', () => {
  it('recognises parts from templates (also in a set)', () => {
    expect(partOfTemplate('collar')).toEqual({ id: 'collar', garment: 'main' });
    expect(partOfTemplate('collar_band')!.id).toBe('collar');
    expect(partOfTemplate('trousers.trouser_front')).toEqual({ id: 'legs', garment: 'trousers' });
    expect(partOfTemplate('sleeve_band')!.id).toBe('cuff');
    expect(partOfTemplate('mystery')).toBeNull();
  });

  it('offers the collar styles with the current one, and previews each', () => {
    const spec = shirt();
    const part = partInfo(spec, 'collar')!;
    expect(part.title).toBe('Collar');
    const [collar] = partStyles(spec, part);
    expect(collar!.current).toBe('shirt');
    expect(collar!.options.map((o) => o.value)).toContain('mandarin');
    const mand = partPreview(spec, part, 'collar', 'mandarin');
    expect(mand.length).toBeGreaterThan(0);
    const pp = partPreview(spec, part, 'collar', 'peter_pan');
    expect(pp.map((p) => p.template)).not.toEqual(mand.map((p) => p.template).concat(['x']));
    expect(partPreview(spec, part, 'collar', 'none')).toHaveLength(0);
  });

  it('changes the style of one garment of a set', () => {
    const spec = draftPattern({
      family: 'top',
      audience: 'men',
      size: 'L',
      style: { collar: 'shirt' },
      garments: [{ key: 'trousers', family: 'trousers', style: { leg: 'straight' } }],
    }).spec;
    const legs = partInfo(spec, 'trousers.trouser_front')!;
    expect(legs.garment).toBe('trousers');
    expect(legs.keys).toContain('leg');
    const next = withPartStyle(spec, 'trousers', 'leg', 'wide');
    expect(next.garments[0]!.style.leg).toBe('wide');
    expect(next.style.collar).toBe('shirt');
  });

  it('lists every part a garment offers, also ones it does not have yet', () => {
    const spec = draftPattern({ family: 'top', audience: 'women', size: 'M', style: {} }).spec;
    const ids = libraryParts(spec).map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(['collar', 'front', 'back', 'sleeve', 'cuff', 'pocket']),
    );
    expect(partPieces(spec, partFor(spec, 'main', 'collar'))).toEqual([]);
    expect(partPieces(spec, partFor(spec, 'main', 'sleeve')).length).toBeGreaterThan(0);
    const trousers = draftPattern({
      family: 'trousers',
      audience: 'men',
      size: 'L',
      style: {},
    }).spec;
    expect(libraryParts(trousers).map((p) => p.id)).toEqual(['legs', 'waistband', 'pocket']);
  });

  it('says what else a style changes in the garment (parts depend on each other)', () => {
    const spec = shirt();
    const collar = partInfo(spec, 'collar')!;
    // Notched lapels need a front facing and reshape the front; the stand goes.
    const notched = partEffects(spec, collar, 'collar', 'notched')!;
    expect(notched).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Front facing', change: 'added' }),
        expect.objectContaining({ name: 'Front', change: 'reshaped' }),
      ]),
    );
    // From the front's point of view the collar and its stand are other parts.
    const front = partInfo(spec, 'front')!;
    expect(partEffects(spec, front, 'collar', 'none')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Collar stand', change: 'removed' }),
      ]),
    );
    // Its own pieces are not "other" changes; the current style changes nothing.
    expect(partEffects(spec, collar, 'collar', 'shirt')).toEqual([]);
    const sleeve = partInfo(spec, 'sleeve')!;
    expect(effectsLabel(partEffects(spec, sleeve, 'cuff', 'none')!)).toMatch(/^Also removes Cuff/);
  });
});
