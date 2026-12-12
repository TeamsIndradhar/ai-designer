import { draftPattern, patternDesignState } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { bomBySize } from './techpack-bom.js';

/** G3 (ADR-105): gown materials in the BOM. */
describe('gown materials in the bill of materials', () => {
  it('lists the tulle petticoat, horsehair braid, elastic and boning with lengths per size', () => {
    const state = patternDesignState(
      draftPattern({
        family: 'dress',
        audience: 'women',
        size: 'M',
        style: {
          neckline: 'strapless',
          sleeve: 'none',
          skirt: 'ball_gown',
          length: 'floor',
          closure: 'back_zip',
        },
      }),
      { createdFrom: 'ai' },
    );
    const bom = bomBySize(state, {
      system: 'intl',
      baseSize: 'M',
      sizes: ['S', 'M', 'L'],
    } as never)!;
    const item = (name: string) => bom.rows.find((r) => r.item === name);
    expect(item('Tulle fabric')).toBeDefined();
    const braid = item('Horsehair braid')!;
    expect(braid.perSize).toHaveLength(3);
    // The hem of a floor-length ball gown: several metres, more in larger sizes.
    const m = braid.perSize.map((v) => Number.parseFloat(v));
    expect(m[1]).toBeGreaterThan(3);
    expect(m[2]).toBeGreaterThanOrEqual(m[0]!);
    expect(item('Boning')).toBeDefined();
  });

  it('adds elastic for an off-shoulder top line', () => {
    const state = patternDesignState(
      draftPattern({
        family: 'dress',
        audience: 'women',
        size: 'M',
        style: { neckline: 'off_shoulder', sleeve: 'short', closure: 'back_zip' },
      }),
      { createdFrom: 'ai' },
    );
    const bom = bomBySize(state, null)!;
    const elastic = bom.rows.find((r) => r.item === 'Elastic')!;
    expect(Number.parseFloat(elastic.perSize[0]!)).toBeGreaterThan(0.6);
  });
});
