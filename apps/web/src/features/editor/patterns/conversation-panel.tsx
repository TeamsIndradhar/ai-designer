'use client';

import type { PatternEdit } from '@ai-designer/contracts';
import { withEditedOutline } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  HistoryIcon,
  MessageSquarePlusIcon,
  NotebookPenIcon,
  SendHorizontalIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useOrganization } from '@/features/organizations/organization-provider';
import { useSketch } from '@/features/patterns/cad/sketch-store';
import { AiRunProgress } from '@/features/studio/ai-run';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';

import { useEditorNote, useMessages } from '../messages/messages-context';
import { REFERENCE_NOTE } from '../messages/messages-store';
import { clock, useSavePoints } from '../save-points/save-points-context';
import { useEditor, useEditorStore } from '../store-context';

import { PromptScope, usePromptScope, usePromptTarget, withStyleChanges } from './ai-prompt-bar';
import { useConversationUi } from './conversation-store';
import { patternEditsApi } from './pattern-edits-api';
import { useChangePieces, usePatternUi, useRedraft } from './pattern-ui';
import { ReferenceImages } from './reference-images';

/**
 * The conversation with the AI (ADR-131), beside the canvas: the designer writes, the AI answers
 * knowing what was said before. An answer is words; it can also hold a pattern change (previewed on
 * the canvas, applied only when accepted) or a picture. Messages link to the pieces they are about,
 * pictures are kept with the project's sources, and earlier conversations stay in the history.
 */

const NONE: PatternEdit[] = [];
const busy = (m: PatternEdit) => m.status === 'queued' || m.status === 'running';
const EXAMPLES = [
  'Which fabric would suit this garment?',
  'Make the sleeves long',
  'Show me this garment in navy blue',
];

export function ConversationPanel() {
  const open = useConversationUi((s) => s.open);
  const designId = useEditor((s) => s.meta.design.id);
  return open ? <Conversation key={designId} designId={designId} /> : null;
}

