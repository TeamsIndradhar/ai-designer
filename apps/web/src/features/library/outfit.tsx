'use client';

import type { PatternLibraryItem } from '@ai-designer/contracts';
import type { PatternPiece, PatternSpec } from '@ai-designer/garment-model';
import { flatPainter, garmentFlats, overlapFor } from '@ai-designer/pattern-model';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { assetContentUrl } from '@/features/assets/api';
import { designsApi } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { Thumb } from '@/features/patterns/cad/part-library';
import { FlatSvg } from '@/features/patterns/flat/flat-view';
import { fabricUrlFor } from '@/features/patterns/surface/surface-editor';
import { studioApi } from '@/features/studio/api';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { patternLibraryApi } from './pattern-library-api';

/**
 * What a saved garment looks like when it is made (ADR-129): the preview look of the design it was
 * saved from, or else the garment drawn from its own pattern pieces; plus the pictures that design
 * was made from. Everything is read with the viewer's own rights: a design they may not open simply
 * gives no pictures.
 */

const QUIET = { staleTime: 5 * 60_000, retry: false } as const;

/** The pictures of the newest finished look of the design, front first. */
function useLook(item: PatternLibraryItem) {
  const { active } = useOrganization();
  const id = item.sourceDesignId;
  const looks = useQuery({
    queryKey: queryKeys.org(active.id).looks(id ?? 'none'),
    queryFn: ({ signal }) => studioApi.looks(active.id, id!, signal),
    enabled: !!id,
    ...QUIET,
  });
  const pictures = useMemo(() => {
    const done = (looks.data?.items ?? []).filter(
      (l) => l.status === 'succeeded' && l.views.some((v) => v.assetId),
    );
    const look = done.find((l) => l.usedInTechPack) ?? done[0];
    return (look?.views ?? [])
      .filter((v) => v.assetId)
      .map((v) => ({ assetId: v.assetId!, label: `Preview look, ${v.view}` }));
  }, [looks.data]);
  return { pictures, loading: !!id && looks.isPending };
}

/** The saved pieces drawn as a sewn garment, front and back. */
function useFlats(item: PatternLibraryItem, enabled: boolean) {
  const { active } = useOrganization();
  const detail = useQuery({
    queryKey: [...queryKeys.org(active.id).patternLibrary(), 'item', item.id],
    queryFn: ({ signal }) => patternLibraryApi.get(active.id, item.id, signal),
    enabled,
    ...QUIET,
  });
  const flats = useMemo(() => {
    if (!detail.data) return null;
    const spec = detail.data.payload.patternSpec as unknown as PatternSpec;
    const pieces = detail.data.payload.patternPieces as unknown as PatternPiece[];
    try {
      return {
        ...garmentFlats(pieces, { overlap: overlapFor(spec.audience) }),
        paint: flatPainter(spec.surface?.main, fabricUrlFor(active.id)),
      };
    } catch {
      return null;
    }
  }, [detail.data, active.id]);
  return { flats, loading: enabled && detail.isPending };
}

const outlinesOf = (item: PatternLibraryItem) =>
  item.preview.map((p) => ({ template: p.name, name: p.name, outline: p.points }));

/** The outfit, small: for cards. */
export function OutfitThumb({ item, className }: { item: PatternLibraryItem; className?: string }) {
  const { active } = useOrganization();
  const look = useLook(item);
  const [failed, setFailed] = useState(false);
  const picture = failed ? undefined : look.pictures[0];
  const { flats, loading } = useFlats(item, !look.loading && !picture);
  const front = flats?.front.shapes.length ? flats.front : null;
  return (
    <div
      className={cn(
        'flex aspect-[4/5] items-center justify-center overflow-hidden rounded-md border bg-white p-1',
        className,
      )}
      data-testid="outfit-thumb"
      data-kind={picture ? 'look' : front ? 'flat' : look.loading || loading ? 'loading' : 'pieces'}
    >
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element -- authorized API stream
        <img
          src={assetContentUrl(active.id, picture.assetId, 'thumb_256')}
          alt={`${item.name}, finished outfit`}
          loading="lazy"
          className="size-full object-contain"
          onError={() => setFailed(true)}
        />
      ) : front ? (
        <div className="flex size-full items-center [&>svg]:max-h-full">
          <FlatSvg drawing={front} paint={flats!.paint} />
        </div>
      ) : look.loading || loading ? (
        <span className="size-full animate-pulse rounded bg-muted" aria-hidden />
      ) : (
        <Thumb outlines={outlinesOf(item).slice(0, 5)} />
      )}
    </div>
  );
}

