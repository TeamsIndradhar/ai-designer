import { onlineManager } from '@tanstack/react-query';
import { create } from 'zustand';

/**
 * Whether the API answers (ADR-123). When a request finds nobody there, the browser asks
 * `/api/server-status` until the API is back; meanwhile queries wait (react-query pauses them)
 * instead of failing again and again, and `ServerStatusBanner` says what is going on.
 */
export const useServerStatus = create<{ down: boolean }>(() => ({ down: false }));

const POLL_MS = 2500;
let watching = false;

async function isUp(): Promise<boolean> {
  try {
    const res = await fetch('/api/server-status', { cache: 'no-store' });
    return ((await res.json()) as { up?: boolean }).up === true;
  } catch {
    return false;
  }
}

/** A request failed without an answer from the API: check, and wait for it when it is away. */
export async function watchServer(): Promise<void> {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  try {
    while (!(await isUp())) {
      if (!useServerStatus.getState().down) {
        useServerStatus.setState({ down: true });
        onlineManager.setOnline(false);
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  } finally {
    watching = false;
    if (useServerStatus.getState().down) {
      onlineManager.setOnline(true);
      useServerStatus.setState({ down: false });
    }
  }
}
