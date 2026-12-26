'use client';

import { createContext, type ReactNode, useContext, useEffect } from 'react';
import { useStore } from 'zustand';

import { useEditorStore } from '../store-context';

import type { MessagesState, MessagesStore } from './messages-store';

const MessagesContext = createContext<MessagesStore | null>(null);

/**
 * Provides the editor's messages (R3) and keeps them in step with undo / redo: an undone change
 * withdraws the messages it raised and reopens the questions it answered; redo puts them back.
 */
export function MessagesProvider({
  store,
  children,
}: {
  store: MessagesStore;
  children: ReactNode;
}) {
  const editor = useEditorStore();
  // Only pattern designs have the Messages panel: the component editor never asks for the list.
  const panel = useStore(editor, (s) => !!s.display.patternSpec);
  useEffect(() => {
    if (panel && !store.getState().loaded) void store.getState().load();
  }, [store, panel]);
  useEffect(
    () =>
      editor.subscribe((s, prev) => {
        const e = s.historyEvent;
        if (e && e !== prev.historyEvent) store.getState().history(e.direction, e.causes);
      }),
    [editor, store],
  );
  return <MessagesContext.Provider value={store}>{children}</MessagesContext.Provider>;
}

export function useMessagesStore(): MessagesStore {
  const store = useContext(MessagesContext);
  if (!store) throw new Error('useMessages must be used inside <MessagesProvider>');
  return store;
}

export function useMessages<T>(selector: (state: MessagesState) => T): T {
  return useStore(useMessagesStore(), selector);
}

/**
 * Logs a note in the Messages panel (instead of a toast), tied to the last change made here so
 * undoing that change withdraws it.
 */
export function useEditorNote() {
  const store = useMessagesStore();
  const editor = useEditorStore();
  return (
    kind: 'info' | 'ai' | 'warning',
    text: string,
    pieceIds: string[] = [],
    /** False for a note no change raised. */
    caused = true,
  ) =>
    store.getState().post({
      kind,
      topic: 'editor',
      text,
      pieceIds,
      cause: caused ? editor.getState().lastChangeKey : null,
    });
}
