'use client';

import { livenessSchema } from '@ai-designer/contracts';
import { modelFingerprint } from '@ai-designer/garment-model';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlertIcon } from 'lucide-react';

import { apiRequest } from '@/lib/api/client';

/**
 * Warns when the API server runs other code than this editor (ADR-081): its design schema differs,
 * so changes it does not understand would be refused ("would not change anything"). Usually an old
 * API process still running — restarting `pnpm dev` fixes it.
 */
export function useServerSkew() {
  const health = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => apiRequest('/v1/health', { schema: livenessSchema, signal }),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const data = health.data;
  if (!data) return null;
  if (data.model === modelFingerprint()) return null;
  return { startedAt: data.startedAt ?? null };
}

export function ServerSkewBanner() {
  const skew = useServerSkew();
  if (!skew) return null;
  return (
    <div
      role="alert"
      className="fixed top-12 left-1/2 z-50 flex max-w-[min(90vw,640px)] -translate-x-1/2 items-start gap-2 rounded-md border border-amber-500/60 bg-amber-50 px-3 py-2 text-[12px] text-amber-950 shadow-lg dark:bg-amber-950 dark:text-amber-50"
      data-testid="server-skew"
    >
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        The API server is running older code than this editor
        {skew.startedAt ? ` (started ${new Date(skew.startedAt).toLocaleString()})` : ''}, so some
        changes — like colours — cannot be saved. Stop every <code>pnpm dev</code> window (and any
        leftover Node process on port 4000), then start <code>pnpm dev</code> again.
      </span>
    </div>
  );
}
