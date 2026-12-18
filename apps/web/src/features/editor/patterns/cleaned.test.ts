import { materialChoiceSchema, materialSchema } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { cleaned } from './pattern-ui';

describe('cleaned (adding a material is not blocked by an old stored value)', () => {
  it('keeps a valid configuration as it is', () => {
    const c = cleaned(materialChoiceSchema, { model: 'female', production: { M: 10 } });
    expect(c?.model).toBe('female');
    expect(c?.production).toEqual({ M: 10 });
  });

  it('drops only the refused fields', () => {
    const c = cleaned(materialChoiceSchema, {
      model: 'female',
      production: { M: 10, 'a size label that is far too long': 5 },
      techpackSizes: ['L', 'another label that is far too long'],
      zipLengthCm: -3,
    });
    expect(c?.model).toBe('female');
    expect(c?.production).toEqual({ M: 10 });
    expect(c?.techpackSizes).toEqual(['L']);
    expect(c?.zipLengthCm).toBeNull();
  });

  it('cleans a material and gives up when a required field is wrong', () => {
    const ok = cleaned(materialSchema, {
      id: 'mtl_abcdef123',
      type: 'fabric',
      name: 'Cotton',
      currency: 'rupees',
    });
    expect(ok?.name).toBe('Cotton');
    expect(ok?.currency).toBeNull();
    expect(cleaned(materialSchema, { id: 'bad', type: 'fabric', name: 'Cotton' })).toBeNull();
    expect(cleaned(materialChoiceSchema, undefined)).toBeNull();
  });
});
