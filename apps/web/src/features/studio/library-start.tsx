'use client';

import type { PatternLibraryItem } from '@ai-designer/contracts';
import { useMutation } from '@tanstack/react-query';
import { SearchIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { newIdempotencyKey } from '@/features/designs/api';
import { OutfitViewer } from '@/features/library/outfit';
import { LibraryItemCard, useSavedPatterns } from '@/features/library/saved-patterns';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toApiError } from '@/lib/api/errors';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { studioApi } from './api';
import { BlockStart } from './block-start';

/**
 * From saved pattern library (ADR-078, ADR-129): the saved garments shown as finished outfits, or a
 * standard garment drafted without AI (the garment blocks, ADR-073).
 */
export function LibraryStart({ projectId }: { projectId: string }) {
  const [from, setFrom] = useState<'saved' | 'standard'>('saved');
  return (
    <section className="flex flex-col gap-3" aria-label="From saved pattern library">
      <h2 className="text-sm font-semibold">Step 3 — Pick a garment</h2>
      <div className="flex gap-1.5" role="group" aria-label="Pick from">
        {(
          [
            ['saved', 'Saved patterns'],
            ['standard', 'Standard garments'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={from === v}
            onClick={() => setFrom(v)}
            className={cn('h-8 rounded-md px-3 text-[12px]', choice(from === v))}
            data-testid={`library-from-${v}`}
          >
            {label}
          </button>
        ))}
      </div>
      {from === 'saved' ? (
        <SavedStart projectId={projectId} />
      ) : (
        <BlockStart projectId={projectId} />
      )}
    </section>
  );
}

/** Pick a saved garment, look at it, and start with its exact pieces. No AI call. */
function SavedStart({ projectId }: { projectId: string }) {
  const { active, can } = useOrganization();
  const router = useRouter();
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const saved = useSavedPatterns({
    kind: 'garment',
    scope: 'all',
    sort: 'popular',
    limit: 12,
    ...(q ? { q } : {}),
  });
  const [picked, setPicked] = useState<PatternLibraryItem | null>(null);
  const [name, setName] = useState('');
  const key = useRef(newIdempotencyKey());
  const create = useMutation({
    mutationFn: () =>
      studioApi.createBlockDesign(
        active.id,
        projectId,
        { name: name.trim() || picked!.name, patternSpec: {}, libraryItemId: picked!.id },
        key.current,
      ),
    onSuccess: ({ design }) => router.push(`/projects/${projectId}/designs/${design.id}`),
  });
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border p-4"
      aria-label="Saved patterns"
      data-testid="library-start"
    >
      <div className="relative">
        <SearchIcon className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input
          className="pl-8"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search saved garments — “oxford shirt”, “mandarin collar”, “wide leg”…"
          aria-label="Search saved garments"
        />
      </div>
      {saved.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {saved.isLoading
            ? 'Loading…'
            : 'No saved garments yet. Every AI-generated pattern lands here; you can also save garments from the pattern editor.'}
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="flex flex-col gap-3">
            <div
              className="grid grid-cols-2 content-start gap-2 sm:grid-cols-3 lg:grid-cols-4"
              role="listbox"
              aria-label="Saved garments"
            >
              {saved.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={picked?.id === item.id}
                  onClick={() => setPicked(item)}
                  className={cn(
                    'rounded-md text-left',
                    picked?.id === item.id && 'ring-2 ring-primary',
                  )}
                  data-testid="library-start-item"
                >
                  <LibraryItemCard item={item} compact outfit />
                </button>
              ))}
            </div>
            {saved.hasNextPage ? (
              <Button
                variant="outline"
                size="sm"
                className="self-center"
                disabled={saved.isFetchingNextPage}
                onClick={() => void saved.fetchNextPage()}
              >
                Load more
              </Button>
            ) : null}
          </div>
          <aside className="rounded-lg border bg-muted/20 p-3" aria-label="The garment you picked">
            {picked ? (
              <>
                <h3 className="mb-2 text-sm font-semibold">{picked.name}</h3>
                <OutfitViewer key={picked.id} item={picked} />
              </>
            ) : (
              <p className="text-[13px] text-muted-foreground">
                Pick a garment to see the finished outfit, its reference images and its pattern
                pieces.
              </p>
            )}
          </aside>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-60 flex-1 flex-col gap-1.5">
          <Label htmlFor="library-design-name">Design name</Label>
          <Input
            id="library-design-name"
            value={name}
            placeholder={picked?.name ?? ''}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button
          disabled={!picked || create.isPending || !can('design.create')}
          onClick={() => create.mutate()}
          data-testid="library-start-create"
        >
          {create.isPending ? 'Starting…' : 'Start from this garment'}
        </Button>
      </div>
      {create.error ? (
        <p className="text-sm text-destructive">{toApiError(create.error).message}</p>
      ) : null}
    </section>
  );
}
