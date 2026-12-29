'use client';

import type { TechPackKind } from '@ai-designer/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { studioApi } from '@/features/studio/api';
import { queryKeys } from '@/lib/query/keys';

import { useConversationUi } from '../patterns/conversation-store';
import { patternEditsApi } from '../patterns/pattern-edits-api';
import { ReferenceImages } from '../patterns/reference-images';
import { useEditor } from '../store-context';

/**
 * Generated tab (owner request): every output made for this design, newest first — the preview
 * looks with their pictures, the tech packs, body measurements and garment details documents —
 * with every earlier version one click away.
 */

const KINDS: { kind: TechPackKind; title: string }[] = [
  { kind: 'techpack', title: 'Tech packs' },
  { kind: 'body', title: 'Body measurements' },
  { kind: 'details', title: 'Garment details & sewing instructions' },
];

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const busy = (status: string) => status === 'queued' || status === 'running';

export function GeneratedPanel() {
  const { active } = useOrganization();
  const designId = useEditor((s) => s.meta.design.id);
  const looks = useQuery({
    queryKey: queryKeys.org(active.id).looks(designId),
    queryFn: ({ signal }) => studioApi.looks(active.id, designId, signal),
    refetchInterval: (q) => (q.state.data?.items.some((l) => busy(l.status)) ? 4000 : false),
  });
  const docs = useQuery({
    queryKey: [...queryKeys.org(active.id).looks(designId), 'generated-techpacks'],
    queryFn: ({ signal }) => studioApi.techPacks(active.id, designId, signal),
    refetchInterval: (q) => (q.state.data?.items.some((t) => busy(t.status)) ? 4000 : false),
  });
  const talks = useQuery({
    queryKey: queryKeys.org(active.id).conversations(designId),
    queryFn: ({ signal }) => patternEditsApi.conversations(active.id, designId, signal),
  });
  const drawn = (talks.data?.items ?? []).filter((c) => c.pictures.length);
  const lookItems = looks.data?.items ?? [];
  const docItems = docs.data?.items ?? [];
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-3 text-[12px]"
      data-testid="generated-panel"
    >
      <section className="flex flex-col gap-1.5">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Preview looks · {lookItems.length}
        </h3>
        {lookItems.length ? (
          lookItems.map((l) => (
            <div key={l.id} className="rounded-md border p-2" data-testid="generated-look">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {l.displayId} · {l.style === 'sketch' ? 'line sketch' : 'on a model'}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {l.revisionLabel} · {when(l.createdAt)}
                </span>
              </div>
              {busy(l.status) ? (
                <p className="animate-pulse text-muted-foreground">Drawing…</p>
              ) : l.status !== 'succeeded' ? (
                <p className="text-destructive">{l.error?.message ?? l.status}</p>
              ) : (
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {l.views
                    .filter((v) => v.assetId)
                    .map((v) => (
                      <a
                        key={`${v.garment ?? ''}-${v.view}`}
                        href={assetContentUrl(active.id, v.assetId!, 'original')}
                        target="_blank"
                        rel="noreferrer"
                        className="overflow-hidden rounded border bg-white"
                        title={v.view}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={assetContentUrl(active.id, v.assetId!, 'preview_1024')}
                          alt={`${l.displayId} ${v.view}`}
                          className="aspect-[3/4] w-full object-contain"
                        />
                      </a>
                    ))}
                </div>
              )}
            </div>
          ))
        ) : (
          <p className="text-muted-foreground">No looks yet.</p>
        )}
      </section>
      {drawn.length ? (
        <section className="flex flex-col gap-1.5" data-testid="generated-conversation">
          <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            From the AI conversation · {drawn.reduce((n, c) => n + c.pictures.length, 0)}
          </h3>
          {drawn.map((c) => (
            <div key={c.id} className="flex flex-col gap-1.5 rounded-md border p-2">
              <button
                type="button"
                className="truncate text-left font-medium text-primary hover:underline"
                title="Open the conversation"
                onClick={() => {
                  const ui = useConversationUi.getState();
                  ui.choose(designId, c.id);
                  ui.setOpen(true);
                }}
              >
                {c.title}
              </button>
              <ReferenceImages
                images={c.pictures.map((p) => ({
                  assetId: p.assetId,
                  label: p.title,
                  role: 'drawn by the AI',
                }))}
                className="grid-cols-3"
              />
            </div>
          ))}
        </section>
      ) : null}
      {KINDS.map(({ kind, title }) => {
        const items = docItems.filter((t) => (t.kind ?? 'techpack') === kind);
        return (
          <section key={kind} className="flex flex-col gap-1.5">
            <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              {title} · {items.length}
            </h3>
            {items.length ? (
              <ul className="flex flex-col divide-y rounded-md border">
                {items.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 px-2 py-1.5">
                    <Link
                      href={`/techpacks/${t.id}`}
                      className="font-medium text-primary hover:underline"
                      data-testid={`generated-${kind}`}
                    >
                      {t.displayId}
                    </Link>
                    <span className="text-[11px] text-muted-foreground">
                      {t.revisionLabel} · {when(t.createdAt)}
                    </span>
                    <span className="ml-auto text-[11px]">
                      {busy(t.status) ? (
                        <span className="animate-pulse text-muted-foreground">Building…</span>
                      ) : t.status !== 'succeeded' ? (
                        <span className="text-destructive">{t.status}</span>
                      ) : t.pdfAssetId ? (
                        <a
                          href={assetContentUrl(active.id, t.pdfAssetId, 'original')}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary hover:underline"
                        >
                          PDF
                        </a>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">None yet.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
