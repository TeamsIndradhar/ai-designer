import { FakeProvider } from '@ai-designer/ai';
import { patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, pieceBounds } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import {
  checkStyleChanges,
  patternPromptPrompt,
  proposePatternEdit,
  styleVocabulary,
} from './pattern-edit.js';

const spec = patternSpecSchema.parse({
  family: 'top',
  audience: 'women',
  size: 'M',
  style: { sleeve: 'short' },
});
const state = patternDesignState(draftPattern(spec), { createdFrom: 'user' });
const pieces = state.patternPieces ?? [];
const provider = new FakeProvider(fakeResponders);

describe('ask the AI anywhere (U5, ADR-118)', () => {
  it('lists the style options with their allowed values', () => {
    const v = styleVocabulary();
    expect(v['sleeve']).toEqual(expect.arrayContaining(['short', 'long']));
    expect(v['neckline']).toEqual(expect.arrayContaining(['round', 'v_neck']));
  });

  it('builds a prompt for the whole garment or for the selected pieces', () => {
    const whole = patternPromptPrompt({
      description: 'blouse',
      pieces,
      markups: [],
      note: 'make it longer',
      prompt: { pieceIds: [], spec },
    });
    expect(whole).toContain('The designer asks: “make it longer”');
    expect(whole).toContain('Nothing is selected');
    const one = patternPromptPrompt({
      description: 'blouse',
      pieces,
      markups: [],
      note: 'make it longer',
      prompt: { pieceIds: [pieces[0]!.pieceId], spec },
    });
    expect(one).toContain(`They selected: “${pieces[0]!.name}”`);
  });

  it('turns "long sleeves" into a checked style change for the whole garment', async () => {
    const p = await proposePatternEdit(
      {
        description: 'blouse',
        pieces,
        markups: [],
        note: 'I want long sleeves',
        prompt: { pieceIds: [], spec },
      },
      [],
      { provider },
    );
    expect(p.styleChanges).toEqual([
      expect.objectContaining({ garment: 'main', key: 'sleeve', value: 'long' }),
    ]);
    expect(p.pieces).toEqual([]);
  });

  it('changes the outline of a selected piece when no option fits', async () => {
    const target = pieces.find((x) => !x.foldLine) ?? pieces[0]!;
    const p = await proposePatternEdit(
      {
        description: 'blouse',
        pieces,
        markups: [],
        note: 'a little longer please',
        prompt: { pieceIds: [target.pieceId], spec },
      },
      [],
      { provider },
    );
    expect(p.styleChanges).toEqual([]);
    expect(p.pieces).toHaveLength(1);
    expect(p.pieces[0]!.pieceId).toBe(target.pieceId);
    const before = pieceBounds(target);
    const after = Math.max(...p.pieces[0]!.path.map((n) => n.y));
    expect(after).toBeGreaterThan(before.y + before.height + 10);
  });

  it('refuses unknown options, impossible values and unknown garments', () => {
    const warnings: string[] = [];
    const ok = checkStyleChanges(
      spec,
      [
        { garment: 'main', key: 'sleeve', value: 'long' },
        { garment: 'main', key: 'sparkles', value: true },
        { garment: 'main', key: 'neckline', value: 'triangle' },
        { garment: 'cape9', key: 'fit', value: 'relaxed' },
        { garment: 'main', key: 'sleeve', value: 'short' },
      ],
      warnings,
    );
    // "short" is the current value: no change.
    expect(ok.map((c) => c.value)).toEqual(['long']);
    expect(warnings).toHaveLength(3);
  });
});
