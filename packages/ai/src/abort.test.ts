import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { replacementModel } from './abort.js';
import { healthFrom } from './catalog.js';
import { FAKE_SLOW_MARKER, FakeProvider } from './fake.js';
import { GeminiProvider } from './gemini.js';
import { type DiscoveredModel, modelChain } from './models.js';
import { routedProvider } from './router.js';
import { AiProviderError, type StructuredRequest } from './types.js';

/**
 * Time limits, the Stop button and retired models (ADR-088): a model that does not answer in time
 * is never asked again, a stopped run ends at once, a retired model hands over to its successor.
 */

const req: StructuredRequest<{ ok: boolean }> = {
  task: 'pattern_edit',
  system: 's',
  prompt: 'p',
  images: [],
  schema: z.object({ ok: z.boolean() }),
  shapeHint: '{"ok":true}',
};

/** A fetch that never answers (until aborted). */
function hangingFetch(): { fetch: typeof fetch; calls: () => number } {
  let n = 0;
  const f = ((_url: string, init?: RequestInit) => {
    n++;
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () =>
        reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })),
      );
    });
  }) as unknown as typeof fetch;
  return { fetch: f, calls: () => n };
}

const gemini = (f: typeof fetch, timeoutMs = 40) =>
  new GeminiProvider({
    apiKey: 'k',
    textModel: 'gemini-3.8-flash',
    imageModel: 'gemini-3.8-flash-image',
    timeoutMs,
    maxRetries: 2,
    fetch: f,
  });

describe('time limits and Stop (ADR-088)', () => {
  it('a timed-out Gemini call is reported as timeout and never retried', async () => {
    const h = hangingFetch();
    const err = await gemini(h.fetch)
      .generateStructured(req)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    expect((err as AiProviderError).kind).toBe('timeout');
    expect((err as AiProviderError).message).toMatch(/did not answer within/);
    expect(h.calls()).toBe(1);
  });

  it('stopping the run aborts the request and reports cancelled', async () => {
    const h = hangingFetch();
    const stop = new AbortController();
    const pending = gemini(h.fetch, 60_000)
      .generateStructured({ ...req, signal: stop.signal })
      .catch((e: unknown) => e);
    setTimeout(() => stop.abort(), 20);
    const err = (await pending) as AiProviderError;
    expect(err.kind).toBe('cancelled');
    expect(h.calls()).toBe(1);
  });

  it('the router moves on after a timeout and stops at once when cancelled', async () => {
    const tried: string[] = [];
    const p = routedProvider({
      chainFor: () => [
        { provider: 'gemini', model: 'slow' },
        { provider: 'gemini', model: 'fast' },
      ],
      create: (ref) =>
        new FakeProvider({
          pattern_edit: () => {
            tried.push(ref.model);
            if (ref.model === 'slow') throw new AiProviderError('timeout', 'slow', 'gemini');
            return { ok: true };
          },
        }),
      busyRetries: 2,
      busyWaitMs: 1,
      sleep: async () => undefined,
    });
    expect((await p.generateStructured(req)).data.ok).toBe(true);
    expect(tried).toEqual(['slow', 'fast']);

    const stop = new AbortController();
    const slow = routedProvider({
      chainFor: () => [
        { provider: 'fake', model: 'a' },
        { provider: 'fake', model: 'b' },
      ],
      create: () => new FakeProvider({ pattern_edit: () => ({ ok: true }) }),
      busyRetries: 0,
      busyWaitMs: 0,
    });
    const pending = slow
      .generateStructured({ ...req, prompt: `x ${FAKE_SLOW_MARKER}`, signal: stop.signal })
      .catch((e: unknown) => e);
    setTimeout(() => stop.abort(), 20);
    const err = (await pending) as AiProviderError;
    expect(err.kind).toBe('cancelled');
    expect(slow.history).toHaveLength(1);
  });

  it('a retired model hands over to the successor the vendor names', async () => {
    const msg =
      'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.8-flash for the latest features.';
    expect(replacementModel(msg)).toBe('gemini-3.8-flash');
    expect(replacementModel('Model not found')).toBeNull();
    const p = routedProvider({
      chainFor: () => [
        { provider: 'gemini', model: 'gemini-2.5-flash' },
        { provider: 'gemini', model: 'gemini-2.5-pro' },
      ],
      create: (ref) =>
        new FakeProvider({
          pattern_edit: () => {
            if (ref.model.startsWith('gemini-2.5'))
              throw new AiProviderError('model_unavailable', msg, 'gemini');
            return { ok: true };
          },
        }),
      busyRetries: 0,
      busyWaitMs: 0,
    });
    expect((await p.generateStructured(req)).data.ok).toBe(true);
    expect(p.history.map((h) => h.model)).toEqual(['gemini-2.5-flash', 'gemini-3.8-flash']);
  });

  it('models reported as retired are left out of the chain until they work again', () => {
    const model = (id: string): DiscoveredModel => ({
      provider: 'gemini',
      id,
      displayName: id,
      capabilities: ['text', 'vision', 'structured_output'],
      methods: ['generateContent'],
      inputTokenLimit: null,
      outputTokenLimit: null,
      stage: 'stable',
    });
    const catalog = ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.8-flash'].map(model);
    const t = new Date('2026-11-20T09:40:00Z');
    const health = healthFrom([
      {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        outcome: 'succeeded',
        createdAt: new Date(t.getTime() - 3600_000),
      },
      {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        outcome: 'failed',
        errorKind: 'model_unavailable',
        errorMessage: 'no longer available',
        createdAt: t,
      },
    ]);
    expect(health['gemini:gemini-2.5-flash']?.unavailable).toBe(true);
    const chain = modelChain({
      operation: 'pattern_interpretation',
      catalog,
      preference: { provider: 'gemini', model: 'gemini-2.5-flash' },
      health,
    });
    // Newest version first; the retired model is skipped even though it was the preference.
    expect(chain.map((c) => c.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash']);
  });
});
