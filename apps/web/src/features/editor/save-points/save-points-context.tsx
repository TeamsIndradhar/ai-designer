'use client';

import type { SavePoint } from '@ai-designer/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { queryKeys } from '@/lib/query/keys';

import { useEditorStore } from '../store-context';

import { savePointsApi, type SavePointsApi } from './api';

/**
 * Save points (owner request R2, ADR-094): Ctrl+S / the Save point button make a named snapshot of
 * the working copy; the editor also makes automatic ones (before an AI change, before a restore —
 * server side —, every 10 minutes of editing, when the editor is hidden with changes). Restoring
 * is one undoable operation.
 */

/** Minutes of editing between automatic save points. */
export const AUTO_EVERY_MS = 10 * 60_000;
const AUTO_KEY = 'aid:save-points:auto';

interface Tracker {
  /** Labels of the changes since the last save point (for its default name). */
  labels: string[];
  /** Something changed since the last save point. */
  dirty: boolean;
  lastAt: number;
  /** Automatic save points on (per browser). */
  auto: boolean;
}

interface Ctx {
  api: SavePointsApi;
  orgId: string;
  designId: string;
  tracker: StoreApi<Tracker>;
}

const SavePointsContext = createContext<Ctx | null>(null);

const readAuto = () => {
  try {
    return globalThis.localStorage?.getItem(AUTO_KEY) !== '0';
  } catch {
    return true;
  }
};

export const clock = (d = new Date()) =>
  d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** "14:32 — Reshape Left sleeve, Add 3 marks +2" */
export function defaultName(labels: readonly string[], prefix = ''): string {
  const unique = [...new Set([...labels].reverse())];
  const shown = unique.slice(0, 3).map((l) => (l.length > 40 ? `${l.slice(0, 39)}…` : l));
  const more = unique.length > 3 ? ` +${unique.length - 3}` : '';
  const what = shown.length ? `${shown.join(', ')}${more}` : 'no changes since the last one';
  return `${clock()} — ${prefix}${what}`.slice(0, 120);
}

export function SavePointsProvider({
  orgId,
  designId,
  children,
}: {
  orgId: string;
  designId: string;
  children: ReactNode;
}) {
  const editor = useEditorStore();
  const value = useMemo<Ctx>(
    () => ({
      api: savePointsApi(orgId, designId),
      orgId,
      designId,
      tracker: createStore<Tracker>()(() => ({
        labels: [],
        dirty: false,
        lastAt: Date.now(),
        auto: readAuto(),
      })),
    }),
    [orgId, designId],
  );
  // Follow the editor: every acknowledged change (or undo / redo) makes the design differ.
  useEffect(
    () =>
      editor.subscribe((s, prev) => {
        const t = value.tracker;
        if (s.lastOperation && s.lastOperation.id !== prev.lastOperation?.id)
          t.setState({ labels: [...t.getState().labels, s.lastOperation.label].slice(-30) });
        if (s.server.version !== prev.server.version) t.setState({ dirty: true });
      }),
    [editor, value],
  );
  return <SavePointsContext.Provider value={value}>{children}</SavePointsContext.Provider>;
}

function useCtx(): Ctx {
  const v = useContext(SavePointsContext);
  if (!v) throw new Error('useSavePoints must be used inside <SavePointsProvider>');
  return v;
}

export function useSavePointList() {
  const { api, orgId, designId } = useCtx();
  return useQuery({
    queryKey: queryKeys.org(orgId).savePoints(designId),
    queryFn: () => api.list(),
  });
}

export function useAutoSavePoints(): [boolean, (on: boolean) => void] {
  const { tracker } = useCtx();
  const auto = useStore(tracker, (t) => t.auto);
  return [
    auto,
    (on) => {
      tracker.setState({ auto: on });
      try {
        globalThis.localStorage?.setItem(AUTO_KEY, on ? '1' : '0');
      } catch {
        // per-browser convenience only
      }
    },
  ];
}

export interface MakeSavePoint {
  name?: string;
  auto?: boolean;
  reason?: SavePoint['reason'];
  /** Automatic ones: only when something changed since the last save point. */
  onlyIfChanged?: boolean;
  quiet?: boolean;
}

export function useSavePoints() {
  const { api, orgId, designId, tracker } = useCtx();
  const editor = useEditorStore();
  const qc = useQueryClient();
  const refresh = () =>
    void qc.invalidateQueries({ queryKey: queryKeys.org(orgId).savePoints(designId) });

  const create = async (opts: MakeSavePoint = {}): Promise<SavePoint | null> => {
    const s = editor.getState();
    if (!s.meta.capabilities.canEdit || s.inspect) {
      await s.flush();
      return null;
    }
    const t = tracker.getState();
    if (opts.auto && (!t.auto || (opts.onlyIfChanged && !t.dirty))) return null;
    // A save point is of the working copy as stored: send pending changes first.
    await s.flush();
    const name = opts.name?.trim() || defaultName(t.labels);
    try {
      const sp = await api.create({
        id: globalThis.crypto.randomUUID(),
        name,
        auto: !!opts.auto,
        reason: opts.reason ?? 'manual',
      });
      tracker.setState({ labels: [], dirty: false, lastAt: Date.now() });
      refresh();
      if (!opts.quiet) toast.success(`Save point “${sp.name}”`, { duration: 2500 });
      return sp;
    } catch (e) {
      if (!opts.quiet) toast.error('Could not make a save point');
      console.warn('save point failed', e);
      return null;
    }
  };

  const restore = async (sp: SavePoint): Promise<boolean> => {
    const ok = await editor
      .getState()
      .runOperation(`Restore save point “${sp.name}”`, (expectedVersion) =>
        api.restore(sp.id, {
          expectedVersion,
          beforeName: defaultName(tracker.getState().labels, 'before restoring: '),
        }),
      );
    if (ok) tracker.setState({ labels: [], dirty: false, lastAt: Date.now() });
    refresh();
    return ok;
  };

  const rename = async (sp: SavePoint, name: string) => {
    await api.rename(sp.id, name);
    refresh();
  };
  const remove = async (sp: SavePoint) => {
    await api.remove(sp.id);
    refresh();
  };
  const detail = (sp: SavePoint) => api.get(sp.id);

  return { create, restore, rename, remove, detail };
}

/**
 * Automatic save points while editing: every 10 minutes of changes, and when the editor is hidden
 * (tab switched, window closed) with changes since the last save point.
 */
export function useAutomaticSavePoints() {
  const { tracker } = useCtx();
  const { create } = useSavePoints();
  const createRef = useRef(create);
  useEffect(() => {
    createRef.current = create;
  });
  useEffect(() => {
    const tick = setInterval(() => {
      const t = tracker.getState();
      if (t.auto && t.dirty && Date.now() - t.lastAt >= AUTO_EVERY_MS)
        void createRef.current({
          auto: true,
          reason: 'interval',
          onlyIfChanged: true,
          quiet: true,
          name: defaultName(t.labels, 'auto: '),
        });
    }, 60_000);
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      const t = tracker.getState();
      if (t.auto && t.dirty)
        void createRef.current({
          auto: true,
          reason: 'leave',
          onlyIfChanged: true,
          quiet: true,
          name: defaultName(t.labels, 'on leaving: '),
        });
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [tracker]);
}
