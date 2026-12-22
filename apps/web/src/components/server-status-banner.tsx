'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { useServerStatus } from '@/lib/api/server-status';

/** Shown while the API is starting or restarting (ADR-123); the page carries on by itself. */
export function ServerStatusBanner() {
  const down = useServerStatus((s) => s.down);
  const client = useQueryClient();
  const wasDown = useRef(false);
  useEffect(() => {
    // Back again: load what had failed while it was away.
    if (wasDown.current && !down)
      void client.refetchQueries({ predicate: (q) => q.state.status === 'error' });
    wasDown.current = down;
  }, [down, client]);
  if (!down) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[70] flex w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 items-center gap-2 rounded-lg border bg-background p-3 text-[13px] shadow-lg"
      data-testid="server-status"
    >
      <Loader2Icon className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
      <span>
        <strong>The server is starting.</strong> This page continues by itself in a moment — there
        is no need to reload.
      </span>
    </div>
  );
}
