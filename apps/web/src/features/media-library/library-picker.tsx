'use client';

import type { LibraryItem, LibraryItemKind } from '@ai-designer/contracts';
import { SearchIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';

import { useLibraryItems } from './api';

/** The picture of a library entry (or its colour). */
export function LibraryPicture({ item, className }: { item: LibraryItem; className?: string }) {
  const { active } = useOrganization();
  return item.assetId ? (
    // eslint-disable-next-line @next/next/no-img-element -- authorized API stream
    <img
      src={assetContentUrl(active.id, item.assetId, 'preview_1024')}
      alt=""
      className={className ?? 'aspect-square w-full rounded-md border bg-white object-contain'}
    />
  ) : (
    <span
      className={className ?? 'block aspect-square w-full rounded-md border'}
      style={{ background: typeof item.data.color === 'string' ? item.data.color : undefined }}
      aria-hidden
    />
  );
}

/** Choosing a saved entry: a searchable grid of pictures. */
export function LibraryGrid({
  kinds,
  onPick,
  empty,
  types,
}: {
  kinds: readonly LibraryItemKind[];
  onPick: (item: LibraryItem) => void;
  empty: string;
  /** Materials: only these types. */
  types?: readonly string[];
}) {
  const [q, setQ] = useState('');
  const list = useLibraryItems(kinds, q);
  const items = types ? list.items.filter((i) => types.includes(String(i.data.type))) : list.items;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative">
        <SearchIcon className="absolute top-2 left-2.5 size-4 text-muted-foreground" aria-hidden />
        <Input
          className="pl-8"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name"
          aria-label="Search the library"
        />
      </div>
      {list.isError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {list.error.message}
        </p>
      ) : !items.length ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">
          {list.isPending ? 'Loading…' : q ? 'Nothing with that name.' : empty}
        </p>
      ) : (
        <ul className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto p-0.5 sm:grid-cols-4">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onPick(item)}
                className="flex w-full flex-col gap-1 rounded-lg border p-1.5 text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                data-testid="library-pick"
              >
                <LibraryPicture item={item} />
                <span className="truncate text-[12px] font-medium">{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          size="sm"
          variant="outline"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}

export function LibraryPickerDialog({
  title,
  description,
  onClose,
  ...grid
}: Parameters<typeof LibraryGrid>[0] & {
  title: string;
  description: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-2xl" data-testid="library-picker">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <LibraryGrid {...grid} />
      </DialogContent>
    </Dialog>
  );
}
