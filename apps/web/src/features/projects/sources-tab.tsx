'use client';

import { type Asset } from '@ai-designer/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { DownloadIcon, FileImageIcon } from 'lucide-react';
import { useState } from 'react';

import { EmptyState, ErrorState, LoadingState } from '@/components/states/states';
import { Button } from '@/components/ui/button';
import { assetsApi } from '@/features/assets/api';
import { AssetThumbnail } from '@/features/assets/asset-thumbnail';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toastApiError } from '@/lib/api/toast-error';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

/** Sources (ADR-129): the pictures uploaded to this project and everything generated in it. */
const GROUPS = [
  { id: 'all', label: 'Everything' },
  { id: 'generated', label: 'Generated' },
  { id: 'uploaded', label: 'Uploaded' },
] as const;
type Group = (typeof GROUPS)[number]['id'];

const uploaded = (a: Asset) => a.provenance.sourceType === 'user_upload';

export function SourcesTab({ projectId }: { projectId: string }) {
  const { active } = useOrganization();
  const [group, setGroup] = useState<Group>('all');
  const filters = { projectId, status: 'ready' };
  const assets = useInfiniteQuery({
    queryKey: queryKeys.org(active.id).assets(filters),
    queryFn: ({ pageParam, signal }) =>
      assetsApi.list(active.id, filters, pageParam ?? undefined, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    // New pictures arrive from the editor and the generator, outside this page.
    staleTime: 0,
  });
  const items = assets.data?.pages.flatMap((p) => p.items) ?? [];
  const shown = items.filter(
    (a) => group === 'all' || (group === 'uploaded' ? uploaded(a) : !uploaded(a)),
  );
  const download = async (a: Asset) => {
    try {
      const { url } = await assetsApi.signedUrl(active.id, a.id, 'original');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toastApiError(err);
    }
  };
  if (assets.isPending) return <LoadingState />;
  if (assets.isError)
    return <ErrorState error={assets.error} onRetry={() => void assets.refetch()} />;
  if (!items.length)
    return (
      <EmptyState
        icon={<FileImageIcon />}
        title="No sources yet"
        description="Pictures you start a design from, and everything generated in this project (sketches, looks, tech packs), appear here."
      />
    );
  return (
    <div className="flex flex-col gap-3" data-testid="project-sources">
      <div className="flex gap-1.5" role="group" aria-label="Show">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={group === g.id}
            onClick={() => setGroup(g.id)}
            className={cn('h-7 rounded-md px-3 text-[12px]', choice(group === g.id))}
            data-testid={`sources-${g.id}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul
          className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3"
          aria-label="Sources"
        >
          {shown.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-1.5 rounded-lg border p-2"
              data-testid="source-card"
            >
              <AssetThumbnail orgId={active.id} asset={a} />
              <span className="truncate text-[13px] font-medium" title={a.fileName ?? a.displayId}>
                {a.fileName ?? a.displayId}
              </span>
              <span className="flex items-center justify-between text-xs text-muted-foreground">
                {uploaded(a) ? 'Uploaded' : 'Generated'} ·{' '}
                {new Date(a.createdAt).toLocaleDateString()}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Download ${a.fileName ?? a.displayId}`}
                  onClick={() => void download(a)}
                >
                  <DownloadIcon />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing here yet.</p>
      )}
      {assets.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          disabled={assets.isFetchingNextPage}
          onClick={() => void assets.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}
