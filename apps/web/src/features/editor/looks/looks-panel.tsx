'use client';

import {
  aiErrorPolicy,
  type Look,
  type LookView,
  type LookViewImage,
} from '@ai-designer/contracts';
import { useQuery } from '@tanstack/react-query';
import { GitCompareIcon, Loader2Icon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { AiRunCalls, AiRunProgress } from '@/features/studio/ai-run';
import { studioApi } from '@/features/studio/api';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { RestoreDialog } from '../revisions/restore-dialog';
import { selectHasUnsavedWork } from '../store';
import { useEditor } from '../store-context';

const VIEW_LABEL: Record<LookView, string> = {
  front: 'Front',
  back: 'Back',
  left: 'Left',
  right: 'Right',
};

/** "Front", or "Shorts · Front" for a line sketch of one garment of a set. */
const caption = (look: Look, v: LookViewImage) =>
  look.style === 'sketch' && v.garmentName && new Set(look.views.map((x) => x.garment)).size > 1
    ? `${v.garmentName} · ${VIEW_LABEL[v.view]}`
    : VIEW_LABEL[v.view];
const viewTestId = (v: LookViewImage) =>
  v.garment && v.garment !== 'main' ? `look-view-${v.garment}-${v.view}` : `look-view-${v.view}`;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Looks tab of the pattern editor (ADR-064): every look preview of the design, newest first, each
 * with the revision whose patterns it shows. "Use these patterns" restores that revision into the
 * working copy (nothing is lost — commit afterwards to record it).
 */
export function LooksPanel() {
  const { active } = useOrganization();
  const designId = useEditor((s) => s.meta.design.id);
  const canRestore = useEditor((s) => s.meta.capabilities.canRestore);
  const canGenerate = useEditor((s) => s.meta.capabilities.canEdit);
  const base = useEditor((s) => s.server.baseRevisionId);
  const clean = useEditor((s) => !s.server.hasUncommittedChanges && !selectHasUnsavedWork(s));
  const restoredFrom = useEditor((s) => s.server.restoredFromRevisionId);
  const compare = useEditor((s) => s.compare);
  const [restoring, setRestoring] = useState<{ id: string; displayId: string } | null>(null);
  const [zoom, setZoom] = useState<{ look: Look; index: number } | null>(null);
  const looks = useQuery({
    queryKey: queryKeys.org(active.id).looks(designId),
    queryFn: ({ signal }) => studioApi.looks(active.id, designId, signal),
    refetchInterval: (q) =>
      q.state.data?.items.some((l) => l.status === 'queued' || l.status === 'running')
        ? 4000
        : false,
  });
  const items = looks.data?.items ?? [];
  // R5: the tech pack uses the look chosen for it, else the newest finished one.
  const forTechPack =
    items.find((l) => l.usedInTechPack && l.status === 'succeeded') ??
    items.find((l) => l.status === 'succeeded') ??
    null;
  const useInTechPack = async (id: string) => {
    await studioApi.useLookInTechPack(active.id, id);
    await looks.refetch();
  };

  if (looks.isPending)
    return <p className="p-3 text-[12px] text-muted-foreground">Loading looks…</p>;
  if (!items.length)
    return (
      <p className="p-3 text-[12px] text-muted-foreground" data-testid="looks-empty">
        No looks yet. Use <strong>Preview look</strong> at the top to see the garment sewn from
        these patterns — worn by a model, or as a line sketch of each garment.
      </p>
    );

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-2" data-testid="looks-panel">
      {items.map((look, i) => {
        const current = look.revisionId === base && clean;
        const restored = !current && look.revisionId === restoredFrom;
        const busy = look.status === 'queued' || look.status === 'running';
        return (
          <article
            key={look.id}
            className="flex flex-col gap-2 rounded-md border p-2 text-[12px]"
            data-testid="look-card"
            data-look-id={look.id}
          >
            <header className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{look.displayId}</span>
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                patterns {look.revisionLabel}
              </Badge>
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]" data-testid="look-kind">
                {look.style === 'sketch' ? 'line sketch' : 'on a model'}
              </Badge>
              {i === 0 ? (
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                  latest
                </Badge>
              ) : null}
              {current ? (
                <Badge className="h-5 px-1.5 text-[11px]" data-testid="look-current">
                  current patterns
                </Badge>
              ) : null}
              {forTechPack?.id === look.id ? (
                <Badge
                  variant="secondary"
                  className="h-5 px-1.5 text-[11px]"
                  data-testid="look-techpack"
                >
                  in the tech pack
                </Badge>
              ) : null}
              {restored ? (
                <Badge className="h-5 px-1.5 text-[11px]" data-testid="look-restored">
                  restored — commit to keep
                </Badge>
              ) : null}
              <span className="ml-auto text-muted-foreground">{when(look.createdAt)}</span>
            </header>
            {look.note ? <p className="text-muted-foreground">{look.note}</p> : null}
            {busy ? (
              <p className="flex items-center gap-1 text-muted-foreground" data-testid="look-stage">
                <Loader2Icon className="size-3 animate-spin" aria-hidden />
                {look.stage ?? 'Waiting…'}
              </p>
            ) : null}
            {busy ? (
              <AiRunProgress
                orgId={active.id}
                kind="looks"
                onUpdate={() => void looks.refetch()}
                id={look.id}
                showStage={false}
                canStop={canGenerate}
              />
            ) : null}
            {(look.status === 'failed' || look.status === 'cancelled') && look.error ? (
              <p role="alert" className="text-destructive">
                {look.status === 'cancelled' ? 'Stopped.' : look.error.message}
                {look.status === 'failed' && look.error.kind ? (
                  <span className="block text-[11px] text-muted-foreground">
                    {aiErrorPolicy(look.error.kind).advice}
                  </span>
                ) : null}
              </p>
            ) : null}
            {!busy && (i === 0 || look.status !== 'succeeded') ? (
              <AiRunCalls orgId={active.id} kind="looks" id={look.id} />
            ) : null}
            <div className="grid grid-cols-2 gap-1.5">
              {look.views.map((v, index) => (
                <figure key={`${v.garment ?? ''}-${v.view}`} className="flex flex-col gap-0.5">
                  {v.assetId ? (
                    <button
                      type="button"
                      className="overflow-hidden rounded border bg-white"
                      onClick={() => setZoom({ look, index })}
                      data-testid={viewTestId(v)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={assetContentUrl(active.id, v.assetId, 'preview_1024')}
                        alt={`${caption(look, v)} of ${look.displayId}`}
                        className="aspect-[3/4] w-full object-contain"
                      />
                    </button>
                  ) : (
                    <div
                      className={cn(
                        'flex aspect-[3/4] items-center justify-center rounded border border-dashed p-1 text-center text-[11px] text-muted-foreground',
                        busy && 'animate-pulse',
                      )}
                      title={v.note ?? undefined}
                    >
                      {busy ? 'drawing…' : (v.note ?? 'not drawn')}
                    </div>
                  )}
                  <figcaption className="text-center text-[11px] text-muted-foreground">
                    {caption(look, v)}
                  </figcaption>
                </figure>
              ))}
            </div>
            {look.status === 'succeeded' && forTechPack?.id !== look.id && canGenerate ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 w-fit px-1.5 text-xs"
                onClick={() => void useInTechPack(look.id)}
                data-testid="look-use-techpack"
              >
                Use in the tech pack
              </Button>
            ) : null}
            {!current && !restored ? (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-xs"
                  onClick={() => compare(look.revisionId, 'working')}
                >
                  <GitCompareIcon aria-hidden /> Compare with now
                </Button>
                {canRestore ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-xs"
                    onClick={() =>
                      setRestoring({ id: look.revisionId, displayId: look.revisionDisplayId })
                    }
                    data-testid="look-restore"
                  >
                    <Undo2Icon aria-hidden /> Use these patterns
                  </Button>
                ) : null}
              </div>
            ) : null}
          </article>
        );
      })}
      <RestoreDialog revision={restoring} onClose={() => setRestoring(null)} />
      {zoom ? <LookViewer {...zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}

function LookViewer({ look, index, onClose }: { look: Look; index: number; onClose: () => void }) {
  const { active } = useOrganization();
  const [shown, setShown] = useState(index);
  const current = look.views[shown];
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-3xl" data-testid="look-viewer">
        <DialogHeader>
          <DialogTitle>
            {look.displayId} · {current ? `${caption(look, current)} view` : ''}
          </DialogTitle>
          <DialogDescription>
            {look.style === 'sketch' ? 'Line sketch' : 'On a model'}, drawn from the patterns of{' '}
            {look.revisionLabel}
            {look.note ? ` — ${look.note}` : ''}. An AI illustration to judge the look, not a
            measured drawing.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1">
          {look.views.map((v, i) =>
            v.assetId ? (
              <Button
                key={`${v.garment ?? ''}-${v.view}`}
                size="sm"
                variant={i === shown ? 'default' : 'outline'}
                className="h-7 px-2 text-xs"
                onClick={() => setShown(i)}
              >
                {caption(look, v)}
              </Button>
            ) : null,
          )}
        </div>
        {current?.assetId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={assetContentUrl(active.id, current.assetId, 'preview_1024')}
            alt={`${caption(look, current)} of ${look.displayId}`}
            className="max-h-[70vh] w-full rounded border bg-white object-contain"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
