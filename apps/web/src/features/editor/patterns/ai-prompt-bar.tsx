'use client';

import type { PatternEdit } from '@ai-designer/contracts';
import type { PatternSpec } from '@ai-designer/garment-model';
import { withEditedOutline } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, SparklesIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { create } from 'zustand';

import { Button } from '@/components/ui/button';
import { useOrganization } from '@/features/organizations/organization-provider';
import { useSketch } from '@/features/patterns/cad/sketch-store';
import { AiRunProgress } from '@/features/studio/ai-run';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';

import { useEditorNote } from '../messages/messages-context';
import { clock, useSavePoints } from '../save-points/save-points-context';
import { useEditor, useEditorStore } from '../store-context';

import { patternEditsApi } from './pattern-edits-api';
import { useChangePieces, usePatternUi, useRedraft } from './pattern-ui';

/**
 * Ask the AI anywhere (owner request U5, ADR-118): one prompt box above the pattern. Its scope is
 * the selection — nothing selected = the whole garment, one piece, or several (Ctrl / ⌘-click adds
 * pieces). The request is an explicit, metered AI run (`pattern.edit` in words); the answer is a
 * preview (style option changes or new outlines) that changes nothing until it is accepted.
 */

/** Pieces added to the selection with Ctrl / ⌘-click (the main selection is in `usePatternUi`). */
export const usePromptScope = create<{
  also: string[];
  toggle: (id: string) => void;
  clear: () => void;
}>((set) => ({
  also: [],
  toggle: (id) =>
    set((s) => ({ also: s.also.includes(id) ? s.also.filter((x) => x !== id) : [...s.also, id] })),
  clear: () => set({ also: [] }),
}));

const NO_EDITS: PatternEdit[] = [];

/** A style change applied to the spec (main garment or a set garment). */
function withStyleChanges(
  spec: PatternSpec,
  changes: { garment: string; key: string; value: unknown }[],
): PatternSpec {
  let next: PatternSpec = spec;
  for (const c of changes) {
    if (c.garment === 'main')
      next = { ...next, style: { ...next.style, [c.key]: c.value } as PatternSpec['style'] };
    else
      next = {
        ...next,
        garments: next.garments.map((g) =>
          g.key === c.garment
            ? { ...g, style: { ...g.style, [c.key]: c.value } as PatternSpec['style'] }
            : g,
        ),
      };
  }
  return next;
}

