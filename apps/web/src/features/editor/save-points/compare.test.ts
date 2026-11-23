import { type GarmentDesignState, templates } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { compareStates } from './compare';
import { defaultName } from './save-points-context';

describe('save points (R2)', () => {
  it('compares a save point with now in plain words', () => {
    const base = templates.create('woven_shirt');
    expect(compareStates(base, structuredClone(base))).toEqual([
      'No difference: the design is as it was then.',
    ]);
    const then = { ...base, components: base.components.slice(1) } as GarmentDesignState;
    expect(compareStates(then, base)).toContain(
      `Parts: ${then.components.length} then, ${base.components.length} now`,
    );
  });

  it('names a save point after the time and the last distinct changes', () => {
    const name = defaultName(['Rename', 'Move Front', 'Rename', 'Add note', 'Cut', 'Join']);
    expect(name).toMatch(/ — Join, Cut, Add note \+2$/);
    expect(defaultName([])).toMatch(/ — no changes since the last one$/);
  });
});
