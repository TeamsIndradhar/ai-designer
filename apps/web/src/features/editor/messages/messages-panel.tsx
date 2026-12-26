'use client';

import type { EditorMessage } from '@ai-designer/contracts';
import {
  AlertTriangleIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  InfoIcon,
  SparklesIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { cn } from '@/lib/utils';

import { usePatternUi } from '../patterns/pattern-ui';
import { useEditor } from '../store-context';

import {
  FOLLOW_UP,
  isStale,
  type StoredFollowUp,
  storedFollowUps,
  useAnswerFollowUp,
} from './follow-ups';
import { useMessages } from './messages-context';
import { isNote, openCount, REPLACED } from './messages-store';
import { POINT_SHAPE, PointSuggestionAnswer } from './point-suggestions';

/**
 * Messages panel (owner request R3, ADR-093): the editor's questions, warnings and notes in one
 * list instead of pop-ups over the canvas. Open ones first; answered, dismissed and withdrawn
 * (undone) ones stay for the record under “All”. Filter by the selected piece.
 */

const ICONS = {
  question: CircleHelpIcon,
  warning: AlertTriangleIcon,
  error: CircleAlertIcon,
  info: InfoIcon,
  ai: SparklesIcon,
} as const;

const TONE: Record<EditorMessage['kind'], string> = {
  question: 'text-amber-600',
  warning: 'text-amber-600',
  error: 'text-destructive',
  info: 'text-muted-foreground',
  ai: 'text-violet-600',
};

const STATE_LABEL: Record<EditorMessage['state'], string> = {
  open: 'Open',
  answered: 'Resolved',
  dismissed: 'Dismissed',
  withdrawn: 'Undone',
};

const NO_PIECES: never[] = [];

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function MessagesPanel() {
  const all = useMessages((s) => s.items);
  const items = useMemo(() => all.filter((m) => !isNote(m)), [all]);
  const loaded = useMessages((s) => s.loaded);
  const dismissNotes = useMessages((s) => s.dismissNotes);
  const pieces = useEditor((s) => s.display.patternPieces) ?? NO_PIECES;
  const { selected } = usePatternUi();
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [onlyPiece, setOnlyPiece] = useState(false);
  const names = useMemo(() => new Map(pieces.map((p) => [p.pieceId, p.name])), [pieces]);

  const shown = items.filter(
    (m) =>
      (show === 'all' || m.state === 'open') &&
      (!onlyPiece || !selected || m.pieceIds.includes(selected)),
  );
  const openNotes = items.some(
    (m) => m.state === 'open' && (m.kind === 'info' || m.kind === 'error'),
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="messages-panel">
      <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2 text-[11px]">
        {(['open', 'all'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={cn(
              'rounded px-2 py-0.5',
              show === v ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent',
            )}
            aria-pressed={show === v}
            onClick={() => setShow(v)}
            data-testid={`messages-show-${v}`}
          >
            {v === 'open' ? 'Open' : 'All'}
          </button>
        ))}
        <label className={cn('ml-1 flex items-center gap-1', !selected && 'text-muted-foreground')}>
          <input
            type="checkbox"
            checked={onlyPiece}
            disabled={!selected}
            onChange={(e) => setOnlyPiece(e.target.checked)}
            data-testid="messages-only-piece"
          />
          {selected ? `Only ${names.get(selected) ?? 'this piece'}` : 'Only the selected piece'}
        </label>
        {openNotes ? (
          <button
            type="button"
            className="ml-auto rounded px-2 py-0.5 text-muted-foreground hover:bg-accent"
            onClick={dismissNotes}
            data-testid="messages-dismiss-notes"
          >
            Dismiss notes
          </button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        {!shown.length ? (
          <p className="text-[12px] text-muted-foreground" data-testid="messages-empty">
            {!loaded
              ? 'Loading…'
              : show === 'open'
                ? 'Nothing needs your attention.'
                : 'No messages yet.'}
          </p>
        ) : (
          shown.map((m) => <MessageCard key={m.id} message={m} names={names} />)
        )}
      </div>
    </div>
  );
}

function MessageCard({
  message: m,
  names,
}: {
  message: EditorMessage;
  names: Map<string, string>;
}) {
  const dismiss = useMessages((s) => s.dismiss);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const { setSelected } = usePatternUi();
  const Icon = ICONS[m.kind];
  const pieceNames = m.pieceIds.map((id) => names.get(id)).filter(Boolean) as string[];
  const followUp = m.topic === FOLLOW_UP && m.state === 'open';
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-md border px-2.5 py-2 text-[12px]',
        m.state === 'open'
          ? m.kind === 'question' || m.kind === 'warning'
            ? 'border-amber-300 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-50'
            : 'bg-background'
          : 'bg-muted/40 text-muted-foreground',
      )}
      data-testid="editor-message"
      data-kind={m.kind}
      data-state={m.state}
      data-topic={m.topic}
    >
      <div className="flex items-start gap-1.5">
        <Icon className={cn('mt-0.5 size-3.5 shrink-0', TONE[m.kind])} aria-hidden />
        <span className="min-w-0 flex-1 break-words" data-testid="message-text">
          {m.text}
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">{time(m.createdAt)}</span>
      </div>
      {pieceNames.length ? (
        <div className="flex flex-wrap gap-1 pl-5">
          {m.pieceIds.map((id) =>
            names.has(id) ? (
              <button
                key={id}
                type="button"
                className="rounded border px-1.5 text-[10px] hover:bg-accent"
                onClick={() => setSelected(id)}
              >
                {names.get(id)}
              </button>
            ) : null,
          )}
        </div>
      ) : null}
      {followUp && canEdit ? (
        <FollowUpAnswer message={m} />
      ) : m.topic === POINT_SHAPE && m.state === 'open' && canEdit ? (
        <PointSuggestionAnswer message={m} />
      ) : m.state === 'open' ? (
        <div className="flex gap-2 pl-5">
          <button
            type="button"
            className="rounded border px-2 py-0.5 text-[11px] hover:bg-accent"
            onClick={() => dismiss(m.id)}
            data-testid="message-dismiss"
          >
            {m.kind === 'question' ? 'Keep as is' : 'Dismiss'}
          </button>
        </div>
      ) : (
        <span className="pl-5 text-[10px]" data-testid="message-state">
          {STATE_LABEL[m.state]}
          {m.answer && m.answer !== REPLACED ? ` — ${m.answer}` : ''}
          {m.answer === REPLACED ? ' — replaced by a newer message' : ''}
        </span>
      )}
    </div>
  );
}

