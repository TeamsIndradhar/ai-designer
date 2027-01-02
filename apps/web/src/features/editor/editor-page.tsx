'use client';

import type { EditorState, RevisionSummary } from '@ai-designer/contracts';
import { peekRedo, TOOL_LABELS, zoomLabel } from '@ai-designer/editor-core';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  FileStackIcon,
  HandIcon,
  LockIcon,
  MousePointer2Icon,
  PrinterIcon,
  Redo2Icon,
  Undo2Icon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';

import { ErrorState, LoadingState } from '@/components/states/states';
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
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { editorApi } from './api';
import { SceneProvider } from './canvas/scene-context';
import { ConflictDialog } from './components/conflict-dialog';
import { SaveStatusChip } from './components/save-status';
import { ServerSkewBanner } from './components/server-skew';
import { TOP_MAIN_WORDS, TopLabel } from './components/top-label';
import { Placeholder, ToolButton, WorkspaceLayout } from './editor-workspace';
import { useEditorShortcuts } from './hooks/use-editor-shortcuts';
import { useUnsavedGuard } from './hooks/use-unsaved-guard';
import { LeftPanelContent, LeftPanelTabs } from './library/left-panel';
import { LookButton } from './looks/look-button';
import { messagesApi } from './messages/api';
import { MessagesProvider } from './messages/messages-context';
import { createMessagesStore, type MessagesStore } from './messages/messages-store';
import { PatternRightContent, PatternRightTabs } from './patterns/pattern-right-panel';
import { usePatternUi } from './patterns/pattern-ui';
import { PatternStatusBar, PatternUiProvider, PatternViewport } from './patterns/pattern-workspace';
import { CommitButton } from './revisions/commit-dialog';
import { HistoryButton } from './revisions/history-button';
import { RevisionInspector } from './revisions/revision-inspector';
import { useRevisionSnapshot } from './revisions/use-revisions';
import { RightPanelContent, RightPanelTabs } from './right-panel';
import { SavePointsProvider, useAutomaticSavePoints } from './save-points/save-points-context';
import {
  createEditorStore,
  type EditorStore,
  selectCanRedo,
  selectCanUndo,
  selectHasUnsavedWork,
  selectRedoLabel,
  selectUndoLabel,
} from './store';
import { EditorStoreProvider, useEditor, useEditorStore } from './store-context';
import { useTechPackDialogs } from './studio/generate-menu';
import { StudioViewport } from './studio/studio-viewport';
import { TechPackButton } from './studio/techpack-button';
import { ValidationProvider } from './validation/validation-context';
import { ValidationPanel, ValidationTabCount } from './validation/validation-panel';
import { WizardButton } from './wizard-button';

const revLabel = (r: RevisionSummary | null) =>
  r ? `R${String(r.revisionNumber).padStart(3, '0')}` : null;

