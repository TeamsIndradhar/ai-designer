'use client';

import type { EditorMessage } from '@ai-designer/contracts';
import type { Markup } from '@ai-designer/garment-model';
import { FIT_SHAPE_LABELS, fitPoints, pointSuggestions } from '@ai-designer/pattern-model';
import { useEffect, useRef } from 'react';

import { refit } from '../../patterns/cad/sketch-tools';
import { useSetMarkups } from '../patterns/pattern-ui';
import { useEditor, useEditorStore } from '../store-context';

import { useMessages, useMessagesStore } from './messages-context';

/**
 * Point pencil suggestions (ADR-099): when a point pencil shape is finished or changed here, the
 * improvements `pointSuggestions` finds (points out of order, points on top of each other, ends
 * that almost meet, a wobble, a nearly-corner, nearly symmetric) are asked in the Messages panel,
 * each with its own Apply button. Applying one changes the shape (one undo step) and the new shape
 * is looked at again, so the designer can keep refining. Undo / redo, reloads and other people's
 * saves raise nothing.
 */

export const POINT_SHAPE = 'point_shape';
const NONE: Markup[] = [];

interface StoredFix {
  kind: string;
  text: string;
  anchors: { x: number; y: number }[];
  closed: boolean;
  corners: number[] | null;
}
interface Payload {
  markId: string;
  basis: string;
  fixes: StoredFix[];
}

const isFitted = (m: Markup) =>
  !!m.anchors?.length && (m.kind === 'curve' || m.kind === 'lines') && m.fit === 'fitted';
/** The mark's points as they are now (a later change makes a stored fix stale). */
export const basisOfMark = (m: Markup) =>
  JSON.stringify([m.anchors ?? [], m.closed, m.corners ?? null]);

const payloadOf = (m: EditorMessage): Payload | null => {
  const p = m.payload as Partial<Payload> | null;
  return p && typeof p.markId === 'string' && Array.isArray(p.fixes) ? (p as Payload) : null;
};

export function usePointShapeSuggestions(markups: readonly Markup[], editable: boolean) {
  const editor = useEditorStore();
  const messages = useMessagesStore();
  const prev = useRef<readonly Markup[]>(markups);

  useEffect(() => {
    const before = prev.current;
    prev.current = markups;
    if (before === markups || !editable) return;
    // Only changes made here — not an undo / redo, a reload or someone else's save.
    const cause = editor.getState().lastChangeKey;
    if (!cause) return;
    const old = new Map(before.map((m) => [m.id, basisOfMark(m)]));
    const m = messages.getState();
    markups.forEach((mark, i) => {
      if (!isFitted(mark)) return;
      const basis = basisOfMark(mark);
      if (old.get(mark.id) === basis) return;
      const fixes = pointSuggestions(mark.anchors!, {
        closed: mark.closed,
        corners: mark.corners ?? null,
      });
      if (!fixes.length) {
        // The shape no longer needs the earlier suggestions.
        for (const q of m.items)
          if (q.state === 'open' && q.topic === POINT_SHAPE && payloadOf(q)?.markId === mark.id)
            m.answer(q.id, 'Shape changed', cause);
        return;
      }
      const shape =
        FIT_SHAPE_LABELS[
          fitPoints(mark.anchors!, { closed: mark.closed, corners: mark.corners ?? null }).shape
        ];
      m.post({
        kind: 'question',
        topic: POINT_SHAPE,
        text: `Mark ${i + 1} (${shape.toLowerCase()}): ${
          fixes.length === 1 ? 'one suggestion' : `${fixes.length} suggestions`
        } to improve the shape.`,
        pieceIds: [...(mark.pieceId ? [mark.pieceId] : []), mark.id],
        cause,
        payload: { markId: mark.id, basis, fixes } satisfies Payload,
        replaces: { topic: POINT_SHAPE, pieceIds: [mark.id] },
      });
    });
  }, [markups, editable, editor, messages]);
}

/** The suggestions of one message, each with Apply (in the Messages panel). */
export function PointSuggestionAnswer({ message }: { message: EditorMessage }) {
  const dismiss = useMessages((s) => s.dismiss);
  const answer = useMessages((s) => s.answer);
  const markups = useEditor((s) => s.display.markups) ?? NONE;
  const editor = useEditorStore();
  const setMarkups = useSetMarkups();
  const p = payloadOf(message);
  if (!p) return null;
  const mark = markups.find((x) => x.id === p.markId);
  const stale = !mark || basisOfMark(mark) !== p.basis;
  const apply = (fix: StoredFix) => {
    if (!mark || stale) return;
    const { corners: _drop, ...rest } = mark;
    const next = refit(
      fix.corners ? mark : (rest as Markup),
      fix.anchors,
      fix.corners ? { closed: fix.closed, corners: fix.corners } : { closed: fix.closed },
    );
    const no = markups.findIndex((x) => x.id === mark.id) + 1;
    setMarkups(
      markups.map((x) => (x.id === mark.id ? next : x)),
      `Mark ${no}: ${fix.text.split(' — ')[1] ?? 'improve the shape'}`,
    );
    answer(message.id, fix.text.split(' — ')[1] ?? 'Applied', editor.getState().lastChangeKey);
  };
  return (
    <div className="flex flex-col gap-1.5 pl-5" data-testid="point-suggestions">
      <ul className="flex flex-col gap-1">
        {p.fixes.map((f, i) => (
          <li key={i} className="flex items-start gap-2" data-testid="point-suggestion">
            <span className={stale ? 'flex-1 opacity-60' : 'flex-1'}>{f.text}</span>
            <button
              type="button"
              disabled={stale}
              className="shrink-0 rounded bg-primary px-2 py-0.5 text-[11px] text-primary-foreground disabled:opacity-50"
              onClick={() => apply(f)}
              data-testid={`point-suggestion-apply-${f.kind}`}
            >
              Apply
            </button>
          </li>
        ))}
      </ul>
      {stale ? (
        <span className="text-[11px] text-muted-foreground">
          The shape changed since — these suggestions no longer apply.
        </span>
      ) : null}
      <div>
        <button
          type="button"
          className="rounded border px-2 py-0.5 text-[11px] hover:bg-accent"
          onClick={() => dismiss(message.id)}
          data-testid="point-suggestions-dismiss"
        >
          Keep as is
        </button>
      </div>
    </div>
  );
}