export function AiPromptBar() {
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const store = useEditorStore();
  const designId = useEditor((s) => s.meta.design.id);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const pieces = useEditor((s) => s.display.patternPieces) ?? [];
  const { selected } = usePatternUi();
  const also = usePromptScope((s) => s.also);
  const changePieces = useChangePieces();
  const redraft = useRedraft();
  const logNote = useEditorNote();
  const savePoints = useSavePoints();
  const sk = useSketch();
  const [text, setText] = useState('');
  const key = useRef(globalThis.crypto.randomUUID());

  const scope = [...new Set([selected, ...also].filter((x): x is string => !!x))].filter((id) =>
    pieces.some((p) => p.pieceId === id),
  );
  const names = scope.map((id) => pieces.find((p) => p.pieceId === id)?.name ?? 'piece');
  const scopeText = !scope.length
    ? 'Whole garment'
    : scope.length === 1
      ? names[0]!
      : `${names[0]} + ${scope.length - 1} more`;

  const editsKey = queryKeys.org(active.id).patternEdits(designId);
  const edits = useQuery({
    queryKey: editsKey,
    queryFn: ({ signal }) => patternEditsApi.list(active.id, designId, signal),
    refetchInterval: (q) =>
      q.state.data?.items.some((e) => e.status === 'queued' || e.status === 'running')
        ? 4000
        : false,
  });
  // Requests in words have no marks (the sketch panel shows the marked ones).
  const mine = (edits.data?.items ?? NO_EDITS).filter((e) => e.markupIds.length === 0);
  const current = mine.find((e) => !e.decision) ?? null;
  const ready = current?.status === 'succeeded' && current.proposal ? current : null;
  const failed = current && (current.status === 'failed' || current.status === 'cancelled');
  const running = current && (current.status === 'queued' || current.status === 'running');

  // The AI's new outlines are shown on the canvas while the proposal waits.
  useEffect(() => {
    if (ready?.proposal?.pieces.length)
      sk.set({ preview: ready.proposal.pieces.map((p) => ({ pieceId: p.pieceId, path: p.path })) });
    return () => {
      if (ready?.proposal?.pieces.length) sk.set({ preview: null });
    };
  }, [ready?.id]);

  const request = useMutation({
    mutationFn: async () => {
      // The server reads the pieces from the saved working copy.
      await store.getState().flush();
      return patternEditsApi.create(
        active.id,
        designId,
        { markupIds: [], note: text.trim(), pieceIds: scope },
        key.current,
      );
    },
    onSuccess: async () => {
      key.current = globalThis.crypto.randomUUID();
      setText('');
      await queryClient.invalidateQueries({ queryKey: editsKey });
    },
    onError: (e) => toast.error(`Could not ask the AI: ${toApiError(e).message}`),
  });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'applied' | 'discarded' }) =>
      patternEditsApi.decide(active.id, id, decision),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: editsKey }),
  });

  const accept = async () => {
    const proposal = ready?.proposal;
    if (!ready || !proposal) return;
    // R2: the design before an AI change is kept as an automatic save point.
    await savePoints.create({
      auto: true,
      reason: 'ai',
      quiet: true,
      name: `${clock()} — before an AI request`,
    });
    const latest = store.getState().display;
    if (proposal.styleChanges.length && latest.patternSpec) {
      // A style change redrafts every piece, so joined pieces follow (U5).
      redraft(
        withStyleChanges(latest.patternSpec, proposal.styleChanges),
        `AI: ${proposal.styleChanges.map((c) => c.label).join(', ')}`.slice(0, 120),
      );
    } else {
      const byId = new Map((latest.patternPieces ?? []).map((p) => [p.pieceId, p]));
      const upsert = proposal.pieces
        .map((p) => {
          const base = byId.get(p.pieceId);
          return base ? withEditedOutline(base, p.path) : null;
        })
        .filter((p): p is NonNullable<typeof p> => !!p);
      if (upsert.length)
        changePieces({ upsert, remove: [], label: `AI: ${ready.note}`.slice(0, 120) });
    }
    sk.set({ preview: null });
    decide.mutate({ id: ready.id, decision: 'applied' });
    logNote(
      'ai',
      `AI request applied: “${ready.note}” — undo restores the pattern`,
      ready.pieceIds,
    );
  };

  return (
    <div
      className="flex flex-col gap-1.5 border-b bg-panel px-2 py-1.5"
      data-testid="ai-prompt-bar"
    >
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && canEdit && !running) request.mutate();
        }}
      >
        <span
          className="shrink-0 rounded-md border border-primary/40 px-2 py-1 text-[11px] font-medium text-primary"
          title="The selection decides what the request is about. Ctrl / ⌘-click adds pieces; click on empty space for the whole garment."
          data-testid="ai-prompt-scope"
        >
          {scopeText}
        </span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          disabled={!canEdit || !!running}
          placeholder={
            scope.length
              ? 'Describe a change to the selected piece(s)…'
              : 'Describe a change to the garment… e.g. “make the sleeves long”'
          }
          aria-label="Describe a change for the AI"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-[13px]"
          data-testid="ai-prompt-input"
        />
        <Button
          type="submit"
          size="sm"
          className="h-8"
          disabled={!canEdit || !text.trim() || !!running || request.isPending}
          data-testid="ai-prompt-send"
        >
          <SparklesIcon /> Ask AI
        </Button>
      </form>
      {running ? <AiRunProgress orgId={active.id} kind="pattern-edits" id={current.id} /> : null}
      {failed ? (
        <div className="flex items-center gap-2 text-[12px] text-destructive" role="alert">
          {current.error?.message ?? 'The AI could not do this.'}
          <Button
            size="sm"
            className="ml-auto h-7"
            onClick={() => decide.mutate({ id: current.id, decision: 'discarded' })}
          >
            Close
          </Button>
        </div>
      ) : null}
      {ready?.proposal ? (
        <div
          className="flex flex-col gap-1 rounded-md border border-primary/40 bg-background p-2 text-[12px]"
          data-testid="ai-prompt-proposal"
        >
          <span>
            <strong>The AI suggests:</strong> {ready.proposal.summary || 'see below'}
          </span>
          {ready.proposal.styleChanges.length ? (
            <span className="text-muted-foreground">
              Options: {ready.proposal.styleChanges.map((c) => c.label).join(' · ')} (the pattern is
              redrafted, joined pieces follow)
            </span>
          ) : ready.proposal.pieces.length ? (
            <span className="text-muted-foreground">
              New outline for {ready.proposal.pieces.map((p) => p.name).join(', ')} (shown on the
              pattern)
            </span>
          ) : null}
          {ready.proposal.warnings.map((w) => (
            <span key={w} className="text-status-needs-review">
              {w}
            </span>
          ))}
          <div className="flex gap-2">
            <Button
              size="sm"
              className="h-7"
              disabled={
                !canEdit || (!ready.proposal.styleChanges.length && !ready.proposal.pieces.length)
              }
              onClick={() => void accept()}
              data-testid="ai-prompt-accept"
            >
              <CheckIcon /> Accept
            </Button>
            <Button
              size="sm"
              className="h-7"
              onClick={() => {
                sk.set({ preview: null });
                decide.mutate({ id: ready.id, decision: 'discarded' });
              }}
              data-testid="ai-prompt-discard"
            >
              <XIcon /> Discard
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
