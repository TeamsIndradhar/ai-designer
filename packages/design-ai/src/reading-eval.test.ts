import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FakeProvider } from '@ai-designer/ai';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import { readingCaseSetSchema, readingReport, scoreReading } from './reading-eval.js';
import { readDesign } from './reading.js';

const png = { mediaType: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71]) };
const set = readingCaseSetSchema.parse(
  JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../tests/eval/reading/cases.json'), 'utf8'),
  ),
);
const byId = (id: string) => set.cases.find((c) => c.id === id)!;
const read = (hint: string) =>
  readDesign({ images: [png], garmentHint: hint }, { provider: new FakeProvider(fakeResponders) });

describe('design reading evaluation (doc 14, part 4)', () => {
  it('the case set is valid and every expected pattern compiles', () => {
    expect(set.cases.length).toBeGreaterThanOrEqual(8);
    expect(new Set(set.cases.map((c) => c.id)).size).toBe(set.cases.length);
    for (const c of set.cases)
      for (const e of c.expect.elements) expect(() => new RegExp(e.match)).not.toThrow();
  });

  it('a faithful saree reading scores 100 %', async () => {
    const s = scoreReading(await read('saree with choli'), byId('saree_nivi'));
    expect(s.checks.filter((c) => !c.pass)).toEqual([]);
    expect(s.score).toBe(1);
  });

  it('a saree forced into a standard garment fails the checks', async () => {
    // The fake reads "top" garments when not told it is a saree — the old failure mode.
    const s = scoreReading(await read('top'), byId('saree_nivi'));
    expect(s.score).toBeLessThan(0.5);
    expect(s.checks.find((c) => c.name.startsWith('saree'))!.pass).toBe(false);
  });

  it('everyday sets keep scoring (no regression)', async () => {
    const s = scoreReading(await read('shirt and shorts set'), byId('shirt_shorts_set'));
    expect(s.score).toBe(1);
    expect(readingReport([{ ...s, title: 'Set' }])).toMatch(/Average: 100 %/);
  });
});