/** `/projects/{projectId}/designs/{designId}` — the design editor workspace (I15). */
export function EditorPage({ projectId, designId }: { projectId: string; designId: string }) {
  const { active } = useOrganization();
  const router = useRouter();
  const query = useQuery({
    queryKey: queryKeys.org(active.id).editorState(designId),
    queryFn: ({ signal }) => editorApi(active.id, designId).loadState(signal),
    // The store owns the state once open; never refetch underneath it.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const wrongProject = query.data && query.data.design.projectId !== projectId;
  useEffect(() => {
    if (wrongProject && query.data)
      router.replace(`/projects/${query.data.design.projectId}/designs/${designId}`);
  }, [wrongProject, query.data, designId, router]);

  if (query.isPending || wrongProject)
    return (
      <div className="p-6">
        <LoadingState />
      </div>
    );
  if (query.isError)
    return (
      <div className="p-6">
        <ErrorState
          error={query.error}
          title="We couldn’t open this design"
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  return <EditorSession key={designId} orgId={active.id} initial={query.data} />;
}

function EditorSession({ orgId, initial }: { orgId: string; initial: EditorState }) {
  const [messages] = useState<MessagesStore>(() =>
    createMessagesStore(messagesApi(orgId, initial.design.id), { userId: initial.userId }),
  );
  const [store] = useState<EditorStore>(() => {
    // Pattern designs have a Messages panel (R3): notes go there instead of pop-ups; errors are
    // also shown as a toast so they are not missed.
    const panel = () => !!editor.getState().display.patternSpec;
    const editor: EditorStore = createEditorStore(initial, {
      api: editorApi(orgId, initial.design.id),
      notify: {
        error: (message, details) => {
          toast.error(message, details?.length ? { description: details.join(' ') } : {});
          if (panel())
            messages.getState().post({
              kind: 'error',
              topic: 'editor',
              text: [message, ...(details ?? [])].join(' '),
            });
        },
        info: (message) => {
          if (panel()) messages.getState().post({ kind: 'info', topic: 'editor', text: message });
          else toast.info(message);
        },
      },
    });
    return editor;
  });
  useEffect(() => () => store.getState().dispose(), [store]);
  // R2: undo survives a reload — rebuilt from this person's steps since the last commit.
  useEffect(() => {
    void store
      .getState()
      .loadUndoHistory()
      .then((n) => {
        if (!n) return;
        const text = `History restored after reload: undo steps back through ${n} earlier change${n === 1 ? '' : 's'}.`;
        if (store.getState().display.patternSpec)
          messages.getState().post({ kind: 'info', topic: 'history', text });
        else toast.info(text);
      });
  }, [store, messages]);
  return (
    <EditorStoreProvider store={store}>
      <MessagesProvider store={messages}>
        <SavePointsProvider orgId={orgId} designId={initial.design.id}>
          <SceneProvider>
            <ValidationProvider>
              <Editor />
            </ValidationProvider>
          </SceneProvider>
        </SavePointsProvider>
      </MessagesProvider>
    </EditorStoreProvider>
  );
}

function Editor() {
  useEditorShortcuts();
  useAutomaticSavePoints();
  useUnsavedGuard();
  const inspect = useEditor((s) => s.inspect);
  const patternFirst = useEditor((s) => !!s.display.patternSpec);
  if (patternFirst)
    return (
      <PatternUiProvider>
        <WorkspaceLayout
          header={<PatternHeader />}
          tools={null}
          hierarchy={null}
          viewport={<PatternViewport />}
          properties={<PatternRightContent />}
          propertiesHeader={<PatternRightTabs />}
          takeover={inspect ? <RevisionInspector inspect={inspect} /> : undefined}
          operations={null}
          statusBar={
            <>
              <PatternStatusBar />
              <DesignVersions />
            </>
          }
        />
        <ConflictDialog />
        <ServerSkewBanner />
      </PatternUiProvider>
    );
  return (
    <>
      <WorkspaceLayout
        header={<EditorHeader />}
        tools={<EditorTools />}
        hierarchy={<LeftPanelContent />}
        hierarchyHeader={<LeftPanelTabs />}
        viewport={<StudioViewport />}
        properties={<RightPanelContent />}
        propertiesHeader={<RightPanelTabs />}
        takeover={inspect ? <RevisionInspector inspect={inspect} /> : undefined}
        operations={<HistoryList />}
        validation={<ValidationPanel />}
        validationBadge={<ValidationTabCount />}
        jobs={<Placeholder>Generation jobs (I21).</Placeholder>}
        statusBar={
          <>
            <StatusBar />
            <DesignVersions />
          </>
        }
      />
      <ConflictDialog />
      <ServerSkewBanner />
    </>
  );
}

// ── header ───────────────────────────────────────────────────────────────────

function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Working copy vs latest revision vs approved revision (NFR-PRJ-013, FR-EDT-092). Shown small in
 * the status bar (V9, ADR-120) so the top strip stays simple.
 */
function DesignVersions() {
  const meta = useEditor((s) => s.meta);
  const version = useEditor((s) => s.server.version);
  const uncommitted = useEditor((s) => s.server.hasUncommittedChanges);
  const head = revLabel(meta.headRevision);
  const restoredId = useEditor((s) => s.server.restoredFromRevisionId);
  const restoredSnap = useRevisionSnapshot(restoredId);
  const restoredFrom = restoredId
    ? restoredSnap.data
      ? `R${String(restoredSnap.data.revisionNumber).padStart(3, '0')}`
      : 'an earlier revision'
    : null;
  const approved = revLabel(meta.approvedRevision);
  return (
    <span className="ml-auto flex items-center gap-1.5">
      {/* Working copy vs latest revision vs approved revision (NFR-PRJ-013, FR-EDT-092). */}
      <ul aria-label="Design versions" className="flex items-center gap-1.5">
        <li>
          <Hint label="The draft you are editing. Every change is saved here; it is not a revision.">
            <Badge variant="secondary" data-testid="working-copy-badge">
              Working copy · v{version}
              {uncommitted ? ' · changed' : ''}
            </Badge>
          </Hint>
        </li>
        <li>
          <Hint label="Latest saved revision (immutable)">
            <Badge variant="outline" data-testid="latest-revision-badge">
              Latest {head ?? '—'}
            </Badge>
          </Hint>
        </li>
        <li>
          <Hint label="Revision approved for development">
            <Badge variant="outline" data-testid="approved-revision-badge">
              {approved ? `Approved ${approved}` : 'Not approved'}
            </Badge>
          </Hint>
        </li>
      </ul>
      {restoredFrom ? (
        <Hint label="The working copy was restored from an earlier revision; commit to record it.">
          <Badge variant="outline" data-testid="restored-badge">
            Restored from {restoredFrom}
          </Badge>
        </Hint>
      ) : null}
    </span>
  );
}

/** The components editor's header (designs without patterns). */
function EditorHeader() {
  const meta = useEditor((s) => s.meta);
  return (
    <>
      <LeaveLink href={`/projects/${meta.project.id}`} label={`Back to ${meta.project.name}`} />
      <DesignName />
      <ReadOnlyBadge />
      <div className="ml-auto flex items-center gap-2">
        <SaveStatusConnected />
        <WizardButton />
        <TechPackButton />
        <CommitButton />
      </div>
    </>
  );
}

/**
 * The pattern editor's one top bar (owner's order of 2026-12-28, ADR-131): back, the name, undo / redo;
 * then preview look, final commit, production order, product costing, BoM and costing, purchase order,
 * generate tech pack, the prints, history.
 */
function PatternHeader() {
  const meta = useEditor((s) => s.meta);
  const { setPrinting } = usePatternUi();
  const work = useTechPackDialogs();
  const print = (what: 'actual' | 'overview', label: string, title: string, testId: string) => (
    <Button
      size="sm"
      variant="outline"
      className="h-7 gap-1 px-2 text-xs"
      aria-label={label}
      title={title}
      onClick={() => setPrinting(what)}
      data-testid={testId}
    >
      {what === 'actual' ? <PrinterIcon aria-hidden /> : <FileStackIcon aria-hidden />}
      <TopLabel>{label}</TopLabel>
    </Button>
  );
  return (
    <>
      <LeaveLink href={`/projects/${meta.project.id}`} label={`Back to ${meta.project.name}`} />
      <DesignName />
      <Separator orientation="vertical" className="mx-0.5 h-5" />
      <UndoRedo />
      <ReadOnlyBadge />
      <SaveStatusConnected />
      <div className={cn('ml-auto flex items-center gap-1.5', TOP_MAIN_WORDS)}>
        <LookButton />
        <CommitButton {...(work.show ? { onNext: work.show } : {})} />
        <Separator orientation="vertical" className="mx-0.5 h-5" />
        {work.order}
        {work.costing}
        {work.bom}
        {work.purchase}
        {work.generate}
        <Separator orientation="vertical" className="mx-0.5 h-5" />
        {print(
          'actual',
          'Print actual size',
          'Print at real size: A4 to A0, Letter, or your own paper size',
          'print-a4',
        )}
        {print(
          'overview',
          'Print view (A4)',
          'All pieces scaled down on 1–3 A4 sheets, with their sizes and seam lengths',
          'print-overview',
        )}
        <HistoryButton />
        {work.dialogs}
      </div>
    </>
  );
}

/** The design's name, short; the whole name opens out while the pointer is on it. */
function DesignName() {
  const name = useEditor((s) => s.meta.design.name);
  return (
    <h1
      title={name}
      tabIndex={0}
      className="max-w-32 shrink-0 truncate rounded text-[13px] font-semibold transition-[max-width] duration-200 outline-none hover:max-w-96 focus-visible:max-w-96 focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="design-name"
    >
      {name}
    </h1>
  );
}

function ReadOnlyBadge() {
  const meta = useEditor((s) => s.meta);
  if (meta.capabilities.canEdit) return null;
  return (
    <Hint
      label={
        meta.readOnlyReason === 'project_status'
          ? 'This project is not active, so its designs are read-only.'
          : 'You can view this design but not edit it.'
      }
    >
      <Badge variant="outline" className="gap-1" data-testid="read-only-badge">
        <LockIcon aria-hidden /> Read-only
      </Badge>
    </Hint>
  );
}

function SaveStatusConnected() {
  const save = useEditor((s) => s.save);
  const flush = useEditor((s) => s.flush);
  const openConflict = useEditor((s) => s.setConflictDialogOpen);
  return (
    <span className="flex items-center gap-1">
      <SaveStatusChip
        status={save.status}
        lastSavedAt={save.lastSavedAt}
        error={save.error}
        onRetry={() => void flush()}
        onResolve={() => openConflict(true)}
      />
    </span>
  );
}

/** In-app navigation guard (FR-PRJ-018): saves first; asks before leaving unsaved changes behind. */
function LeaveLink({ href, label }: { href: string; label: string }) {
  const store = useEditorStore();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const onClick = async (e: MouseEvent) => {
    if (!selectHasUnsavedWork(store.getState())) return;
    e.preventDefault();
    await store.getState().flush();
    if (selectHasUnsavedWork(store.getState())) setConfirming(true);
    else router.push(href);
  };
  return (
    <>
      <Button asChild variant="ghost" size="icon-sm" aria-label={label}>
        <Link href={href} onClick={(e) => void onClick(e)}>
          <ArrowLeftIcon />
        </Link>
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave with unsaved changes?</DialogTitle>
            <DialogDescription>
              Some changes are not saved yet. If you leave now they will be lost.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Stay
            </Button>
            <Button variant="destructive" onClick={() => router.push(href)}>
              Leave anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── toolbar ──────────────────────────────────────────────────────────────────

function UndoRedo() {
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const undoLabel = useEditor(selectUndoLabel);
  const redoLabel = useEditor(selectRedoLabel);
  const { undo, redo } = useEditor(useShallow((s) => ({ undo: s.undo, redo: s.redo })));
  return (
    <>
      <ToolButton
        icon={Undo2Icon}
        label="Undo"
        combo="mod+z"
        tooltip={undoLabel ? `Undo ${undoLabel}` : 'Undo'}
        disabled={!canUndo}
        onClick={() => void undo()}
      />
      <ToolButton
        icon={Redo2Icon}
        label="Redo"
        combo="mod+shift+z"
        tooltip={redoLabel ? `Redo ${redoLabel}` : 'Redo'}
        disabled={!canRedo}
        onClick={() => void redo()}
      />
    </>
  );
}

function EditorTools() {
  const tool = useEditor((s) => s.tool.active);
  const setTool = useEditor((s) => s.setTool);
  return (
    <>
      <ToolButton
        icon={MousePointer2Icon}
        label={TOOL_LABELS.select}
        combo="v"
        pressed={tool === 'select'}
        onClick={() => setTool('select')}
      />
      <ToolButton
        icon={HandIcon}
        label={TOOL_LABELS.pan}
        combo="h"
        pressed={tool === 'pan'}
        onClick={() => setTool('pan')}
      />
      <Separator orientation="vertical" className="mx-1 h-5" />
      <UndoRedo />
      <Separator orientation="vertical" className="mx-1 h-5" />
    </>
  );
}

// ── panels ───────────────────────────────────────────────────────────────────

function HistoryList() {
  const history = useEditor((s) => s.history);
  const lastOperation = useEditor((s) => s.lastOperation);
  const undoSteps = [...history.undo].reverse();
  const redoNext = peekRedo(history);
  if (!undoSteps.length && !history.redo.length)
    return <Placeholder>No changes in this session yet.</Placeholder>;
  return (
    <div className="p-2 text-[13px]">
      <ol aria-label="Undo history" className="flex flex-col gap-0.5">
        {[...history.redo].map((e) => (
          <li key={e.id} className="px-1 text-muted-foreground line-through">
            {e.label} {e === redoNext ? <span className="no-underline">(redo next)</span> : null}
          </li>
        ))}
        {undoSteps.map((e, i) => (
          <li key={e.id} className={cn('px-1', i === 0 && 'font-medium')}>
            {e.label}
          </li>
        ))}
      </ol>
      {lastOperation ? (
        <p className="mt-2 text-[11px] text-muted-foreground">
          Last saved operation {lastOperation.displayId}
        </p>
      ) : null}
    </div>
  );
}

function StatusBar() {
  const online = useEditor((s) => s.save.online);
  const selected = useEditor((s) => s.selection.ids.length);
  const zoom = useEditor((s) => zoomLabel(s.viewport));
  const tool = useEditor((s) => TOOL_LABELS[s.tool.active]);
  const pending = useEditor((s) => s.queue.queued.length + (s.queue.inFlight?.ops.length ?? 0));
  return (
    <>
      <span data-testid="connectivity">{online ? 'Online' : 'Offline — changes are kept'}</span>
      <span>{tool}</span>
      <span>{selected ? `${selected} selected` : 'Nothing selected'}</span>
      <span>Zoom {zoom}</span>
      {pending ? <span>{pending} pending</span> : null}
    </>
  );
}
