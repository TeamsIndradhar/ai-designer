import { FakeProvider } from '@ai-designer/ai';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import {
  designToSketchPrompt,
  fabricDesignPrompt,
  photoToSketchPrompt,
  promptDesignPrompt,
  promptTrail,
  type PromptVersion,
  suggestFromFabric,
  trailNotes,
} from './starts.js';

const image = { mediaType: 'image/png', data: new Uint8Array([1]) };

describe('starting points (ADR-066)', () => {
  it('a photo becomes a black-and-white line sketch of the garment only', () => {
    const p = photoToSketchPrompt({ garmentHint: 'dress', notes: 'back zip', views: 2 });
    expect(p).toContain('several views of the same outfit');
    expect(p).toContain('The user says it is: dress.');
    expect(p).toContain('Ignore the person, pose, background, lighting, colours and print');
    expect(p).toContain('BLACK LINES ONLY');
    expect(p).toContain('NO person');
    expect(p).toContain('draw each garment separately');
  });

  it('suggests garments for the chosen wearer, or decides the wearer', async () => {
    const provider = new FakeProvider(fakeResponders);
    const chosen = await suggestFromFabric({ images: [image], audience: 'men' }, { provider });
    expect(chosen.bestFor).toBeNull();
    expect(chosen.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(chosen.suggestions.every((s) => s.audience === 'men')).toBe(true);
    expect(provider.calls[0]!.prompt).toContain('for men');

    const auto = await suggestFromFabric({ images: [image], audience: null }, { provider });
    expect(auto.bestFor?.audience).toBe('girls');
    expect(auto.fabric.colors).toContain('navy');
    expect(auto.suggestions.map((s) => s.garmentType)).toContain('dress');
    expect(provider.calls[1]!.prompt).toContain('First decide who this fabric suits best');
  });

  it('draws the chosen design in the fabric, then its line sketch', async () => {
    const provider = new FakeProvider(fakeResponders);
    const { fabric, suggestions } = await suggestFromFabric(
      { images: [image], audience: 'girls' },
      { provider },
    );
    const s = suggestions[0]!;
    const design = fabricDesignPrompt(s, fabric);
    expect(design).toContain('tiered sundress');
    expect(design).toContain('a girl model');
    expect(design).toContain('navy, white');
    expect(design).toContain('square neckline');
    const sketch = designToSketchPrompt(s);
    expect(sketch).toContain('Details to keep: square neckline');
    expect(sketch).toContain('BLACK LINES ONLY');
  });
});

describe('from a prompt, picture by picture (ADR-129)', () => {
  const versions: PromptVersion[] = [
    { prompt: 'A red wrap dress', output: 'image', assetId: 'a', from: null },
    { prompt: 'Make it knee length', output: 'image', assetId: 'b', from: 0 },
    { prompt: 'Make it blue', output: 'image', assetId: 'c', from: 0 },
    { prompt: 'Add pockets', output: 'sketch', assetId: 'd', from: 2 },
  ];

  it('follows the versions a picture was made from, not the ones left behind', () => {
    expect(promptTrail(versions, 3)).toEqual(['A red wrap dress', 'Make it blue', 'Add pockets']);
    expect(promptTrail(versions, 0)).toEqual(['A red wrap dress']);
  });

  it('keeps the newest words when the notes get long', () => {
    const notes = trailNotes(['x'.repeat(990), 'Make it blue', 'Add pockets']);
    expect(notes.length).toBeLessThanOrEqual(1000);
    expect(notes).toContain('Then: Make it blue');
    expect(notes.endsWith('Then: Add pockets')).toBe(true);
  });

  it('a change names only what changes and keeps the rest', () => {
    const first = promptDesignPrompt({ output: 'image', trail: [], prompt: 'A red wrap dress' });
    expect(first).toContain('Description: A red wrap dress');
    const change = promptDesignPrompt({
      output: 'image',
      trail: ['A red wrap dress'],
      prompt: 'Make it blue',
    });
    expect(change).toContain('Change: Make it blue');
    expect(change).toContain('A red wrap dress');
    expect(change).toMatch(/Keep everything that is not mentioned/);
    expect(promptDesignPrompt({ output: 'sketch', trail: [], prompt: 'A kurta' })).toContain(
      'technical fashion flat',
    );
  });
});
