'use client';

import type { PatternLibraryItem, SavePatternLibraryItem } from '@ai-designer/contracts';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BuildingIcon, LockIcon, SearchIcon, SparklesIcon } from 'lucide-react';
import { type ReactNode, useDeferredValue, useState } from 'react';
import { toast } from 'sonner';

import { FormField } from '@/components/forms/form-field';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { newIdempotencyKey } from '@/features/library/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { Thumb } from '@/features/patterns/cad/part-library';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { OutfitDialog, OutfitThumb } from './outfit';
import { type PatternLibraryFilters, patternLibraryApi } from './pattern-library-api';

/**
 * Saved patterns (ADR-078): the organization's library of garments and parts — kept privately or
 * shared with everyone, saved by people or automatically from every AI-generated pattern. Shared
 * pieces for the Library page, the editor's Library tab and "start from the library".
 */

export const PART_TITLES: Record<string, string> = {
  collar: 'Collar',
  sleeve: 'Sleeve',
  cuff: 'Cuff',
  front: 'Front',
  back: 'Back',
  yoke: 'Yoke',
  skirt: 'Skirt',
  legs: 'Legs',
  waistband: 'Waistband',
  pocket: 'Pockets',
  hood: 'Hood',
  placket: 'Placket',
};

export const FAMILY_TITLES: Record<string, string> = {
  top: 'Tops & shirts',
  dress: 'Dresses',
  skirt: 'Skirts',
  trousers: 'Trousers & shorts',
  jumpsuit: 'Jumpsuits',
  jacket: 'Jackets',
  dungarees: 'Dungarees',
};

