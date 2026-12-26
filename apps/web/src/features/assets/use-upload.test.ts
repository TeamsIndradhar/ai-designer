// @vitest-environment jsdom
import type { Asset } from '@ai-designer/contracts';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assetsApi } from './api';
import { MAX_CHECK_MS, SLOW_CHECK_MS, useUpload, WORKER_DOWN_TEXT } from './use-upload';

vi.mock('@ai-designer/contracts', async (orig) => {
  const real = await orig<Record<string, unknown>>();
  return {
    ...real,
    assetSchema: { safeParse: (v: unknown) => ({ success: true, data: v }) },
  };
});

const asset = (status: Asset['status']) =>
  ({ id: 'a1', status, rejectionReason: null }) as unknown as Asset;

/** Minimal XMLHttpRequest stand-in: the PUT answers with a quarantined asset. */
class FakeXhr {
  status = 200;
  responseText = '';
  upload = { onprogress: null as unknown };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  withCredentials = false;
  open() {}
  setRequestHeader() {}
  send() {
    this.responseText = JSON.stringify(asset('quarantined'));
    queueMicrotask(() => this.onload?.());
  }
}

describe('useUpload', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    // No SubtleCrypto: the checksum is skipped (it would run outside the fake clock).
    vi.stubGlobal('crypto', { randomUUID: () => 'req-1' });
    vi.spyOn(assetsApi, 'createUpload').mockResolvedValue({
      asset: asset('pending_upload'),
      uploadUrl: '/up',
      maxBytes: 1e6,
    } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says the worker may be down, then stops waiting, when a file is never checked', async () => {
    vi.spyOn(assetsApi, 'get').mockResolvedValue(asset('quarantined'));
    const { result } = renderHook(() => useUpload('org', { assetType: 'source_image' } as never));
    const file = new File(['x'], 'sketch.png', { type: 'image/png' });
    act(() => {
      void result.current.upload([file]);
    });

    await act(() => vi.advanceTimersByTimeAsync(SLOW_CHECK_MS + 4000));
    expect(result.current.items[0]?.phase).toBe('processing');
    expect(result.current.items[0]?.slow).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(MAX_CHECK_MS));
    expect(result.current.items[0]?.phase).toBe('failed');
    expect(result.current.items[0]?.error).toBe(WORKER_DOWN_TEXT);
  });

  it('becomes ready as soon as the worker has checked the file', async () => {
    vi.spyOn(assetsApi, 'get').mockResolvedValue(asset('ready'));
    const { result } = renderHook(() => useUpload('org', { assetType: 'source_image' } as never));
    act(() => {
      void result.current.upload([new File(['x'], 's.png', { type: 'image/png' })]);
    });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(result.current.items[0]?.phase).toBe('ready');
    expect(result.current.items[0]?.slow).toBeFalsy();
  });
});
