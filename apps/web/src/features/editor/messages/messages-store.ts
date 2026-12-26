import type { EditorMessage } from '@ai-designer/contracts';
import { createStore, type StoreApi } from 'zustand/vanilla';

import type { MessagesApi } from './api';

/**
 * The editor's Messages panel state (owner request R3, ADR-093): questions, warnings and notes
 * raised while editing, kept with the design. Changes show at once and are sent in order behind
 * the scenes; the server stays the record (a reload lists the same messages).
 */

export const REPLACED = 'Replaced by a newer message';

/** The designer's own notes (ADR-129): kept with the messages, shown under Reference notes only. */
export const REFERENCE_NOTE = 'reference_note';
export const isNote = (m: Pick<EditorMessage, 'topic'>) => m.topic === REFERENCE_NOTE;

export interface PostMessage {
  kind: EditorMessage['kind'];
  topic: string;
  text: string;
  pieceIds?: string[];
  /** The local id of the change that raised it (undo withdraws it). */
  cause?: string | null;
  payload?: unknown;
  /** Open messages of this topic about any of these pieces are replaced. */
  replaces?: { topic: string; pieceIds: string[] };
  /** The server did not take it: it is removed again, and the writer is told. */
  onFail?: () => void;
}

export interface MessagesState {
  items: EditorMessage[];
  loaded: boolean;
  /**
   * Pieces just changed by answering a question: their change must not raise another question
   * (no ping-pong). Mutable, not rendered.
   */
  followed: { pieces: Set<string> | null };
  load(): Promise<void>;
  post(message: PostMessage): string;
  answer(id: string, answer: string, answerCause?: string | null): void;
  dismiss(id: string): void;
  /** Dismiss every open note (info / error) — questions and warnings stay. */
  dismissNotes(): void;
  /** An undo / redo of editor changes: withdraw / reopen what they raised or answered. */
  history(direction: 'undo' | 'redo', causes: string[]): void;
}

export type MessagesStore = StoreApi<MessagesState>;

export function createMessagesStore(
  api: MessagesApi,
  deps: { userId: string | null; newId?: () => string; now?: () => string } = { userId: null },
): MessagesStore {
  const newId = deps.newId ?? (() => globalThis.crypto.randomUUID());
  const now = deps.now ?? (() => new Date().toISOString());
  // Writes go out one after another so the server sees them in the order they were made.
  let chain: Promise<unknown> = Promise.resolve();
  const send = (fn: () => Promise<unknown>, onFail?: () => void) => {
    chain = chain.then(fn).catch((e: unknown) => {
      console.warn('Editor message not saved', e);
      onFail?.();
    });
    return chain;
  };

  return createStore<MessagesState>()((set, get) => {
    const patch = (id: string, fields: Partial<EditorMessage>) =>
      set({
        items: get().items.map((m) => (m.id === id ? { ...m, ...fields, updatedAt: now() } : m)),
      });

    return {
      items: [],
      loaded: false,
      followed: { pieces: null },

      async load() {
        try {
          const res = await api.list();
          // Keep messages posted before the list arrived.
          const known = new Set(res.items.map((m) => m.id));
          set({
            items: [...get().items.filter((m) => !known.has(m.id)), ...res.items].sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt),
            ),
            loaded: true,
          });
        } catch (e) {
          console.warn('Editor messages not loaded', e);
          set({ loaded: true });
        }
      },

      post(message) {
        const id = newId();
        const at = now();
        const pieceIds = message.pieceIds ?? [];
        const replaced = message.replaces;
        const items = get().items.map((m) =>
          replaced &&
          m.state === 'open' &&
          m.topic === replaced.topic &&
          m.pieceIds.some((p) => replaced.pieceIds.includes(p))
            ? { ...m, state: 'withdrawn' as const, answer: REPLACED, updatedAt: at }
            : m,
        );
        const item: EditorMessage = {
          id,
          designId: '',
          kind: message.kind,
          topic: message.topic,
          text: message.text,
          pieceIds,
          cause: message.cause ?? null,
          state: 'open',
          answer: null,
          answerCause: null,
          answeredBy: null,
          answeredAt: null,
          payload: message.payload ?? null,
          createdBy: deps.userId,
          createdAt: at,
          updatedAt: at,
        };
        set({ items: [item, ...items] });
        void send(
          () =>
            api.create({
              id,
              kind: message.kind,
              topic: message.topic,
              text: message.text.slice(0, 2000),
              pieceIds,
              cause: message.cause ?? null,
              ...(message.payload !== undefined ? { payload: message.payload } : {}),
              ...(replaced ? { replaces: replaced } : {}),
            }),
          message.onFail
            ? () => {
                set({ items: get().items.filter((m) => m.id !== id) });
                message.onFail?.();
              }
            : undefined,
        );
        return id;
      },

      answer(id, answer, answerCause = null) {
        patch(id, {
          state: 'answered',
          answer,
          answerCause,
          answeredBy: deps.userId,
          answeredAt: now(),
        });
        void send(() => api.update(id, { state: 'answered', answer, answerCause }));
      },

      dismiss(id) {
        patch(id, { state: 'dismissed' });
        void send(() => api.update(id, { state: 'dismissed' }));
      },

      dismissNotes() {
        const ids = get()
          .items.filter(
            (m) => m.state === 'open' && !isNote(m) && (m.kind === 'info' || m.kind === 'error'),
          )
          .map((m) => m.id);
        for (const id of ids) get().dismiss(id);
      },

      history(direction, causes) {
        if (!causes.length) return;
        const c = new Set(causes);
        // Nothing here was raised or answered by these changes: nothing to tell the server.
        if (
          !get().items.some(
            (m) => (m.cause && c.has(m.cause)) || (m.answerCause && c.has(m.answerCause)),
          )
        )
          return;
        const at = now();
        set({
          items: get().items.map((m): EditorMessage => {
            if (direction === 'undo') {
              if (m.cause && c.has(m.cause) && (m.state === 'open' || m.state === 'dismissed'))
                return { ...m, state: 'withdrawn', updatedAt: at };
              if (m.answerCause && c.has(m.answerCause) && m.state === 'answered')
                return { ...m, state: 'open', updatedAt: at };
            } else {
              if (m.cause && c.has(m.cause) && m.state === 'withdrawn' && m.answer !== REPLACED)
                return { ...m, state: 'open', updatedAt: at };
              if (m.answerCause && c.has(m.answerCause) && m.state === 'open')
                return { ...m, state: 'answered', updatedAt: at };
            }
            return m;
          }),
        });
        void send(() => api.history(direction, causes));
      },
    };
  });
}

export const openCount = (items: readonly EditorMessage[]): number =>
  items.filter((m) => m.state === 'open' && !isNote(m)).length;