function Conversation({ designId }: { designId: string }) {
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const target = usePromptTarget();
  const { current, choose, setOpen, outbox, setOutbox } = useConversationUi();
  const [text, setText] = useState('');
  const keys = queryKeys.org(active.id);

  const list = useQuery({
    queryKey: keys.conversations(designId),
    queryFn: ({ signal }) => patternEditsApi.conversations(active.id, designId, signal),
  });
  // The one chosen, else the one written in last, else a new one.
  const [fresh] = useState(() => globalThis.crypto.randomUUID());
  const id = current[designId] ?? list.data?.items[0]?.id ?? fresh;
  const isNew = !!list.data && !list.data.items.some((c) => c.id === id);
  const conversation = useQuery({
    queryKey: keys.conversations(designId, id),
    queryFn: ({ signal }) => patternEditsApi.conversation(active.id, designId, id, signal),
    enabled: list.isFetched,
    refetchInterval: (q) => (q.state.data?.items.some(busy) ? 3000 : false),
  });
  const messages = useMemo(
    () => [...(conversation.data?.items ?? NONE)].reverse(),
    [conversation.data],
  );
  const running = messages.some(busy);
  // The newest change can still be accepted after more talk; older ones were replaced by it.
  const lastChange = messages.findLast((m) => m.proposal) ?? null;
  const waiting = lastChange && !lastChange.decision ? lastChange : null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.conversations(designId) });

  const send = useMutation({
    mutationFn: async (m: { note: string; pieceIds: string[]; key: string }) => {
      choose(designId, id);
      // The server reads the pieces from the saved working copy.
      await store.getState().flush();
      return patternEditsApi.create(
        active.id,
        designId,
        { conversationId: id, note: m.note, pieceIds: m.pieceIds },
        m.key,
      );
    },
    onSuccess: refresh,
    onError: (e, m) => {
      toast.error(`The message was not sent: ${toApiError(e).message}`);
      setText((t) => t || m.note);
    },
  });
  const say = (note: string, pieceIds = target.ids) => {
    if (!note.trim() || !canEdit || running || send.isPending) return;
    setText('');
    send.mutate({
      note: note.trim(),
      pieceIds: pieceIds.slice(0, 30),
      key: globalThis.crypto.randomUUID(),
    });
  };
  // A message typed in the bar above the canvas, once the conversation is known.
  const ready = list.isFetched && !conversation.isPending;
  useEffect(() => {
    if (!outbox || !ready) return;
    const note = useConversationUi.getState().outbox;
    setOutbox(null);
    if (!note) return;
    if (running) setText(note);
    else say(note);
  }, [outbox, ready]);

  // The newest message is kept in view.
  const end = useRef<HTMLDivElement>(null);
  const tail = messages.at(-1);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [id, tail?.id, tail?.status, send.isPending]);

  return (
    <aside
      className="flex w-84 shrink-0 flex-col border-r bg-panel text-[13px]"
      aria-label="Conversation with the AI"
      data-testid="ai-conversation"
    >
      <header className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
        <SparklesIcon className="size-3.5 shrink-0 text-primary" aria-hidden />
        <h2 className="min-w-0 flex-1 truncate text-[12px] font-semibold">
          {isNew ? 'New conversation' : (messages[0]?.note ?? 'AI conversation')}
        </h2>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="New conversation"
          title="New conversation"
          disabled={isNew && !messages.length}
          onClick={() => choose(designId, globalThis.crypto.randomUUID())}
          data-testid="ai-conversation-new"
        >
          <MessageSquarePlusIcon />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Earlier conversations"
              title="Earlier conversations"
              disabled={!list.data?.items.length}
              data-testid="ai-conversation-history"
            >
              <HistoryIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-auto">
            {(list.data?.items ?? []).map((c) => (
              <DropdownMenuItem
                key={c.id}
                onSelect={() => choose(designId, c.id)}
                className="flex-col items-start gap-0"
                data-testid="ai-conversation-item"
              >
                <span className={c.id === id ? 'w-full truncate font-semibold' : 'w-full truncate'}>
                  {c.title}
                </span>
                <span className="text-[11px] opacity-70">
                  {new Date(c.lastMessageAt).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}{' '}
                  · {c.messages} message{c.messages === 1 ? '' : 's'}
                  {c.pictures.length
                    ? ` · ${c.pictures.length} picture${c.pictures.length === 1 ? '' : 's'}`
                    : ''}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Close the conversation"
          title="Close"
          className="hover:bg-destructive hover:text-white"
          onClick={() => setOpen(false)}
          data-testid="ai-conversation-close"
        >
          <XIcon />
        </Button>
      </header>

      <div
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3"
        role="log"
        aria-label="Messages"
      >
        {list.isError || conversation.isError ? (
          <p role="alert" className="text-destructive">
            The conversation could not be loaded.{' '}
            <button
              type="button"
              className="underline"
              onClick={() => {
                void list.refetch();
                void conversation.refetch();
              }}
            >
              Try again
            </button>
          </p>
        ) : !ready ? (
          <p className="animate-pulse text-muted-foreground">Opening the conversation…</p>
        ) : !messages.length && !send.isPending ? (
          <div
            className="flex flex-col gap-2 text-muted-foreground"
            data-testid="ai-conversation-empty"
          >
            <p>
              Ask about the garment, describe a change, or ask for a picture. Select a piece to talk
              about that piece.
            </p>
            {canEdit
              ? EXAMPLES.map((x) => (
                  <button
                    key={x}
                    type="button"
                    className="rounded-md border px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                    onClick={() => say(x)}
                  >
                    {x}
                  </button>
                ))
              : null}
          </div>
        ) : null}
        {messages.map((m) => (
          <Message
            key={m.id}
            message={m}
            waiting={waiting?.id === m.id}
            onChanged={refresh}
            onRetry={() => say(m.note, m.pieceIds)}
          />
        ))}
        {send.isPending && send.variables ? <Said text={send.variables.note} /> : null}
        <div ref={end} />
      </div>

      <form
        className="flex shrink-0 flex-col gap-1.5 border-t p-2"
        onSubmit={(e) => {
          e.preventDefault();
          say(text);
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            say(text);
          }}
          rows={3}
          maxLength={2000}
          disabled={!canEdit}
          placeholder={canEdit ? 'Write a message…' : 'This design is read-only'}
          aria-label="Message to the AI"
          className="w-full resize-none rounded-md border bg-background px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          data-testid="ai-prompt-input"
        />
        <div className="flex items-center gap-2">
          <PromptScope label={target.label} />
          <Button
            type="submit"
            size="sm"
            className="ml-auto h-8"
            disabled={!canEdit || !text.trim() || running || send.isPending}
            data-testid="ai-prompt-send"
          >
            <SendHorizontalIcon aria-hidden /> Send
          </Button>
        </div>
      </form>
    </aside>
  );
}

/** What the designer wrote. */
function Said({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex max-w-[88%] flex-col gap-1 self-end" data-testid="ai-said">
      <p className="rounded-lg bg-primary/10 px-2.5 py-1.5 break-words whitespace-pre-wrap">
        {text}
      </p>
      {children}
    </div>
  );
}

/** The pieces a message is about; one click selects the piece and brings it into view. */
function PieceLinks({ ids }: { ids: readonly string[] }) {
  const pieces = useEditor((s) => s.display.patternPieces);
  const { setSelected, cad } = usePatternUi();
  const shown = (pieces ?? []).filter((p) => ids.includes(p.pieceId));
  if (!shown.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((p) => (
        <button
          key={p.pieceId}
          type="button"
          className="rounded border px-1.5 text-[11px] text-primary hover:bg-accent"
          title={`Select ${p.name} on the canvas`}
          onClick={() => {
            usePromptScope.getState().clear();
            setSelected(p.pieceId);
            cad.current?.reveal?.(p.pieceId);
          }}
          data-testid="ai-piece-link"
        >
          {p.name}
        </button>
      ))}
    </span>
  );
}

function Message({
  message: m,
  waiting,
  onChanged,
  onRetry,
}: {
  message: PatternEdit;
  /** Its pattern change is the one to accept or discard now. */
  waiting: boolean;
  onChanged: () => unknown;
  onRetry: () => void;
}) {
  const { active } = useOrganization();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const post = useMessages((s) => s.post);
  const [saved, setSaved] = useState(false);
  const a = m.answer;
  const keep = () => {
    if (!a) return;
    setSaved(true);
    post({
      kind: 'info',
      topic: REFERENCE_NOTE,
      text: (a.text || a.pictures[0]?.title || m.note).slice(0, 2000),
      pieceIds: (a.pieceIds.length ? a.pieceIds : m.pieceIds).slice(0, 50),
      ...(a.pictures.length ? { payload: { pictures: a.pictures } } : {}),
      onFail: () => {
        setSaved(false);
        toast.error('The note was not saved. Try again.');
      },
    });
  };
  return (
    <article className="flex flex-col gap-2" data-testid="ai-message">
      <Said text={m.note}>
        <span className="self-end">
          <PieceLinks ids={m.pieceIds} />
        </span>
      </Said>
      {busy(m) ? (
        <AiRunProgress
          orgId={active.id}
          kind="pattern-edits"
          id={m.id}
          onUpdate={onChanged}
          onStopped={onChanged}
        />
      ) : m.status !== 'succeeded' ? (
        <div className="flex flex-col items-start gap-1" role="alert">
          <span className={m.status === 'cancelled' ? 'text-muted-foreground' : 'text-destructive'}>
            {m.error?.message ?? 'The AI could not answer.'}
          </span>
          {canEdit ? (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onRetry}>
              Send it again
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2" data-testid="ai-answer">
          {a?.text ? <p className="break-words whitespace-pre-wrap">{a.text}</p> : null}
          {a?.pieceIds.length ? <PieceLinks ids={a.pieceIds} /> : null}
          {a?.pictures.length ? (
            <div data-testid="ai-picture">
              <ReferenceImages
                images={a.pictures.map((p) => ({
                  assetId: p.assetId,
                  label: p.title,
                  role: 'drawn by the AI',
                }))}
                className={a.pictures.length > 1 ? 'grid-cols-2' : 'max-w-56 grid-cols-1'}
              />
              <p className="pt-1 text-[11px] text-muted-foreground">
                Also in Generated output and the project’s sources.
              </p>
            </div>
          ) : null}
          {a?.pictureError ? (
            <p className="text-status-needs-review">
              The picture could not be drawn: {a.pictureError}
            </p>
          ) : null}
          {m.proposal ? <Change message={m} waiting={waiting} onChanged={onChanged} /> : null}
          {canEdit && a && (a.text || a.pictures.length) ? (
            <button
              type="button"
              className="flex items-center gap-1 self-start rounded text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-70"
              disabled={saved}
              onClick={keep}
              data-testid="ai-save-note"
            >
              {saved ? (
                <CheckIcon className="size-3" aria-hidden />
              ) : (
                <NotebookPenIcon className="size-3" aria-hidden />
              )}
              {saved ? 'Saved in Reference notes' : 'Save to Reference notes'}
            </button>
          ) : null}
        </div>
      )}
    </article>
  );
}

/** A proposed pattern change: previewed on the canvas, applied as ordinary undoable changes. */
function Change({
  message: m,
  waiting,
  onChanged,
}: {
  message: PatternEdit;
  waiting: boolean;
  onChanged: () => unknown;
}) {
  const { active } = useOrganization();
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const changePieces = useChangePieces();
  const redraft = useRedraft();
  const logNote = useEditorNote();
  const savePoints = useSavePoints();
  const sk = useSketch();
  const [applying, setApplying] = useState(false);
  const p = m.proposal!;

  // The new outlines are shown on the canvas while the change waits.
  useEffect(() => {
    if (!waiting || !p.pieces.length) return;
    sk.set({ preview: p.pieces.map((x) => ({ pieceId: x.pieceId, path: x.path })) });
    return () => sk.set({ preview: null });
  }, [waiting, m.id]);

  const decide = useMutation({
    mutationFn: (decision: 'applied' | 'discarded') =>
      patternEditsApi.decide(active.id, m.id, decision),
    onSettled: onChanged,
    onError: (e) => toast.error(toApiError(e).message),
  });

  const accept = async () => {
    setApplying(true);
    // R2: the design before an AI change is kept as an automatic save point.
    await savePoints.create({
      auto: true,
      reason: 'ai',
      quiet: true,
      name: `${clock()} — before an AI request`,
    });
    const latest = store.getState().display;
    if (p.styleChanges.length && latest.patternSpec) {
      // A style change redrafts every piece, so joined pieces follow (U5).
      redraft(
        withStyleChanges(latest.patternSpec, p.styleChanges),
        `AI: ${p.styleChanges.map((c) => c.label).join(', ')}`.slice(0, 120),
      );
    } else {
      const byId = new Map((latest.patternPieces ?? []).map((x) => [x.pieceId, x]));
      const upsert = p.pieces.flatMap((x) => {
        const base = byId.get(x.pieceId);
        return base ? [withEditedOutline(base, x.path)] : [];
      });
      if (upsert.length) changePieces({ upsert, remove: [], label: `AI: ${m.note}`.slice(0, 120) });
    }
    sk.set({ preview: null });
    decide.mutate('applied');
    logNote('ai', `AI request applied: “${m.note}” — undo restores the pattern`, m.pieceIds);
  };

  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-primary/40 bg-background p-2 text-[12px]"
      data-testid={waiting ? 'ai-prompt-proposal' : 'ai-past-proposal'}
    >
      <span className="font-medium">
        {p.styleChanges.length
          ? p.styleChanges.map((c) => c.label).join(' · ')
          : `New outline for ${p.pieces.map((x) => x.name).join(', ')}`}
      </span>
      {waiting ? (
        <span className="text-muted-foreground">
          {p.styleChanges.length
            ? 'The pattern is redrafted, joined pieces follow.'
            : 'Shown on the pattern.'}
        </span>
      ) : null}
      {p.warnings.map((w) => (
        <span key={w} className="text-status-needs-review">
          {w}
        </span>
      ))}
      {waiting ? (
        <div className="flex gap-2">
          <Button
            size="sm"
            className="h-7"
            disabled={!canEdit || applying || decide.isPending}
            onClick={() => void accept()}
            data-testid="ai-prompt-accept"
          >
            <CheckIcon /> Accept
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            disabled={!canEdit || applying || decide.isPending}
            onClick={() => decide.mutate('discarded')}
            data-testid="ai-prompt-discard"
          >
            <XIcon /> Discard
          </Button>
        </div>
      ) : (
        <span className="text-muted-foreground" data-testid="ai-decision">
          {m.decision === 'applied'
            ? 'Applied to the pattern'
            : m.decision === 'discarded'
              ? 'Discarded'
              : 'Not applied: a newer change took its place'}
        </span>
      )}
    </div>
  );
}
