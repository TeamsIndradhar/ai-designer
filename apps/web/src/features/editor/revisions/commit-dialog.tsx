'use client';

import { isEditable, type Project } from '@ai-designer/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalculatorIcon,
  CheckCircle2Icon,
  ClipboardListIcon,
  FileTextIcon,
  GitCommitHorizontalIcon,
  ReceiptTextIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useOrganization } from '@/features/organizations/organization-provider';
import { projectsApi } from '@/features/projects/api';
import {
  type ProjectDetails,
  ProjectDetailsFields,
  projectDetailsSchema,
  projectDetailsUpdate,
  toProjectDetails,
} from '@/features/projects/metadata-form';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';

import { TopLabel } from '../components/top-label';
import { selectHasUnsavedWork } from '../store';
import { useEditor, useEditorStore } from '../store-context';
import { useValidation } from '../validation/validation-context';

import { shortLabel } from './history-panel';
import { useRevisionsApi } from './use-revisions';

/** Where the work goes after the final commit (ADR-131). */
export type AfterCommit = 'order' | 'costing' | 'bom' | 'cost';
const NEXT = [
  { id: 'order', label: 'Production order', icon: ClipboardListIcon },
  { id: 'costing', label: 'Product costing', icon: CalculatorIcon },
  { id: 'bom', label: 'BoM and costing', icon: ReceiptTextIcon },
  { id: 'cost', label: 'Generate tech pack', icon: FileTextIcon },
] as const satisfies readonly { id: AfterCommit; label: string; icon: typeof FileTextIcon }[];

/** Opens the commit dialog; shown in the header and the history panel. */
export function CommitButton({
  size = 'sm',
  inBar = true,
  onNext,
}: {
  size?: 'sm' | 'default';
  /** In the top bar the words give way on narrow screens. */
  inBar?: boolean;
  /** Offers the next steps once committed, and opens the one picked. */
  onNext?: (step: AfterCommit) => void;
}) {
  const canCommit = useEditor((s) => s.meta.capabilities.canCommit);
  const uncommitted = useEditor((s) => s.server.hasUncommittedChanges);
  const pending = useEditor(selectHasUnsavedWork);
  const [open, setOpen] = useState(false);
  if (!canCommit) return null;
  return (
    <>
      <Button
        size={size}
        variant={uncommitted || pending ? 'default' : 'outline'}
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => setOpen(true)}
        aria-label="Final commit"
        title="Final commit: record the design as a new revision"
        data-testid="commit-button"
      >
        <GitCommitHorizontalIcon aria-hidden />{' '}
        {inBar ? <TopLabel main>Final commit</TopLabel> : 'Final commit'}
      </Button>
      {open ? (
        <CommitDialog onClose={() => setOpen(false)} {...(onNext ? { onNext } : {})} />
      ) : null}
    </>
  );
}

/**
 * CommitRevision (FR-PRJ-021…026): saves pending changes, shows what changed since the latest
 * revision (generated from the structural diff) and the validation snapshot, then creates the next
 * immutable revision. One idempotency key per dialog, so a retried click commits once. The project's
 * own details (name, style number, season…) can be completed in the same step (ADR-131).
 */
