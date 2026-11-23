'use client';

import type { SavePoint } from '@ai-designer/contracts';
import type { GarmentDesignState } from '@ai-designer/garment-model';
import { BookmarkIcon, GitCompareIcon, PencilIcon, Trash2Icon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toApiError } from '@/lib/api/errors';

import { useEditor, useEditorStore } from '../store-context';

import { compareStates } from './compare';
import { useAutoSavePoints, useSavePointList, useSavePoints } from './save-points-context';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const REASONS: Record<SavePoint['reason'], string> = {
  manual: 'manual',
  ai: 'auto · before AI',
  restore: 'auto · before restore',
  interval: 'auto · 10 min',
  leave: 'auto · on leave',
};

/** Next to the save chip: make a save point now, with an optional name (Enter confirms). */
export function SavePointButton() {
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit && !s.inspect);
  const { create } = useSavePoints();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (!canEdit) return null;
  const make = async () => {
    setBusy(true);
    await create({ name });
    setBusy(false);
    setName('');
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1 px-2 text-xs"
          title="Save point (Ctrl+S): a snapshot you can go back to — not a commit"
          data-testid="save-point-button"
        >
          <BookmarkIcon aria-hidden className="size-3.5" /> Save point
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-2 text-[12px]">
        <span className="font-medium">New save point</span>
        <Input
          autoFocus
          value={name}
          placeholder="Name (optional) — e.g. sleeve reshaped"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void make();
            }
          }}
          maxLength={120}
          data-testid="save-point-name"
        />
        <span className="text-[11px] text-muted-foreground">
          Kept until deleted. Ctrl+S makes one at once with the time and your last changes as its
          name.
        </span>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void make()}
          data-testid="save-point-confirm"
        >
          {busy ? 'Saving…' : 'Make save point'}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** History panel: the save points, newest first (R2). */
export function SavePointsSection() {
  const list = useSavePointList();
  const [auto, setAuto] = useAutoSavePoints();
  const items = list.data?.items ?? [];
  return (
    <section
      aria-label="Save points"
      className="flex flex-col gap-1 rounded-md border p-2"
      data-testid="save-points"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Save points</span>
        <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => setAuto(e.target.checked)}
            data-testid="save-points-auto"
          />
          Automatic
        </label>
      </div>
      <span className="text-[11px] text-muted-foreground">
        Snapshots of the working copy (Ctrl+S). Safer than undo, lighter than a commit.
      </span>
      {list.isPending ? (
        <span className="text-muted-foreground">Loading…</span>
      ) : !items.length ? (
        <span className="text-muted-foreground" data-testid="save-points-empty">
          None yet — press Ctrl+S.
        </span>
      ) : (
        <ol className="flex flex-col gap-1">
          {items.map((sp) => (
            <SavePointRow key={sp.id} sp={sp} />
          ))}
        </ol>
      )}
    </section>
  );
}

function SavePointRow({ sp }: { sp: SavePoint }) {
  const { restore, rename, remove, detail } = useSavePoints();
  const editor = useEditorStore();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit && !s.inspect);
  const busy = useEditor((s) => s.historyBusy);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [diff, setDiff] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toApiError(e).message);
    }
  };
  return (
    <li
      className="flex flex-col gap-1 rounded border px-2 py-1.5"
      data-testid="save-point"
      data-auto={sp.auto ? 'true' : 'false'}
    >
      {renaming !== null ? (
        <Input
          autoFocus
          value={renaming}
          maxLength={120}
          onChange={(e) => setRenaming(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setRenaming(null);
            if (e.key === 'Enter' && renaming.trim())
              void run(async () => {
                await rename(sp, renaming.trim());
                setRenaming(null);
              });
          }}
          data-testid="save-point-rename-input"
        />
      ) : (
        <span className="break-words font-medium" data-testid="save-point-name-text">
          {sp.name}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
        <span>{when(sp.createdAt)}</span>
        <Badge variant={sp.auto ? 'outline' : 'secondary'} className="h-4 px-1 text-[10px]">
          {REASONS[sp.reason]}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-1">
        {canEdit ? (
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            disabled={busy}
            onClick={() => void run(() => restore(sp))}
            data-testid="save-point-restore"
          >
            <Undo2Icon aria-hidden /> Restore
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs"
          onClick={() =>
            diff
              ? setDiff(null)
              : void run(async () => {
                  const d = await detail(sp);
                  setDiff(
                    compareStates(
                      d.state as unknown as GarmentDesignState,
                      editor.getState().display,
                    ),
                  );
                })
          }
          data-testid="save-point-compare"
        >
          <GitCompareIcon aria-hidden /> Compare
        </Button>
        {canEdit ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              aria-label="Rename"
              onClick={() => setRenaming(sp.name)}
              data-testid="save-point-rename"
            >
              <PencilIcon aria-hidden />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              aria-label="Delete"
              onClick={() => void run(() => remove(sp))}
              data-testid="save-point-delete"
            >
              <Trash2Icon aria-hidden />
            </Button>
          </>
        ) : null}
      </div>
      {diff ? (
        <ul className="list-disc pl-4 text-[11px]" data-testid="save-point-diff">
          {diff.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {error ? <span className="text-[11px] text-destructive">{error}</span> : null}
    </li>
  );
}
