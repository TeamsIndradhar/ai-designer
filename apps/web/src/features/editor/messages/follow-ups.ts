'use client';

import type { EditorMessage } from '@ai-designer/contracts';
import type { PatternPiece } from '@ai-designer/garment-model';
import { applyFollowUps, type FollowUp, followUps } from '@ai-designer/pattern-model';
import { useCallback, useEffect, useRef } from 'react';

import { useChangePieces } from '../patterns/pattern-ui';
import { useEditorStore } from '../store-context';

import { useMessagesStore } from './messages-context';

/**
 * Relativity questions (ADR-086 → R3): after an edit, the joined pieces whose seam no longer fits
 * are asked about in the Messages panel instead of a note over the canvas. The question records the
 * change that raised it; answering applies the chosen follow-ups as one new change.
 */

export const FOLLOW_UP = 'follow_up';

/** One follow-up as kept in a message (enough to apply it again later). */
export interface StoredFollowUp {
  pairId: string;
  pairLabel: string;
  status: 'ok' | 'warning' | 'error';
  pieceId: string;
  pieceName: string;
  edge: string;
  targetMm: number;
  shapeAlong?: { x: number; y: number }[];
  label: string;
  /** The following piece's shape when asked — a later change to it makes the fix stale. */
  basis: string;
}

const shapeOf = (p: PatternPiece) => JSON.stringify([p.path ?? p.outline, p.edges, p.cutQuantity]);

/** Short stable hash of a piece's shape. */
export function basisOf(p: PatternPiece): string {
  const s = shapeOf(p);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const storedFollowUps = (m: EditorMessage): StoredFollowUp[] =>
  ((m.payload as { fixes?: StoredFollowUp[] } | null)?.fixes ?? []).filter(
    (f) => typeof f?.pieceId === 'string',
  );

/** Whether a stored follow-up still applies to the pieces as they are now. */
export function isStale(f: StoredFollowUp, pieces: readonly PatternPiece[]): boolean {
  const p = pieces.find((x) => x.pieceId === f.pieceId);
  return !p || basisOf(p) !== f.basis;
}

export function useFollowUpQuestions(pieces: readonly PatternPiece[], editable: boolean) {
  const editor = useEditorStore();
  const messages = useMessagesStore();
  const prev = useRef<readonly PatternPiece[]>(pieces);

  useEffect(() => {
    const before = prev.current;
    prev.current = pieces;
    if (before === pieces || !editable) return;
    // Only edits made here raise questions — not an undo / redo, a reload or someone else's save.
    const cause = editor.getState().lastChangeKey;
    if (!cause) return;
    const old = new Map(before.map((p) => [p.pieceId, shapeOf(p)]));
    const changed = new Set(
      pieces.filter((p) => old.get(p.pieceId) !== shapeOf(p)).map((p) => p.pieceId),
    );
    if (!changed.size) return;
    const m = messages.getState();
    const followed = m.followed.pieces;
    m.followed.pieces = null;
    if (followed && [...changed].every((id) => followed.has(id))) return;
    const fixes = followUps(before, pieces, changed) as FollowUp[];
    // A question whose pieces were since changed by hand is settled by that change.
    for (const q of m.items)
      if (
        q.state === 'open' &&
        q.topic === FOLLOW_UP &&
        storedFollowUps(q).some((f) => changed.has(f.pieceId))
      )
        m.answer(q.id, 'Changed by hand', cause);
    if (!fixes.length) return;
    const stored: StoredFollowUp[] = fixes.map((f) => ({
      pairId: f.pair.id,
      pairLabel: f.pair.label,
      status: f.pair.status,
      pieceId: f.piece.pieceId,
      pieceName: f.piece.name,
      edge: f.edge,
      targetMm: f.targetMm,
      ...(f.shapeAlong ? { shapeAlong: f.shapeAlong } : {}),
      label: f.label,
      basis: basisOf(f.piece),
    }));
    const names = pieces.filter((p) => changed.has(p.pieceId)).map((p) => p.name);
    const pieceIds = [...new Set([...stored.map((f) => f.pieceId), ...changed])];
    m.post({
      kind: 'question',
      topic: FOLLOW_UP,
      text: `${names.join(', ')} changed. ${
        stored.length === 1 ? 'A joined piece no longer fits' : 'Joined pieces no longer fit'
      } — update ${stored.length === 1 ? 'it' : 'them'}?`,
      pieceIds,
      cause,
      payload: { fixes: stored },
      replaces: { topic: FOLLOW_UP, pieceIds },
    });
  }, [pieces, editable, editor, messages]);
}

/** Answering a relativity question: applies the chosen follow-ups as one change. */
export function useAnswerFollowUp() {
  const editor = useEditorStore();
  const messages = useMessagesStore();
  const changePieces = useChangePieces();
  /** Applies the chosen follow-ups of a question as one change and answers it. */
  const answer = useCallback(
    (message: EditorMessage, chosen: StoredFollowUp[]) => {
      const current = editor.getState().display.patternPieces ?? [];
      const usable = chosen.filter((f) => !isStale(f, current));
      if (!usable.length) return false;
      const fixes = usable.map(
        (f) =>
          ({
            pair: { id: f.pairId, label: f.pairLabel, status: f.status },
            piece: current.find((p) => p.pieceId === f.pieceId)!,
            edge: f.edge,
            targetMm: f.targetMm,
            label: f.label,
            ...(f.shapeAlong ? { shapeAlong: f.shapeAlong } : {}),
          }) as unknown as FollowUp,
      );
      const fixed = applyFollowUps(current, fixes) as PatternPiece[];
      messages.getState().followed.pieces = new Set(fixed.map((p) => p.pieceId));
      const before = editor.getState().lastChangeKey;
      changePieces({
        upsert: fixed,
        remove: [],
        label: `Follow the change: ${fixed.map((p) => p.name).join(', ')}`,
      });
      const after = editor.getState().lastChangeKey;
      messages
        .getState()
        .answer(
          message.id,
          `Updated ${fixed.map((p) => p.name).join(', ')}`,
          after && after !== before ? after : null,
        );
      return true;
    },
    [editor, messages, changePieces],
  );

  return answer;
}
