import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FakeProvider } from '@ai-designer/ai';
import { patternSpecSchema } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import {
  aiStepOutcome,
  EVAL_FEATURES,
  evalExpectationSchema,
  evalExpectationsSchema,
  failedScore,
  nearestTodayFamily,
  scoreSketchReading,
  scorecard,
  scorecardMarkdown,
  targetFamily,
  topMissingFeatures,
} from './sketch-eval.js';
import { readSketch } from './sketch.js';

const png = { mediaType: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71]) };
const samples = resolve(dirname(fileURLToPath(import.meta.url)), '../../../samples');

/** The fake provider answers "girls' party dress" (peter pan collar, puff sleeves, gathered skirt, bow). */
async function fakeDressReading() {
  return readSketch({ images: [png] }, { provider: new FakeProvider(fakeResponders) });
}

describe('sketch evaluation (G1, ADR-101)', () => {
  it('maps garment words to target and nearest families', () => {
    expect(targetFamily('t_shirt')).toBe('top');
    expect(targetFamily('gown')).toBe('dress');
    expect(targetFamily('lehenga')).toBe('lehenga');
    expect(nearestTodayFamily('lehenga')).toBe('skirt');
    expect(nearestTodayFamily('waistcoat')).toBe('jacket');
    expect(nearestTodayFamily('cape')).toBeNull();
    expect(nearestTodayFamily('dress')).toBe('dress');
    expect(() => targetFamily('spacesuit')).toThrow(/Unknown garment/);
  });

  it('scores a reading: audience, garments and each feature outcome', async () => {
    const a = await fakeDressReading();
    const exp = evalExpectationSchema.parse({
      id: 't/1',
      file: 't/1.jpg',
      tier: 'B',
      view: 'fig',
      description: 'party dress',
      audience: 'girls',
      garments: [{ family: 'frock' }, { family: 'dupatta' }],
      features: ['puff_sleeve', 'bow', 'mermaid'],
    });
    const s = scoreSketchReading(exp, a);
    expect(s.audience).toEqual({ expected: 'girls', read: 'girls', ok: true });
    // The dupatta is a textile item, not a pattern garment.
    expect(s.garments).toMatchObject({ expected: 1, read: 1, ok: true, matched: 1 });
    expect(s.features['puff_sleeve']).toBe('option');
    expect(s.features['bow']).toBe('flagged');
    expect(s.features['mermaid']).toBe('missing');
  });

  it('counts a feature named only in the description as described, not flagged', async () => {
    const a = await fakeDressReading();
    const b = {
      ...a,
      notes: [],
      garments: a.garments.map((g) => ({ ...g, details: [] })),
      reading: { ...a.reading, details: [], description: 'A mermaid gown' },
    };
    const exp = evalExpectationSchema.parse({
      id: 't/2',
      file: 't/2.jpg',
      tier: 'B',
      view: 'fig',
      description: '',
      audience: 'women',
      garments: [{ family: 'dress' }],
      features: ['mermaid'],
    });
    const s = scoreSketchReading(exp, b);
    expect(s.features['mermaid']).toBe('described');
    expect(s.audience.ok).toBe(false);
  });

  it('builds a scorecard per tier and lists the features most often dropped', async () => {
    const a = await fakeDressReading();
    const base = {
      file: 'x.jpg',
      view: 'fig',
      description: '',
      audience: 'girls' as const,
      garments: [{ family: 'dress' }],
    };
    const e1 = evalExpectationSchema.parse({
      ...base,
      id: 'a',
      tier: 'A',
      features: ['puff_sleeve'],
    });
    const e2 = evalExpectationSchema.parse({
      ...base,
      id: 'c',
      tier: 'C',
      features: ['cape', 'train'],
    });
    const scores = [scoreSketchReading(e1, a), failedScore(e2, 'busy')];
    const rows = scorecard(scores);
    expect(rows.map((r) => r.tier)).toEqual(['A', 'C', 'all']);
    expect(rows[0]).toMatchObject({ samples: 1, failed: 0, audienceOk: 1, familyRecall: 1 });
    expect(rows[1]).toMatchObject({ samples: 1, failed: 1, features: { missing: 2 } });
    expect(scorecardMarkdown(scores)).toMatch(/\| all \| 2 \| 1 \|/);
    expect(topMissingFeatures(scores)[0]).toMatchObject({ missing: 1, expected: 1 });
  });

  it('samples/expected.json is valid and every image exists', () => {
    const data = evalExpectationsSchema.parse(
      JSON.parse(readFileSync(resolve(samples, 'expected.json'), 'utf8')),
    );
    expect(data.samples.length).toBeGreaterThan(150);
    expect(new Set(data.samples.map((s) => s.id)).size).toBe(data.samples.length);
    for (const s of data.samples) expect(existsSync(resolve(samples, s.file)), s.file).toBe(true);
    // Every feature word list is a usable regex.
    for (const f of Object.values(EVAL_FEATURES)) expect(f.words.test('')).toBe(false);
  });
});

describe('AI recipe steps in the scorecard (ADR-111)', () => {
  it('counts the proposed steps and those the drafting engine applied', () => {
    const spec = patternSpecSchema.parse({
      family: 'skirt',
      audience: 'women',
      size: 'M',
      style: {
        skirt: 'a_line',
        recipe: [
          { id: 'ai1', piece: 'skirt_front', op: 'unfold', source: 'ai', status: 'proposed' },
          {
            id: 'ai2',
            piece: 'skirt_front',
            op: 'add_fullness',
            seam: 'nothere',
            amountMm: 50,
            source: 'ai',
            status: 'proposed',
          },
          { id: 'e1', piece: 'skirt_back', op: 'unfold' },
        ],
      },
    });
    expect(aiStepOutcome(spec)).toEqual({ proposed: 2, applied: 1 });
  });
});