/** The relativity question (ADR-086): tick the joined pieces to update, in one step. */
function FollowUpAnswer({ message }: { message: EditorMessage }) {
  const dismiss = useMessages((s) => s.dismiss);
  const answer = useAnswerFollowUp();
  const pieces = useEditor((s) => s.display.patternPieces) ?? NO_PIECES;
  const fixes = storedFollowUps(message);
  const [off, setOff] = useState<Set<number>>(() => new Set());
  const stale = fixes.map((f) => isStale(f, pieces));
  const chosen: StoredFollowUp[] = fixes.filter((_, i) => !off.has(i) && !stale[i]);
  return (
    <div className="flex flex-col gap-1.5 pl-5" data-testid="seam-nudge">
      <ul className="flex flex-col gap-0.5">
        {fixes.map((f, i) => (
          <li key={`${f.pairId}${f.pieceId}`}>
            <label className={cn('flex items-start gap-1.5', stale[i] && 'opacity-60')}>
              <input
                type="checkbox"
                className="mt-0.5"
                checked={!off.has(i) && !stale[i]}
                disabled={stale[i]}
                onChange={(e) => {
                  const next = new Set(off);
                  if (e.target.checked) next.delete(i);
                  else next.add(i);
                  setOff(next);
                }}
                data-testid="related-check"
              />
              <span>
                The {f.pairLabel.toLowerCase()}{' '}
                {f.status === 'ok' ? 'changed together' : 'no longer fit'} — {f.label}
                {stale[i] ? ' (changed since — check it by hand)' : ''}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!chosen.length}
          className="rounded bg-primary px-2 py-0.5 text-[11px] text-primary-foreground disabled:opacity-50"
          onClick={() => answer(message, chosen)}
          data-testid="nudge-fix-b"
        >
          {chosen.length === 1
            ? `Update ${chosen[0]!.pieceName}`
            : `Update ${chosen.length} pieces`}
        </button>
        <button
          type="button"
          className="rounded border px-2 py-0.5 text-[11px] hover:bg-accent"
          onClick={() => dismiss(message.id)}
          data-testid="nudge-dismiss"
        >
          Keep as is
        </button>
      </div>
    </div>
  );
}

/** Open messages, for the tab badge. */
export function useOpenMessageCount(): number {
  return useMessages((s) => openCount(s.items));
}
