// @vitest-environment jsdom
import { onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useServerStatus, watchServer } from './server-status';

const answers = (...ups: boolean[]) => {
  const fn = vi.fn(async () => {
    const up = ups.length > 1 ? ups.shift() : ups[0];
    return { json: () => Promise.resolve({ up }) };
  });
  vi.stubGlobal('fetch', fn);
  return fn;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('watchServer', () => {
  it('says nothing when the API answers (a one-off failure)', async () => {
    answers(true);
    await watchServer();
    expect(useServerStatus.getState().down).toBe(false);
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('pauses queries while the API is away and resumes when it is back', async () => {
    vi.useFakeTimers();
    answers(false, false, true);
    const done = watchServer();
    await vi.advanceTimersByTimeAsync(100);
    expect(useServerStatus.getState().down).toBe(true);
    expect(onlineManager.isOnline()).toBe(false);
    await vi.advanceTimersByTimeAsync(6000);
    await done;
    expect(useServerStatus.getState().down).toBe(false);
    expect(onlineManager.isOnline()).toBe(true);
  });
});