function CommitDialog({
  onClose,
  onNext,
}: {
  onClose: () => void;
  onNext?: (step: AfterCommit) => void;
}) {
  const { active, can } = useOrganization();
  const projectId = useEditor((s) => s.meta.project.id);
  const project = useQuery({
    queryKey: queryKeys.org(active.id).project(projectId),
    queryFn: ({ signal }) => projectsApi.get(active.id, projectId, signal),
  });
  const details = useForm<ProjectDetails>({
    resolver: zodResolver(projectDetailsSchema),
    ...(project.data ? { values: toProjectDetails(project.data) } : {}),
    resetOptions: { keepDirtyValues: true },
  });
  const mayEditProject = !!project.data && can('project.edit') && isEditable(project.data.status);
  const detailsChanged = details.formState.isDirty;
  const [committed, setCommitted] = useState<string | null>(null);
  const store = useEditorStore();
  const queryClient = useQueryClient();
  const api = useRevisionsApi();
  const designId = useEditor((s) => s.meta.design.id);
  const head = useEditor((s) => s.meta.headRevision);
  const [ready, setReady] = useState(false);
  const [description, setDescription] = useState('');
  const [key] = useState(() => globalThis.crypto.randomUUID());
  const [noChanges, setNoChanges] = useState<{ metadataOnly: boolean } | null>(null);

  // Everything typed so far must be saved before we describe or commit it.
  useEffect(() => {
    void store
      .getState()
      .flush()
      .then(() => setReady(true));
  }, [store]);

  const changes = useQuery({
    queryKey: [...queryKeys.org(active.id).compare(designId, head?.id ?? '', 'working'), 'commit'],
    queryFn: ({ signal }) => api.compare(head!.id, 'working', signal),
    enabled: ready && !!head,
    staleTime: 0,
  });

  /** Saves the project's details when they were changed; the commit only follows when this worked. */
  const saveDetails = async () => {
    if (!mayEditProject || !detailsChanged) return;
    const saved: Project = await projectsApi.update(
      active.id,
      projectId,
      projectDetailsUpdate(details.getValues(), project.data!.version),
    );
    queryClient.setQueryData(queryKeys.org(active.id).project(projectId), saved);
    details.reset(toProjectDetails(saved));
    setDetailsSaved(true);
    await queryClient.invalidateQueries({
      queryKey: [...queryKeys.org(active.id).all, 'projects'],
    });
  };
  const [detailsSaved, setDetailsSaved] = useState(false);

  const commit = useMutation({
    mutationFn: async (allowNoChanges: boolean) => {
      await saveDetails();
      return api.commit(
        {
          expectedVersion: store.getState().server.version,
          ...(description.trim() ? { summary: description.trim() } : {}),
          allowNoChanges,
        },
        key,
      );
    },
    onSuccess: async (res) => {
      toast.success(`Committed ${shortLabel(res.revision.displayId)}`, {
        description: 'The working copy now matches this revision.',
      });
      await store.getState().reloadFromServer();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.org(active.id).revisions(designId),
      });
      if (onNext) setCommitted(shortLabel(res.revision.displayId));
      else onClose();
    },
    onError: (e) => {
      const err = toApiError(e);
      // Someone else saved the project meanwhile: the latest version is loaded, the typed values stay.
      if (err.code === 'CONCURRENT_MODIFICATION') void project.refetch();
      if (err.code === 'NO_CHANGES') {
        setNoChanges({ metadataOnly: err.details?.metadataOnly === true });
        // The project may have a new name even though there was nothing to commit.
        void store.getState().reloadFromServer();
      }
    },
  });

  const unsaved = useEditor(selectHasUnsavedWork);
  const lines = changes.data?.summary ?? [];
  const semantic = changes.data?.entries.filter((e) => e.semantic).length ?? null;
  const validation = useValidation();
  const counts = validation.run?.counts ?? null;
  const error = commit.error ? toApiError(commit.error) : null;

  if (committed && onNext)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md" data-testid="commit-next">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2Icon className="size-5 text-status-confirmed" aria-hidden />
              {committed} committed
            </DialogTitle>
            <DialogDescription>The design is recorded. What next?</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {NEXT.map((n) => (
              <Button
                key={n.id}
                variant="outline"
                className="justify-start"
                onClick={() => {
                  onClose();
                  onNext(n.id);
                }}
                data-testid={`commit-then-${n.id}`}
              >
                <n.icon aria-hidden /> {n.label}
              </Button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Back to the design
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void details.handleSubmit(
              () => commit.mutate(false),
              () => (mayEditProject ? undefined : commit.mutate(false)),
            )();
          }}
        >
          <DialogHeader>
            <DialogTitle>Commit a new revision</DialogTitle>
            <DialogDescription>
              The working copy is saved automatically; committing records it as an immutable
              revision{head ? ` after ${shortLabel(head.displayId)}` : ''}. Earlier revisions never
              change.
            </DialogDescription>
          </DialogHeader>
          <section aria-label="Changes" className="flex flex-col gap-1 text-[13px]">
            <span className="font-medium">
              Changes{head ? ` since ${shortLabel(head.displayId)}` : ''}
            </span>
            {!ready || changes.isPending ? (
              <span className="text-muted-foreground">
                {!ready ? 'Saving your last changes…' : 'Working out what changed…'}
              </span>
            ) : changes.isError ? (
              <span className="text-muted-foreground">
                The change list is not available; you can still commit.
              </span>
            ) : lines.length ? (
              <ul
                className="max-h-40 list-disc overflow-auto pl-5 text-[12px]"
                data-testid="commit-changes"
              >
                {lines.map((l, i) => (
                  <li key={`${l}-${String(i)}`}>{l}</li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground" data-testid="commit-changes">
                Nothing about the garment changed
                {semantic === 0 ? ' (only editor or metadata changes)' : ''}.
              </span>
            )}
          </section>
          <FormField
            label="Description (optional)"
            hint="Shown first in the history; the change list above is added automatically."
          >
            <textarea
              value={description}
              maxLength={400}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border bg-transparent px-2 py-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </FormField>
          <section
            aria-label="Project details"
            className="flex flex-col gap-3 border-t pt-3"
            data-testid="commit-project"
          >
            <div>
              <h3 className="text-[13px] font-semibold">Project details</h3>
              <p className="text-[12px] text-muted-foreground">
                {project.isError
                  ? 'The project’s details could not be loaded; you can still commit.'
                  : project.data && !mayEditProject
                    ? 'You can view these details but not change them.'
                    : 'Complete what the tech pack, the factory and your team need to know. Saved together with the revision.'}
              </p>
            </div>
            {project.data ? (
              <ProjectDetailsFields form={details} disabled={!mayEditProject} />
            ) : project.isPending ? (
              <p className="animate-pulse text-[12px] text-muted-foreground">Loading…</p>
            ) : null}
          </section>
          <p className="text-[12px] text-muted-foreground" data-testid="commit-validation">
            Design structure validation
            {counts
              ? `${validation.stale ? ' (updating)' : ''}: ${counts.errors} blocking, ${counts.warnings} warnings, ${counts.manualReview} to review.`
              : ': not checked yet.'}{' '}
            The revision records it with its constraint set. Not production readiness.
          </p>
          {noChanges ? (
            <div role="alert" className="rounded-md border p-2 text-[12px]">
              {detailsSaved ? 'The project details are saved. ' : ''}
              Nothing about the garment changed since the latest revision.
              {noChanges.metadataOnly ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-2 h-6 text-xs"
                  disabled={commit.isPending}
                  onClick={() => commit.mutate(true)}
                >
                  Commit anyway
                </Button>
              ) : null}
            </div>
          ) : error ? (
            <p role="alert" className="text-[12px] text-destructive">
              {detailsSaved ? 'The project details are saved, but the commit failed: ' : ''}
              {error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || unsaved || commit.isPending}>
              {commit.isPending
                ? 'Committing…'
                : mayEditProject && detailsChanged
                  ? 'Save details and commit'
                  : 'Commit revision'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
