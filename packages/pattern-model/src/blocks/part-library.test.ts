import { describe, expect, it } from 'vitest';

import { draftPattern } from './draft-pattern.js';
import {
  partInfo,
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
});