/** Saved items matching filters, page by page. */
export function useSavedPatterns(filters: PatternLibraryFilters, enabled = true) {
  const { active } = useOrganization();
  const q = useInfiniteQuery({
    queryKey: queryKeys.org(active.id).patternLibrary(filters),
    queryFn: ({ pageParam, signal }) =>
      patternLibraryApi.list(active.id, filters, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
  return { ...q, items: q.data?.pages.flatMap((p) => p.items) ?? [] };
}

export function useInvalidateLibrary() {
  const { active } = useOrganization();
  const qc = useQueryClient();
  return () =>
    qc.invalidateQueries({ queryKey: [...queryKeys.org(active.id).all, 'pattern-library'] });
}

/** A saved item: its pieces drawn, name, who can use it, where it came from. */
export function LibraryItemCard({
  item,
  actions,
  compact,
  outfit,
}: {
  item: PatternLibraryItem;
  actions?: ReactNode;
  compact?: boolean;
  /** Show the finished garment instead of its pieces (ADR-129). */
  outfit?: boolean;
}) {
  const outlines = item.preview.map((p) => ({ template: p.name, name: p.name, outline: p.points }));
  return (
    <article
      className={cn('flex flex-col gap-1 rounded-md border bg-background p-1.5', !compact && 'p-2')}
      data-testid="saved-item"
      aria-label={item.name}
    >
      {outfit ? (
        <OutfitThumb item={item} />
      ) : (
        <Thumb outlines={compact ? outlines.slice(0, 3) : outlines.slice(0, 5)} />
      )}
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <div className={cn('truncate font-medium', compact ? 'text-[11px]' : 'text-sm')}>
            {item.name}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
            <span>{item.displayId}</span>
            {item.scope === 'private' ? (
              <span className="inline-flex items-center gap-0.5" data-testid="saved-scope">
                <LockIcon className="size-2.5" /> Only you
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5" data-testid="saved-scope">
                <BuildingIcon className="size-2.5" /> Organization
              </span>
            )}
            {item.source === 'generated' ? (
              <span className="inline-flex items-center gap-0.5 text-violet-600">
                <SparklesIcon className="size-2.5" /> AI
              </span>
            ) : null}
            {item.usageCount ? <span>· used {item.usageCount}×</span> : null}
          </div>
        </div>
      </div>
      {!compact && item.tags.length ? (
        <div className="flex flex-wrap gap-1">
          {item.tags.slice(0, 4).map((t) => (
            <Badge key={t} variant="secondary" className="text-[10px]">
              {t}
            </Badge>
          ))}
        </div>
      ) : null}
      {actions ? <div className="flex flex-wrap gap-1">{actions}</div> : null}
    </article>
  );
}

/** "Save to library…": name, tags, and who can use it (only you, or everyone). */
export function SaveToLibraryDialog({
  open,
  onClose,
  title,
  defaultName,
  build,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  defaultName: string;
  /** The item to save (kind, part, payload…) — called when saving. */
  build: () => Omit<SavePatternLibraryItem, 'name' | 'tags' | 'scope'>;
}) {
  const { active, can } = useOrganization();
  const invalidate = useInvalidateLibrary();
  const canShare = can('artifact.publish');
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');
  const [scope, setScope] = useState<'private' | 'organization'>('private');
  const [key, setKey] = useState(newIdempotencyKey);
  const save = useMutation({
    mutationFn: () =>
      patternLibraryApi.save(
        active.id,
        {
          ...build(),
          name: name.trim() || defaultName,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          scope,
        },
        key,
      ),
    onSuccess: async (item) => {
      toast.success(`Saved “${item.name}” to the library`, {
        description: `${item.displayId} · ${item.scope === 'private' ? 'only you' : 'everyone in the organization'}`,
      });
      await invalidate();
      setName('');
      setTags('');
      setKey(newIdempotencyKey());
      onClose();
    },
  });
  const error = save.error ? toApiError(save.error).message : undefined;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="save-to-library">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              The pattern pieces themselves are saved — exactly as they are now — so they can be put
              into other designs and found by name, tags and style.
            </DialogDescription>
          </DialogHeader>
          <FormField label="Name" error={error}>
            <Input
              autoFocus
              value={name}
              maxLength={120}
              placeholder={defaultName}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField label="Tags (comma separated)">
            <Input
              value={tags}
              placeholder="house style, summer 27"
              onChange={(e) => setTags(e.target.value)}
            />
          </FormField>
          <fieldset className="flex flex-col gap-1.5 text-sm">
            <legend className="mb-1 text-sm font-medium">Who can use it</legend>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name="scope"
                checked={scope === 'private'}
                onChange={() => setScope('private')}
                data-testid="save-scope-private"
              />
              <span>
                Only me <span className="text-muted-foreground">— my private library</span>
              </span>
            </label>
            <label className={cn('flex items-start gap-2', !canShare && 'opacity-50')}>
              <input
                type="radio"
                name="scope"
                disabled={!canShare}
                checked={scope === 'organization'}
                onChange={() => setScope('organization')}
                data-testid="save-scope-organization"
              />
              <span>
                Everyone in {active.name}
                <span className="text-muted-foreground">
                  {canShare ? ' — shared library' : ' — needs a design lead (publish rights)'}
                </span>
              </span>
            </label>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending} data-testid="save-to-library-go">
              {save.isPending ? 'Saving…' : 'Save to library'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ALL = 'all';

/** The saved garments, or the saved parts: search, filter, look at, share, rename, remove. */
export function SavedPatternsBrowser({ kind }: { kind: 'garment' | 'part' }) {
  const { active, can } = useOrganization();
  const invalidate = useInvalidateLibrary();
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const [viewing, setViewing] = useState<PatternLibraryItem | null>(null);
  const [family, setFamily] = useState(ALL);
  const [part, setPart] = useState(ALL);
  const [scope, setScope] = useState<'all' | 'mine' | 'organization'>('all');
  const [source, setSource] = useState(ALL);
  const [sort, setSort] = useState<'recent' | 'popular' | 'name'>('recent');
  const filters: PatternLibraryFilters = {
    ...(q ? { q } : {}),
    kind,
    ...(family !== ALL ? { family } : {}),
    ...(part !== ALL ? { partId: part as PatternLibraryFilters['partId'] } : {}),
    scope,
    ...(source !== ALL ? { source: source as 'generated' | 'saved' } : {}),
    sort,
    limit: 24,
  };
  const saved = useSavedPatterns(filters);
  const [renaming, setRenaming] = useState<{ item: PatternLibraryItem; name: string } | null>(null);
  const act = useMutation({
    mutationFn: async ({
      item,
      op,
      name,
    }: {
      item: PatternLibraryItem;
      op: 'share' | 'remove' | 'rename';
      name?: string;
    }) => {
      if (op === 'share') return patternLibraryApi.share(active.id, item.id);
      if (op === 'remove') return patternLibraryApi.remove(active.id, item.id);
      return patternLibraryApi.rename(active.id, item.id, { name: name! });
    },
    onSuccess: async (_r, v) => {
      if (v.op === 'share') toast.success(`“${v.item.name}” is now shared with ${active.name}`);
      if (v.op === 'remove') toast.success(`Removed “${v.item.name}” from the library`);
      setRenaming(null);
      await invalidate();
    },
    onError: (e) => toast.error(toApiError(e).message),
  });
  const opts = (o: Record<string, string>) => [
    { value: ALL, label: 'All' },
    ...Object.entries(o).map(([value, label]) => ({ value, label })),
  ];
  return (
    <div className="flex flex-col gap-4" data-testid="saved-patterns">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-60 flex-1">
          <SearchIcon className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search names, tags and styles — “mandarin collar”, “PLB-0012”…"
            aria-label="Search the library"
          />
        </div>
        <Filter label="Garment" value={family} onChange={setFamily} options={opts(FAMILY_TITLES)} />
        {kind === 'part' ? (
          <Filter label="Part" value={part} onChange={setPart} options={opts(PART_TITLES)} />
        ) : null}
        <Filter
          label="Whose"
          value={scope}
          onChange={(v) => setScope(v as typeof scope)}
          options={[
            { value: 'all', label: 'Everything I can use' },
            { value: 'mine', label: 'Only mine (private)' },
            { value: 'organization', label: 'Shared with the organization' },
          ]}
        />
        <Filter
          label="Made by"
          value={source}
          onChange={setSource}
          options={opts({ generated: 'AI-generated', saved: 'Saved by people' })}
        />
        <Filter
          label="Sort"
          value={sort}
          onChange={(v) => setSort(v as typeof sort)}
          options={[
            { value: 'recent', label: 'Recent' },
            { value: 'popular', label: 'Most used' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </div>
      {saved.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : saved.items.length === 0 ? (
        <p
          className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"
          data-testid="saved-empty"
        >
          {kind === 'garment'
            ? 'Nothing found. Patterns generated by AI are saved here automatically; you can also save a garment from the pattern editor (Component library tab).'
            : 'Nothing found. Save a part, such as a collar or sleeve, from the pattern editor (Component library tab).'}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {saved.items.map((item) => (
            <LibraryItemCard
              key={item.id}
              item={item}
              outfit={kind === 'garment'}
              actions={
                <>
                  <span className="mr-auto text-[11px] text-muted-foreground">
                    {item.kind === 'part'
                      ? (PART_TITLES[item.partId ?? ''] ?? 'Part')
                      : (FAMILY_TITLES[item.family] ?? item.family)}
                  </span>
                  {kind === 'garment' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-xs"
                      onClick={() => setViewing(item)}
                      data-testid="saved-view"
                    >
                      View
                    </Button>
                  ) : null}
                  {item.scope === 'private' && item.mine && can('artifact.publish') ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-xs"
                      onClick={() => act.mutate({ item, op: 'share' })}
                      data-testid="saved-share"
                    >
                      Share
                    </Button>
                  ) : null}
                  {item.mine || can('artifact.edit') ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-xs"
                      onClick={() => setRenaming({ item, name: item.name })}
                    >
                      Rename
                    </Button>
                  ) : null}
                  {item.mine || can('artifact.delete') ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-xs text-destructive"
                      onClick={() => act.mutate({ item, op: 'remove' })}
                      data-testid="saved-remove"
                    >
                      Remove
                    </Button>
                  ) : null}
                </>
              }
            />
          ))}
        </div>
      )}
      {viewing ? <OutfitDialog item={viewing} onClose={() => setViewing(null)} /> : null}
      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (renaming?.name.trim())
                act.mutate({ item: renaming.item, op: 'rename', name: renaming.name.trim() });
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename {renaming?.item.displayId}</DialogTitle>
            </DialogHeader>
            <Input
              autoFocus
              value={renaming?.name ?? ''}
              maxLength={120}
              onChange={(e) => renaming && setRenaming({ ...renaming, name: e.target.value })}
            />
            <DialogFooter>
              <Button type="submit">Rename</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {saved.hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => void saved.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = `library-filter-${label.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div className="flex w-40 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <SimpleSelect id={id} value={value} onValueChange={onChange} options={options} />
    </div>
  );
}
