'use client';

import { aiErrorPolicy, type PatternEdit } from '@ai-designer/contracts';
import { type Markup, type MarkupIntent, newMarkupId } from '@ai-designer/garment-model';
import { followMarks, markAcross, partnersOf, withEditedOutline } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  MagnetIcon,
  PencilRulerIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { INKS, useSketch } from '@/features/patterns/cad/sketch-store';
import { CATEGORIES, TOOLS } from '@/features/patterns/cad/tools';
import { AiRunCalls, AiRunProgress } from '@/features/studio/ai-run';
import { studioApi } from '@/features/studio/api';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { useEditorNote } from '../messages/messages-context';
import { clock, useSavePoints } from '../save-points/save-points-context';
import { useEditor, useEditorStore } from '../store-context';

import { patternEditsApi } from './pattern-edits-api';
import { useChangePieces, usePatternUi, useSetMarkups } from './pattern-ui';
import { useSelectedPiece } from './piece-panels';
import { TrimOptions, TrimsSection } from './trims-panel';

/**
 * Sketch & AI (ADR-082). The options strip (pencil tip, ink, what an area is for) and the Sketch
 * tab: every mark, numbered as on the canvas, with what it is for and the designer's own words;
 * "Apply changes" sends them to the AI (no prompt to write — the words on the marks are enough),
 * the proposal is previewed on the pieces and accepted or discarded. "Apply as drawn" does the
 * same without AI where the drawing alone says what to do.
 */

const KIND_LABEL: Record<Markup['kind'], string> = {
  freehand: 'Pencil line',
  lines: 'Point to point',
  curve: 'Curve',
  area: 'Area',
  text: 'Note',
};

const INTENTS: { value: MarkupIntent; label: string }[] = [
  { value: 'change', label: 'Change the shape' },
  { value: 'remove', label: 'Remove this area' },
  { value: 'add', label: 'Add this area' },
  { value: 'fill', label: 'Fill with a colour' },
  { value: 'note', label: 'Just a note' },
];

const AREA_INTENTS: { value: 'change' | 'remove' | 'add' | 'fill'; label: string }[] = [
  { value: 'change', label: 'Change' },
  { value: 'remove', label: 'Remove' },
  { value: 'add', label: 'Add' },
  { value: 'fill', label: 'Fill' },
];

const NO_MARKS: Markup[] = [];

