import { describe, expect, it } from 'vitest';

import { modelFingerprint } from './fingerprint.js';
import { patternSpecSchema } from './schema/pattern-spec.js';

describe('version skew between editor and server (ADR-081)', () => {
  it('fingerprints the design schema stably', () => {
    expect(modelFingerprint()).toMatch(/^[0-9a-z]{4,8}$/);
    expect(modelFingerprint()).toBe(modelFingerprint());
  });

  it('keeps pattern-spec fields it does not know (a newer editor’s data is never dropped)', () => {
    const spec = patternSpecSchema.parse({
      family: 'top',
      audience: 'men',
      size: 'L',
      fromTheFuture: { colour: '#ffffff' },
    });
    expect((spec as Record<string, unknown>)['fromTheFuture']).toEqual({ colour: '#ffffff' });
  });
});
