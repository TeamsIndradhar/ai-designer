import { FakeProvider } from '@ai-designer/ai';
import { describe, expect, it } from 'vitest';

import { applyDesignConfig, designConfigSchema, notesWithConfig } from './design-config.js';
import { fakeResponders } from './fake-responders.js';
import { readSketch, type SketchClassification } from './sketch.js';

const png = { mediaType: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71]) };
const cfg = (x: object) => designConfigSchema.parse(x);
const c = (...g: [string, 'upper' | 'lower' | 'full'][]): SketchClassification =>
  ({
    gender: 'female',
    ageGroup: 'adult',
    ageYears: null,
    sections: [...new Set(g.map(([, s]) => s))],
    garments: g.map(([type, section]) => ({ type, section, label: type, confidence: 0.7 })),
    label: 'Western dress',
    views: [],
    confidence: 0.7,
    description: '',
  }) as SketchClassification;

describe('configuration at the start', () => {
  it('one piece: a top and a skirt become one dress; trousers make a jumpsuit', () => {
    const one = cfg({ pieces: 'one_piece' });
    expect(applyDesignConfig(c(['blouse', 'upper'], ['skirt', 'lower']), one).garments).toEqual([
      { type: 'dress', section: 'full', label: 'Western dress', confidence: 0.7 },
    ]);
    expect(
      applyDesignConfig(c(['top', 'upper'], ['trousers', 'lower']), one).garments[0]!.type,
    ).toBe('jumpsuit');
    expect(applyDesignConfig(c(['gown', 'full'], ['skirt', 'lower']), one).garments[0]!.type).toBe(
      'gown',
    );
  });

  it('upper / lower only keeps those garments; auto changes nothing', () => {
    const set = c(['shirt', 'upper'], ['shorts', 'lower']);
    expect(applyDesignConfig(set, cfg({ coverage: 'lower' })).garments.map((g) => g.type)).toEqual([
      'shorts',
    ]);
    expect(applyDesignConfig(set, cfg({}))).toBe(set);
  });

  it('the answers and the instructions go into the prompts', () => {
    const n = notesWithConfig(
      'knee length',
      cfg({ pieces: 'one_piece', construction: 'draped', prompt: 'Keep the asymmetric hem.' }),
    )!;
    expect(n).toMatch(/^knee length/);
    expect(n).toMatch(/ONE SINGLE PIECE/);
    expect(n).toMatch(/DRAPED/);
    expect(n).toMatch(/highest priority[\s\S]*Keep the asymmetric hem\./);
    expect(notesWithConfig(null, cfg({}))).toBeNull();
  });

  it('readSketch: one piece wins over a set; simple skips the design reading', async () => {
    const provider = new FakeProvider(fakeResponders);
    const one = await readSketch(
      { images: [png], garmentHint: 'shirt and shorts set', config: cfg({ pieces: 'one_piece' }) },
      { provider },
    );
    expect(one.classification.garments.map((g) => g.type)).toEqual(['romper']);
    expect(one.spec.family).toBe('jumpsuit');
    const simple = await readSketch(
      { images: [png], garmentHint: 'shirt and shorts set', config: cfg({ complexity: 'simple' }) },
      { provider },
    );
    expect(simple.designReading).toBeUndefined();
    expect(simple.classification.garments.map((g) => g.type)).toEqual(['shirt', 'shorts']);
  });
});