/** Options strip of the Sketch & AI tools. */
export function SketchOptions() {
  const sk = useSketch();
  const { tool } = usePatternUi();
  const areas =
    tool === 'sketch-area' ||
    tool === 'sketch-lines' ||
    tool === 'sketch-curve' ||
    tool === 'sketch-points';
  if (tool === 'sketch-trim') return <TrimOptions />;
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="sketch-options">
      {tool !== 'sketch-text' && tool !== 'sketch-erase' ? (
        <label className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Tip</span>
          <input
            type="range"
            min={0.5}
            max={10}
            step={0.5}
            value={sk.widthMm}
            onChange={(e) => sk.set({ widthMm: Number(e.target.value) })}
            aria-label="Pencil tip (mm)"
            className="w-24"
            data-testid="sketch-tip"
          />
          <span className="w-12 tabular-nums">{sk.widthMm} mm</span>
        </label>
      ) : null}
      {tool !== 'sketch-erase' ? (
        <div className="flex items-center gap-1" role="group" aria-label="Ink">
          {INKS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Ink ${c}`}
              aria-pressed={sk.color === c}
              onClick={() => sk.set({ color: c })}
              className={cn(
                'size-4 rounded-full border border-white/40',
                sk.color === c && 'ring-2 ring-primary ring-offset-1',
              )}
              style={{ background: c }}
              data-testid="sketch-ink"
            />
          ))}
        </div>
      ) : null}
      {areas ? (
        <div className="flex items-center gap-1" role="group" aria-label="A closed shape is for">
          <span className="text-muted-foreground">
            {tool === 'sketch-area' ? 'Area' : 'Closed shape'}:
          </span>
          {AREA_INTENTS.map((x) => (
            <button
              key={x.value}
              type="button"
              aria-pressed={sk.areaIntent === x.value}
              onClick={() => sk.set({ areaIntent: x.value })}
              className={cn('rounded border px-1.5 py-0.5', choice(sk.areaIntent === x.value))}
              data-testid={`sketch-intent-${x.value}`}
            >
              {x.label}
            </button>
          ))}
          {sk.areaIntent === 'fill' ? (
            <input
              type="color"
              value={sk.fill}
              onChange={(e) => sk.set({ fill: e.target.value })}
              aria-label="Fill colour"
              className="h-5 w-7 cursor-pointer rounded border bg-transparent"
              data-testid="sketch-fill"
            />
          ) : null}
        </div>
      ) : null}
      {tool === 'sketch-lines' || tool === 'sketch-curve' || tool === 'sketch-points' ? (
        <button
          type="button"
          aria-pressed={sk.snap}
          onClick={() => sk.set({ snap: !sk.snap })}
          className={cn('flex items-center gap-1 rounded border px-1.5 py-0.5', choice(sk.snap))}
          title="Snap points to corners and notches"
        >
          <MagnetIcon className="size-3" aria-hidden /> Snap
        </button>
      ) : null}
    </div>
  );
}

/** A text area that saves on blur (one change, one undo step). */
function Words({
  value,
  onSave,
  disabled,
  testId,
}: {
  value: string;
  onSave: (v: string) => void;
  disabled: boolean;
  testId: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      rows={2}
      maxLength={1000}
      disabled={disabled}
      value={draft}
      placeholder="What should change? In your own words…"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => e.stopPropagation()}
      className="w-full resize-y rounded-md border bg-background px-1.5 py-1 text-[12px]"
      aria-label="In your own words"
      data-testid={testId}
    />
  );
}

export function SketchPanel() {
  const piece = useSelectedPiece();
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const store = useEditorStore();
  const designId = useEditor((s) => s.meta.design.id);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const markups = useEditor((s) => s.display.markups) ?? NO_MARKS;
  const pieces = useEditor((s) => s.display.patternPieces);
  const setMarkups = useSetMarkups();
  const changePieces = useChangePieces();
  const logNote = useEditorNote();
  const savePoints = useSavePoints();
  const ui = usePatternUi();
  const sk = useSketch();
  const [note, setNote] = useState('');
  const [provider, setProvider] = useState('');
  const key = useRef(globalThis.crypto.randomUUID());
  const names = useMemo(() => new Map((pieces ?? []).map((p) => [p.pieceId, p.name])), [pieces]);

  const status = useQuery({
    queryKey: queryKeys.org(active.id).aiStatus(),
    queryFn: ({ signal }) => studioApi.aiStatus(active.id, signal),
  });
  const chosen = provider || status.data?.defaultProvider || '';
  const configured = (status.data?.providers ?? []).filter((p) => p.configured);

  const editsKey = queryKeys.org(active.id).patternEdits(designId);
  const edits = useQuery({
    queryKey: editsKey,
    queryFn: ({ signal }) => patternEditsApi.list(active.id, designId, signal),
    refetchInterval: (q) =>
      // Live job events refresh it at once (ADR-089); polling is the fallback.
      q.state.data?.items.some((e) => e.status === 'queued' || e.status === 'running')
        ? 4000
        : false,
  });
  const ended = (e: PatternEdit) => e.status === 'failed' || e.status === 'cancelled';
  /** The marks of an earlier run that are still in the design (on a piece). */
  const retryMarks = (e: PatternEdit) =>
    e.markupIds.filter((id) => markups.some((m) => m.id === id && m.pieceId));
  // Requests in words (U5) belong to the prompt bar; this panel shows the marked ones.
  const marked = (edits.data?.items ?? []).filter((e) => e.markupIds.length > 0);
  const current: PatternEdit | null =
    marked.find((e) => !e.decision && !ended(e)) ??
    marked.find((e) => ended(e) && !e.decision) ??
    null;
  const ready = current?.status === 'succeeded' && current.proposal ? current : null;
  const [showPreview, setShowPreview] = useState(true);

  // Show the AI's outlines on the canvas while a proposal waits for a decision.
  useEffect(() => {
    sk.set({
      preview:
        ready && showPreview
          ? ready.proposal!.pieces.map((p) => ({ pieceId: p.pieceId, path: p.path }))
          : null,
    });
  }, [ready?.id, showPreview]);
  useEffect(() => () => sk.set({ preview: null }), []);

  const onPieces = markups.filter((m) => m.pieceId);
  const request = useMutation({
    /** `again`: the same marks and words as an earlier run (Try again, ADR-090). */
    mutationFn: async (again?: { markupIds: string[]; note: string }) => {
      // The server reads the marks from the saved working copy.
      await store.getState().flush();
      return patternEditsApi.create(
        active.id,
        designId,
        {
          markupIds: again?.markupIds ?? markups.map((m) => m.id),
          note: again?.note ?? note,
          ...(chosen ? { provider: chosen as 'gemini' | 'openai' | 'fake' } : {}),
        },
        key.current,
      );
    },
    onSuccess: async () => {
      key.current = globalThis.crypto.randomUUID();
      setShowPreview(true);
      await queryClient.invalidateQueries({ queryKey: editsKey });
    },
    onError: (e) => toast.error(`Could not apply the changes: ${toApiError(e).message}`),
  });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'applied' | 'discarded' }) =>
      patternEditsApi.decide(active.id, id, decision),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: editsKey }),
  });

  const accept = async () => {
    if (!ready?.proposal) return;
    // R2: the design before an AI change is kept as an automatic save point.
    await savePoints.create({
      auto: true,
      reason: 'ai',
      quiet: true,
      name: `${clock()} — before AI sketch changes`,
    });
    const latest = store.getState().display;
    const byId = new Map((latest.patternPieces ?? []).map((p) => [p.pieceId, p]));
    const upsert = ready.proposal.pieces
      .map((p) => {
        const base = byId.get(p.pieceId);
        return base ? withEditedOutline(base, p.path) : null;
      })
      .filter((p): p is NonNullable<typeof p> => !!p);
    const group = globalThis.crypto.randomUUID();
    if (upsert.length)
      changePieces({ upsert, remove: [], label: 'Apply sketch changes (AI)' }, group);
    const used = new Set(ready.proposal.markupIds);
    setMarkups(
      (latest.markups ?? []).filter((m) => !used.has(m.id)),
      'Apply sketch changes (AI)',
      group,
    );
    decide.mutate({ id: ready.id, decision: 'applied' });
    logNote(
      'ai',
      upsert.length
        ? `Sketch changes applied (AI): ${upsert.map((p) => p.name).join(', ')} — undo restores the pieces and the marks`
        : 'Sketch changes (AI): nothing to change',
      upsert.map((p) => p.pieceId),
    );
  };

  const asDrawn = () => {
    const out = followMarks(pieces ?? [], markups);
    if (!out.pieces.length) {
      logNote(
        'info',
        'The drawing alone does not change a piece — describe it and apply with AI.',
        [],
        false,
      );
      return;
    }
    const group = globalThis.crypto.randomUUID();
    changePieces({ upsert: out.pieces, remove: [], label: 'Apply sketch as drawn' }, group);
    const used = new Set(out.used);
    setMarkups(
      markups.filter((m) => !used.has(m.id)),
      'Apply sketch as drawn',
      group,
    );
    logNote(
      'info',
      `Sketch applied as drawn: ${out.pieces.map((p) => p.name).join(', ')}${
        out.skipped.length ? ` · ${out.skipped.length} mark(s) need AI` : ''
      }`,
      out.pieces.map((p) => p.pieceId),
    );
  };

  const update = (id: string, patch: Partial<Markup>, label: string) =>
    setMarkups(
      markups.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      label,
    );
  const busy = current?.status === 'queued' || current?.status === 'running';

  return (
    <div
      className="flex h-full min-w-0 flex-col gap-2 overflow-x-hidden overflow-y-auto p-2 text-[12px]"
      data-testid="sketch-panel"
    >
      <p className="flex items-start gap-1.5 px-1 text-[11px] text-muted-foreground">
        <PencilRulerIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Pick a tool, draw on the pattern, say what you want on each mark, then apply. Marks never
        change a piece by themselves.
      </p>
      {/* V5 (ADR-120): every Edit tool by name, ready to pick (the top bar shows them as icons). */}
      <div
        className="flex flex-col gap-1"
        role="group"
        aria-label="Edit tools"
        data-testid="edit-tools"
      >
        {CATEGORIES.find((c) => c.id === 'sketch')!.tools.map((id) => {
          const t = TOOLS[id];
          const on = ui.tool === id;
          const Icon = t.icon;
          return (
            <button
              key={id}
              type="button"
              disabled={!canEdit}
              aria-pressed={on}
              title={t.hint}
              onClick={() => {
                ui.setCategory('sketch');
                ui.setTool(id);
              }}
              className={cn('flex items-start gap-2 rounded-md px-2 py-1.5 text-left', choice(on))}
              data-testid={`edit-tool-${id}`}
            >
              <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{t.label}</span>
                <span className="line-clamp-2 text-[11px] opacity-90">{t.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      {!markups.length ? (
        <div className="flex flex-col items-start gap-2 rounded-md border border-dashed p-3">
          <span className="text-muted-foreground">No marks yet.</span>
          <Button
            size="sm"
            variant="outline"
            disabled={!canEdit}
            onClick={() => {
              ui.setCategory('sketch');
              ui.setTool('sketch');
            }}
            data-testid="sketch-start"
          >
            Start sketching
          </Button>
        </div>
      ) : (
        <ol className="flex flex-col gap-1.5" aria-label="Marks" data-testid="sketch-marks">
          {markups.map((m, i) =>
            // U2 (ADR-115): with a piece selected only its marks are listed (numbers stay).
            piece && m.pieceId && m.pieceId !== piece.pieceId ? null : (
              <li
                key={m.id}
                className={cn(
                  'flex flex-col gap-1 rounded-md border bg-background p-1.5',
                  sk.selected === m.id && 'border-violet-500',
                )}
                data-testid="sketch-mark-row"
                onClick={() => {
                  sk.set({ selected: m.id });
                  if (m.pieceId) ui.cad.current?.reveal?.(m.pieceId);
                }}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ background: m.color }}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {KIND_LABEL[m.kind]}
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      · {m.pieceId ? (names.get(m.pieceId) ?? 'a piece') : 'off the pieces'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-40"
                    aria-label={`Remove mark ${i + 1}`}
                    disabled={!canEdit}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMarkups(
                        markups.filter((x) => x.id !== m.id),
                        'Erase a mark',
                      );
                    }}
                    data-testid="sketch-mark-remove"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
                {m.kind !== 'text' ? (
                  <div className="flex items-center gap-1">
                    <div className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
                      <SimpleSelect
                        aria-label={`What mark ${i + 1} is for`}
                        value={m.intent}
                        disabled={!canEdit}
                        onValueChange={(v) =>
                          update(
                            m.id,
                            {
                              intent: v as MarkupIntent,
                              ...(v === 'fill' && !m.fill ? { fill: sk.fill } : {}),
                            },
                            `Mark ${i + 1}: ${INTENTS.find((x) => x.value === v)?.label.toLowerCase()}`,
                          )
                        }
                        options={INTENTS.filter(
                          (x) =>
                            m.closed ||
                            (x.value !== 'remove' && x.value !== 'add' && x.value !== 'fill'),
                        )}
                      />
                    </div>
                    {m.intent === 'fill' ? (
                      <input
                        type="color"
                        value={m.fill ?? sk.fill}
                        disabled={!canEdit}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          update(m.id, { fill: e.target.value }, `Mark ${i + 1}: colour`)
                        }
                        aria-label={`Fill colour of mark ${i + 1}`}
                        className="h-6 w-8 cursor-pointer rounded border bg-transparent"
                      />
                    ) : null}
                  </div>
                ) : null}
                <div onClick={(e) => e.stopPropagation()}>
                  <Words
                    value={m.text}
                    disabled={!canEdit}
                    onSave={(v) => update(m.id, { text: v }, `Mark ${i + 1}: words`)}
                    testId="sketch-mark-text"
                  />
                </div>
                {(() => {
                  // ADR-086: the same mark on the matching piece (front ↔ back, the other side).
                  const own = m.pieceId ? pieces?.find((p) => p.pieceId === m.pieceId) : undefined;
                  const partners = own && pieces ? partnersOf(pieces, own) : [];
                  if (!own || !partners.length || m.kind === 'text') return null;
                  return (
                    <div
                      className="flex flex-wrap items-center gap-1 text-[11px]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-muted-foreground">Same on</span>
                      {partners.map((p) => (
                        <button
                          key={p.pieceId}
                          type="button"
                          disabled={!canEdit}
                          className="rounded border px-1.5 py-0.5 hover:bg-accent disabled:opacity-40"
                          onClick={() =>
                            setMarkups(
                              [...markups, markAcross(own, p, m, newMarkupId())],
                              `Mark ${i + 1}: same on ${p.name}`,
                            )
                          }
                          data-testid="sketch-mark-same"
                          data-piece={p.name}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </li>
            ),
          )}
        </ol>
      )}

      <TrimsSection />

      {markups.length ? (
        <section
          className="flex flex-col gap-1.5 rounded-md border bg-background p-2"
          aria-label="Apply"
        >
          <label className="flex flex-col gap-1">
            <span className="font-medium">For all marks (optional)</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="e.g. keep it symmetric, the collar should still fit the neckline"
              className="rounded-md border bg-background px-1.5 py-1"
              data-testid="sketch-note-all"
            />
          </label>
          {configured.length > 1 ? (
            <SimpleSelect
              aria-label="AI provider"
              value={chosen}
              onValueChange={setProvider}
              options={configured.map((p) => ({
                value: p.name,
                label: p.name === 'fake' ? 'Demo (offline, no real AI)' : p.name,
              }))}
            />
          ) : null}
          <Button
            size="sm"
            disabled={!canEdit || !onPieces.length || request.isPending || busy}
            onClick={() => request.mutate(undefined)}
            data-testid="sketch-apply-ai"
          >
            {request.isPending || busy ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <SparklesIcon className="size-4" />
            )}
            Apply changes with AI
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canEdit || !onPieces.length}
            onClick={asDrawn}
            title="Lines across or along an outline redraw it; areas marked remove / add cut away / add. No AI."
            data-testid="sketch-apply-drawn"
          >
            Apply as drawn (no AI)
          </Button>
          <button
            type="button"
            disabled={!canEdit}
            className="self-start text-[11px] text-muted-foreground underline-offset-2 hover:underline disabled:opacity-40"
            onClick={() => setMarkups([], 'Clear all marks')}
            data-testid="sketch-clear"
          >
            Clear all marks
          </button>
        </section>
      ) : null}

      {current ? (
        <section
          className="flex flex-col gap-1.5 rounded-md border border-violet-300 bg-violet-50/60 p-2 dark:border-violet-800 dark:bg-violet-950/30"
          aria-label="AI proposal"
          data-testid="sketch-proposal"
          data-status={current.status}
        >
          <div className="flex items-center gap-1.5 font-medium">
            <SparklesIcon className="size-3.5 text-violet-600" aria-hidden />
            {current.displayId}
            <span className="ml-auto text-[11px] font-normal text-muted-foreground">
              {current.status === 'succeeded'
                ? 'ready'
                : current.status === 'failed'
                  ? 'failed'
                  : current.status === 'cancelled'
                    ? 'stopped'
                    : 'working'}
            </span>
          </div>
          {ended(current) ? (
            <>
              <p className={current.status === 'failed' ? 'text-destructive' : ''}>
                {current.status === 'cancelled'
                  ? 'Stopped. Your marks are kept — change them or try again.'
                  : (current.error?.message ?? 'The AI could not do it.')}
              </p>
              {current.status === 'failed' && current.error?.kind ? (
                <p className="text-[11px] text-muted-foreground" data-testid="sketch-advice">
                  {aiErrorPolicy(current.error.kind).advice}
                </p>
              ) : null}
              <AiRunCalls orgId={active.id} kind="pattern-edits" id={current.id} />
              <div className="flex flex-wrap gap-1.5">
                {aiErrorPolicy(current.status === 'cancelled' ? 'cancelled' : current.error?.kind)
                  .retry && retryMarks(current).length ? (
                  <Button
                    size="sm"
                    disabled={!canEdit || request.isPending}
                    onClick={() => {
                      decide.mutate({ id: current.id, decision: 'discarded' });
                      request.mutate({ markupIds: retryMarks(current), note: current.note });
                    }}
                    data-testid="sketch-retry"
                  >
                    <SparklesIcon className="size-4" /> Try again
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => decide.mutate({ id: current.id, decision: 'discarded' })}
                  data-testid="sketch-dismiss"
                >
                  Dismiss
                </Button>
              </div>
            </>
          ) : ready?.proposal ? (
            <>
              {ready.proposal.summary ? (
                <p data-testid="sketch-summary">{ready.proposal.summary}</p>
              ) : null}
              {ready.proposal.pieces.length ? (
                <ul className="flex flex-col gap-0.5" data-testid="sketch-proposal-pieces">
                  {ready.proposal.pieces.map((p) => (
                    <li key={p.pieceId} className="flex justify-between gap-2">
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {p.areaChangeMm2 >= 0 ? '+' : '−'}
                        {Math.round(Math.abs(p.areaChangeMm2) / 100)} cm²
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {ready.proposal.warnings.length ? (
                <ul className="list-disc pl-4 text-[11px] text-amber-700 dark:text-amber-400">
                  {ready.proposal.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  disabled={!canEdit || !ready.proposal.pieces.length}
                  onClick={() => void accept()}
                  data-testid="sketch-accept"
                >
                  <CheckIcon className="size-4" /> Accept
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => decide.mutate({ id: ready.id, decision: 'discarded' })}
                  data-testid="sketch-discard"
                >
                  <XIcon className="size-4" /> Discard
                </Button>
                <button
                  type="button"
                  className="ml-auto flex items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-accent"
                  aria-pressed={showPreview}
                  onClick={() => setShowPreview((v) => !v)}
                  data-testid="sketch-preview-toggle"
                >
                  {showPreview ? (
                    <EyeIcon className="size-3.5" />
                  ) : (
                    <EyeOffIcon className="size-3.5" />
                  )}
                  Preview
                </button>
              </div>
              <AiRunCalls orgId={active.id} kind="pattern-edits" id={ready.id} />
            </>
          ) : (
            <AiRunProgress
              orgId={active.id}
              kind="pattern-edits"
              id={current.id}
              canStop={canEdit}
              onStopped={() => queryClient.invalidateQueries({ queryKey: editsKey })}
              onUpdate={() => queryClient.invalidateQueries({ queryKey: editsKey })}
            />
          )}
        </section>
      ) : null}
    </div>
  );
}
