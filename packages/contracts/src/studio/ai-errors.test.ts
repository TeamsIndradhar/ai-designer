import { describe, expect, it } from 'vitest';

import { aiErrorPolicy } from './ai-errors.js';

describe('AI error policy (ADR-090)', () => {
  it('offers Try again only when it can help', () => {
    expect(aiErrorPolicy('timeout')).toMatchObject({ category: 'transient', retry: true });
    expect(aiErrorPolicy('rate_limited').retry).toBe(true);
    expect(aiErrorPolicy('auth')).toMatchObject({ category: 'account', retry: false });
    expect(aiErrorPolicy('quota').retry).toBe(false);
    expect(aiErrorPolicy('refused')).toMatchObject({ category: 'safety', retry: false });
    expect(aiErrorPolicy('authorization_revoked').retry).toBe(false);
  });

  it('an unknown outcome is never re-run by itself but may be tried again by a person', () => {
    const p = aiErrorPolicy('outcome_unknown');
    expect(p).toMatchObject({ category: 'unknown', retry: true });
    expect(p.advice).toMatch(/may have been charged/);
  });

  it('unknown kinds get a generic, retryable answer', () => {
    expect(aiErrorPolicy(null)).toMatchObject({ category: 'request', retry: true });
    expect(aiErrorPolicy('something_new').retry).toBe(true);
  });
});
