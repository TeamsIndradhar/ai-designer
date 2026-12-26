import { materialSchema, type PatternSpec } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { applyFabrics, closuresNeeded, type PartGroup } from './look-setup';

const spec = { family: 'top', audience: 'women', size: 'M', style: {} } as unknown as PatternSpec;
const striped = materialSchema.parse({
  id: 'mtl_abc123def456',
  type: 'fabric',
  name: 'Striped poplin',
  assetIds: ['a1'],
  color: '#1e3a8a',
});
const plain = materialSchema.parse({ id: 'mtl_pln123def456', type: 'fabric', name: 'Plain white' });
const groups: PartGroup[] = [
  { key: 'main:front', garment: 'main', part: 'front', title: 'Front' },
  { key: 'main:collar', garment: 'main', part: 'collar', title: 'Collar' },
];

describe('look setup (R5)', () => {
  it('writes one fabric into the garment, or a fabric per part group', () => {
    const base = { model: 'female' as const, buttons: null, zip: null, parts: {} };
    const one = applyFabrics(
      spec,
      { ...base, fabricMode: 'one', all: striped.id },
      [striped],
      groups,
    );
    expect(one.surface?.main?.base).toMatchObject({
      materialId: striped.id,
      fabricAssetId: 'a1',
      fabricName: 'Striped poplin',
      color: '#1e3a8a',
    });
    const many = applyFabrics(
      spec,
      {
        ...base,
        fabricMode: 'many',
        all: null,
        parts: { 'main:front': striped.id, 'main:collar': plain.id },
      },
      [striped, plain],
      groups,
    );
    expect(many.surface?.main?.parts.front?.fabricName).toBe('Striped poplin');
    expect(many.surface?.main?.parts.collar?.fabricName).toBe('Plain white');
    // Back to one fabric: the parts taken from materials follow it.
    const again = applyFabrics(
      many,
      { ...base, fabricMode: 'one', all: plain.id },
      [striped, plain],
      groups,
    );
    expect(again.surface?.main?.parts.front).toBeUndefined();
    expect(again.surface?.main?.base?.fabricName).toBe('Plain white');
  });

  it('asks for buttons when the pattern has button marks', () => {
    const none = closuresNeeded({ patternPieces: [], patternSpec: spec });
    expect(none).toEqual({ buttons: false, zip: false });
    const withButtons = closuresNeeded({
      patternPieces: [
        { markings: [{ kind: 'button', points: [{ x: 0, y: 0 }], label: null }] },
      ] as never,
      patternSpec: spec,
    });
    expect(withButtons.buttons).toBe(true);
  });
});
