'use client';

import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2Icon,
  FolderKanbanIcon,
  type LucideIcon,
  PlusIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';

import { PRIMARY_NAV } from '@/components/shell/nav-items';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/states/states';
import { Button } from '@/components/ui/button';
import { assetsApi } from '@/features/assets/api';
import { AssetThumbnail } from '@/features/assets/asset-thumbnail';
import { OutfitThumb } from '@/features/library/outfit';
import { useSavedPatterns } from '@/features/library/saved-patterns';
import { useOrganization } from '@/features/organizations/organization-provider';
import { projectsApi } from '@/features/projects/api';
import { CreateProjectDialog } from '@/features/projects/create-dialog';
import { ProjectStatusBadge } from '@/features/projects/status-badge';
import { systemApi } from '@/lib/api/endpoints';
import { queryKeys } from '@/lib/query/keys';

/** Home dashboard (ADR-129): recent work, the libraries, and whether the system is running. */

const LIBRARY_TEXT: Record<string, string> = {
  '/body-measurements': 'Size standards and your own charts',
  '/photos': 'Garment photos and sketches',
  '/fabrics': 'Fabrics with pictures and prices',
  '/materials': 'Buttons, zips, labels, trims',
  '/library': 'Collars, sleeves, pockets and other parts',
  '/saved-patterns': 'Whole garments ready to reuse',
  '/files': 'Everything uploaded or generated',
};

const RECENT = { sort: 'updated_desc' } as const;
const FILES = { status: 'ready' } as const;

export function HomeDashboard() {
  const { active, can } = useOrganization();
  const [createOpen, setCreateOpen] = useState(false);
  const projects = useQuery({
    queryKey: [...queryKeys.org(active.id).projects(RECENT), 'home'],
    queryFn: ({ signal }) => projectsApi.list(active.id, RECENT, undefined, signal),
  });
  const files = useQuery({
    queryKey: [...queryKeys.org(active.id).assets(FILES), 'home'],
    queryFn: ({ signal }) => assetsApi.list(active.id, FILES, undefined, signal),
  });
  const patterns = useSavedPatterns({ kind: 'garment', scope: 'all', sort: 'recent', limit: 6 });
  const recent = projects.data?.items.slice(0, 6) ?? [];
  const newProject = can('project.create') ? (
    <Button size="sm" onClick={() => setCreateOpen(true)}>
      <PlusIcon /> New project
    </Button>
  ) : null;
  return (
    <div className="flex flex-col" data-testid="home-dashboard">
      <PageHeader
        title="Home dashboard"
        description={`Recent work and libraries of ${active.name}.`}
        actions={newProject}
      />
      <div className="flex flex-col gap-8 p-6">
        <Block title="Recent projects" href="/projects" more="See all">
          {projects.isPending ? (
            <LoadingState />
          ) : projects.isError ? (
            <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
          ) : recent.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="home-projects">
              {recent.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/projects/${p.id}`}
                    className="flex h-full flex-col gap-1 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="truncate text-sm font-medium">{p.name}</span>
                      <ProjectStatusBadge status={p.status} />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {p.displayId} · updated {new Date(p.updatedAt).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<FolderKanbanIcon />}
              title="No projects yet"
              description="Create a project, then add your first design to it."
              action={newProject}
            />
          )}
        </Block>

        <Block title="Libraries">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-libraries">
            {PRIMARY_NAV.filter((n) => LIBRARY_TEXT[n.href]).map((n) => (
              <li key={n.href}>
                <LibraryTile
                  href={n.href}
                  icon={n.icon}
                  title={n.label}
                  text={LIBRARY_TEXT[n.href]!}
                />
              </li>
            ))}
          </ul>
        </Block>

        {patterns.items.length ? (
          <Block title="Recently saved patterns" href="/saved-patterns" more="See all">
            <ul
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
              data-testid="home-patterns"
            >
              {patterns.items.slice(0, 6).map((item) => (
                <li key={item.id} className="flex min-w-0 flex-col gap-1">
                  <OutfitThumb item={item} />
                  <span className="truncate text-[13px] font-medium" title={item.name}>
                    {item.name}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}

        {files.data?.items.length ? (
          <Block title="Recent files" href="/files" more="See all">
            <ul
              className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-8"
              data-testid="home-files"
            >
              {files.data.items.slice(0, 8).map((a) => (
                <li key={a.id} className="min-w-0">
                  <AssetThumbnail orgId={active.id} asset={a} />
                  <span
                    className="block truncate text-[11px] text-muted-foreground"
                    title={a.fileName ?? a.displayId}
                  >
                    {a.fileName ?? a.displayId}
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        ) : null}

        <SystemLine />
      </div>
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

function Block({
  title,
  href,
  more,
  children,
}: {
  title: string;
  href?: string;
  more?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {href ? (
          <Link href={href} className="text-[13px] text-primary hover:underline">
            {more}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function LibraryTile({
  href,
  icon: Icon,
  title,
  text,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  text: string;
}) {
  return (
    <Link
      href={href}
      className="flex h-full items-start gap-2.5 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="block text-[12px] text-muted-foreground">{text}</span>
      </span>
    </Link>
  );
}

/** One line: everything works, or what does not. */
function SystemLine() {
  const ready = useQuery({
    queryKey: queryKeys.system.readiness(),
    queryFn: ({ signal }) => systemApi.readiness(signal),
  });
  if (ready.isPending) return null;
  const down = ready.isError
    ? ['the server']
    : Object.entries(ready.data.checks)
        .filter(([, v]) => v !== 'ok')
        .map(
          ([k]) =>
            ({ database: 'database', redis: 'queue', objectStorage: 'file storage' })[k] ?? k,
        );
  return (
    <p
      className="flex flex-wrap items-center gap-1.5 border-t pt-4 text-[13px] text-muted-foreground"
      data-testid="home-system"
    >
      {down.length ? (
        <TriangleAlertIcon className="size-4 text-status-down" aria-hidden />
      ) : (
        <CheckCircle2Icon className="size-4 text-status-ok" aria-hidden />
      )}
      {down.length ? `Not working right now: ${down.join(', ')}.` : 'All systems are working.'}
      <Link href="/system" className="text-primary hover:underline">
        System status
      </Link>
    </p>
  );
}
