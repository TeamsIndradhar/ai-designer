'use client';

import { useQuery } from '@tanstack/react-query';
import { RibbonIcon } from 'lucide-react';
import { useState } from 'react';

import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';

import { libraryApi } from './api';
import { ArtifactCard } from './artifact-card';
import { ArtifactDetailDrawer } from './artifact-detail-drawer';

/**
 * Trim library (ADR-084): lace, piping, ribbon, ruffles… saved from the pattern editor with their
 * supplier, article and price per metre — yours and your organization's. Picked in the editor's
 * Trim tool; the tech pack prices them.
 */

const FILTER = { tag: 'trim' } as const;

export function TrimLibraryBrowser() {
  const { active } = useOrganization();
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: queryKeys.org(active.id).artifacts(FILTER),
    queryFn: ({ signal }) => libraryApi.list(active.id, FILTER, undefined, signal),
  });
  const items = (list.data?.items ?? []).filter((a) => a.trim);
  return (
    <div className="flex flex-col gap-3" data-testid="trim-library-page">
      {list.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !items.length ? (
        <div className="flex flex-col items-start gap-1 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          <RibbonIcon className="size-5" aria-hidden />
          <span>No trims saved yet.</span>
          <span>
            In the pattern editor, attach a trim (Sketch &amp; AI → Trim), add its supplier and
            price, and choose “Save to library”.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
          {items.map((a) => (
            <ArtifactCard key={a.id} artifact={a} onOpen={() => setOpen(a.id)} />
          ))}
        </div>
      )}
      {open ? <ArtifactDetailDrawer artifactId={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
