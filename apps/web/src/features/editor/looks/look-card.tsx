'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { studioApi } from '@/features/studio/api';
import { queryKeys } from '@/lib/query/keys';

import { useEditor } from '../store-context';

/**
 * The AI preview looks inside the editor (owner request S5): the newest finished look shows beside
 * the canvas, next to the sketch; the arrows step through every view of every finished look. A
 * look still being drawn says so.
 */

export function useLookViews() {
  const { active } = useOrganization();
  const designId = useEditor((s) => s.meta.design.id);
  const looks = useQuery({
    queryKey: queryKeys.org(active.id).looks(designId),
    queryFn: ({ signal }) => studioApi.looks(active.id, designId, signal),
    refetchInterval: (q) =>
      q.state.data?.items.some((l) => l.status === 'queued' || l.status === 'running')
        ? 4000
        : false,
  });
  const items = looks.data?.items ?? [];
  const views = useMemo(
    () =>
      items
        .filter((l) => l.status === 'succeeded')
        .flatMap((l) =>
          l.views
            .filter((v) => v.assetId)
            .map((v) => ({ assetId: v.assetId!, label: `${l.displayId} · ${v.view}` })),
        ),
    [items],
  );
  const drawing = items.some((l) => l.status === 'queued' || l.status === 'running');
  return { views, drawing };
}

export function LookCard({ views, drawing }: ReturnType<typeof useLookViews>) {
  const { active } = useOrganization();
  const [at, setAt] = useState(0);
  if (!views.length && !drawing) return null;
  const i = Math.min(at, Math.max(0, views.length - 1));
  const v = views[i];
  return (
    <section className="flex flex-col gap-1" aria-label="Preview look" data-testid="canvas-look">
      <div className="flex items-center justify-between text-[11px] font-medium">
        <span>Preview look</span>
        {views.length > 1 ? (
          <span className="flex items-center gap-0.5">
            <button
              type="button"
              className="rounded p-0.5 hover:bg-accent disabled:opacity-40"
              disabled={i === 0}
              onClick={() => setAt(i - 1)}
              aria-label="Previous look"
              data-testid="canvas-look-prev"
            >
              <ChevronLeftIcon className="size-3.5" />
            </button>
            <span className="text-muted-foreground">
              {i + 1}/{views.length}
            </span>
            <button
              type="button"
              className="rounded p-0.5 hover:bg-accent disabled:opacity-40"
              disabled={i >= views.length - 1}
              onClick={() => setAt(i + 1)}
              aria-label="Next look"
              data-testid="canvas-look-next"
            >
              <ChevronRightIcon className="size-3.5" />
            </button>
          </span>
        ) : null}
      </div>
      {v ? (
        <figure className="flex flex-col gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={assetContentUrl(active.id, v.assetId, 'preview_1024')}
            alt={v.label}
            className="w-full rounded-md border bg-white object-contain"
            data-testid="canvas-look-image"
          />
          <figcaption className="text-[11px] text-muted-foreground">{v.label}</figcaption>
        </figure>
      ) : null}
      {drawing ? (
        <p className="animate-pulse text-[11px] text-muted-foreground">Drawing a new look…</p>
      ) : null}
    </section>
  );
}