type View = 'outfit' | 'reference' | 'drawing' | 'pieces';

/** The outfit, large: the finished outfit, the reference pictures, the drawing and the pieces. */
export function OutfitViewer({ item }: { item: PatternLibraryItem }) {
  const { active } = useOrganization();
  const look = useLook(item);
  const { flats, loading } = useFlats(item, true);
  const designId = item.sourceDesignId;
  const source = useQuery({
    queryKey: queryKeys.org(active.id).workingCopy(designId ?? 'none'),
    queryFn: ({ signal }) => designsApi.workingCopy(active.id, designId!, signal),
    enabled: !!designId,
    ...QUIET,
  });
  const references = useMemo(() => {
    const all = (source.data?.state.sources ?? []) as {
      assetId: string;
      role: string;
      label?: string | null;
    }[];
    return Array.isArray(all) ? all : [];
  }, [source.data]);
  const [view, setView] = useState<View>('outfit');
  const drawn = [flats?.front, flats?.back].filter((d) => d?.shapes.length);
  const tabs: { id: View; label: string }[] = [
    { id: 'outfit', label: 'Final outfit' },
    {
      id: 'reference',
      label: `Reference images${references.length ? ` (${references.length})` : ''}`,
    },
    { id: 'drawing', label: 'Front and back' },
    { id: 'pieces', label: 'Pattern pieces' },
  ];
  const pictures = (list: readonly { assetId: string; label: string }[]) => (
    <div className="grid grid-cols-2 gap-2">
      {list.map((p, i) => (
        <figure
          key={p.assetId}
          className={cn(
            'flex min-w-0 flex-col gap-1',
            list.length === 1 && 'col-span-2',
            i > 7 && 'hidden',
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- authorized API stream */}
          <img
            src={assetContentUrl(active.id, p.assetId, 'preview_1024')}
            alt={p.label}
            className="max-h-96 w-full rounded-md border bg-white object-contain"
          />
          <figcaption className="truncate text-[11px] text-muted-foreground">{p.label}</figcaption>
        </figure>
      ))}
    </div>
  );
  const flat = drawn.length ? (
    <div className="grid grid-cols-2 gap-2">
      {drawn.map((d) => (
        <figure key={d!.view} className="flex flex-col gap-1">
          <div className="rounded-md border bg-white p-2">
            <FlatSvg drawing={d!} paint={flats!.paint} />
          </div>
          <figcaption className="text-[11px] text-muted-foreground capitalize">
            {d!.view}
          </figcaption>
        </figure>
      ))}
    </div>
  ) : (
    <p className="text-[13px] text-muted-foreground">
      {loading ? 'Drawing…' : 'This garment cannot be drawn yet. See its pattern pieces.'}
    </p>
  );
  return (
    <section className="flex flex-col gap-3" aria-label={item.name} data-testid="outfit-viewer">
      <div className="flex flex-wrap gap-1" role="group" aria-label="What to show">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={view === t.id}
            onClick={() => setView(t.id)}
            className={cn('h-7 rounded-md px-2.5 text-[12px]', choice(view === t.id))}
            data-testid={`outfit-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {view === 'outfit' ? (
        look.pictures.length ? (
          pictures(look.pictures)
        ) : (
          <>
            {flat}
            {look.loading ? null : (
              <p className="text-[12px] text-muted-foreground">
                Drawn from the pattern. A preview look made in the editor is shown here instead.
              </p>
            )}
          </>
        )
      ) : view === 'reference' ? (
        references.length ? (
          pictures(references.map((r) => ({ assetId: r.assetId, label: r.label ?? r.role })))
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {designId && source.isPending
              ? 'Loading…'
              : 'No reference images: it was made without pictures, or you cannot open the design it came from.'}
          </p>
        )
      ) : view === 'drawing' ? (
        flat
      ) : (
        <div className="rounded-md border bg-background p-2">
          <Thumb outlines={outlinesOf(item)} />
          <p className="mt-1 text-[12px] text-muted-foreground">
            {item.preview.length} pieces: {item.preview.map((p) => p.name).join(', ')}
          </p>
        </div>
      )}
    </section>
  );
}

export function OutfitDialog({ item, onClose }: { item: PatternLibraryItem; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>{item.displayId}</DialogDescription>
        </DialogHeader>
        <OutfitViewer item={item} />
      </DialogContent>
    </Dialog>
  );
}
