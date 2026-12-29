import { describe, expect, it } from 'vitest';

import { resolveWearer, wearerSaid } from './wearer.js';

describe('who a described garment is for (ADR-132)', () => {
  it.each([
    ['I need a shirt for men', 'men'],
    ["men's linen shirt with a mandarin collar", 'men'],
    ['A formal shirt for my husband', 'men'],
    ['gents kurta', 'men'],
    ['a red kurta for a woman', 'women'],
    ['Women’s shirt with a man-tailored collar', 'women'],
    ['boyfriend shirt for ladies', 'women'],
    ['a boyfriend shirt', null],
    ['party frock for my daughter', 'girls'],
    ['shirt for a 6 year old boy', 'boys'],
    ['school shirt for kids', 'boys'],
    ['a summer dress for a child', 'girls'],
    ['a shirt for men, not for women', 'men'],
    ['put it on a man instead of a woman', 'men'],
    ['change the model from a woman to a man', 'men'],
    ['Make the sleeves longer', null],
    ['a shirt', null],
    ['mandarin collar, contrast hem', null],
  ] as const)('%s → %s', (text, who) => {
    expect(wearerSaid(text)).toBe(who);
  });

  const at = (prompt: string, more: object = {}) =>
    resolveWearer({ prompt, step: 'women', stepChosen: false, ...more });

  it('the words win over step 1; a hand-picked wearer wins over the words', () => {
    expect(at('a shirt for men', { stepChosen: true })).toEqual({ wearer: 'men', why: 'said' });
    expect(at('a shirt for men', { picked: 'boys' })).toEqual({ wearer: 'boys', why: 'picked' });
  });

  it('without a word about it: a choice made in step 1, else what is usual for the garment', () => {
    expect(at('a white shirt', { stepChosen: true })).toEqual({ wearer: 'women', why: 'step' });
    expect(at('a white shirt')).toEqual({ wearer: 'men', why: 'garment' });
    expect(at('a shirt dress')).toEqual({ wearer: 'women', why: 'garment' });
    expect(at('a white dress shirt')).toEqual({ wearer: 'men', why: 'garment' });
    expect(at('something for summer', { garmentHint: 'sherwani' }).wearer).toBe('men');
    expect(at('a warm coat')).toEqual({ wearer: 'women', why: 'preset' });
    expect(at('a warm coat', { step: 'men' })).toEqual({ wearer: 'men', why: 'preset' });
  });
});
