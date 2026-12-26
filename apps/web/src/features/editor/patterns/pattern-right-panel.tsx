'use client';

import { ScissorsIcon, XIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { GeneratedPanel } from '../looks/generated-panel';
import { LooksPanel } from '../looks/looks-panel';
import { MessagesPanel, useOpenMessageCount } from '../messages/messages-panel';

import { ConfigurationPanel } from './configuration-panel';
import { type PatternSideTab, usePatternSideTab } from './library-store';
import { MaterialsPanel } from './materials-panel';
import { PatternLibraryPanel } from './pattern-library-panel';
import { usePatternUi, WholeGarment } from './pattern-ui';
import { PatternPieceList, PatternSidePanel, useFitIssueCount } from './pattern-workspace';
import { PieceChanges, PieceFabric, PieceMaterials, useSelectedPiece } from './piece-panels';
import { ReferenceNotes } from './reference-notes';
import { SketchPanel } from './sketch-panel';

/**
 * The pattern editor's sidebar (ADR-129): one set of tabs. “Highlight patterns for editing” lists the
 * pieces; picking one (there or on the canvas) turns the tabs below to that piece, and with nothing
 * picked they are about the whole garment. The garment's own settings are apart, at the bottom.
 */
export const usePatternRightTab = usePatternSideTab;

interface Tab {
  id: PatternSideTab;
  label: string;
}
/** Owner's names and order (2026-12-24). */
const PIECES: Tab = { id: 'pieces', label: 'Highlight patterns for editing' };
const WORK_TABS: readonly Tab[] = [
  { id: 'measure', label: 'Measurement' },
  { id: 'fit', label: 'Fit defects' },
  { id: 'sketch', label: 'Edit tool' },
  { id: 'library', label: 'Component library' },
  { id: 'fabric', label: 'Fabric library' },
  { id: 'materials', label: 'Material library' },
  { id: 'messages', label: 'Messages' },
  { id: 'changes', label: 'View changes' },
  { id: 'references', label: 'Reference notes' },
];
const GARMENT_TABS: readonly Tab[] = [
  { id: 'configuration', label: 'Global configuration' },
  { id: 'looks', label: 'Generated output' },
];
const has = (tabs: readonly Tab[], id: PatternSideTab) => tabs.some((t) => t.id === id);

/** Picking a piece opens its measurements, unless a tab that can show the piece is already open. */
function useFollowSelection() {
  const pieceId = useSelectedPiece()?.pieceId ?? null;
  const before = useRef(pieceId);
  useEffect(() => {
    if (before.current === pieceId) return;
    before.current = pieceId;
    const { tab, setTab } = usePatternSideTab.getState();
    if (pieceId && !has(WORK_TABS, tab)) setTab('measure');
    if (!pieceId && tab === 'measure') setTab('pieces');
  }, [pieceId]);
}

export function PatternRightTabs() {
  useFollowSelection();
  const messages = useOpenMessageCount();
  const fit = useFitIssueCount();
  const piece = useSelectedPiece();
  const { setSelected } = usePatternUi();
  const { tab: open, setTab } = usePatternSideTab();
  const button = (t: Tab, wide = false) => {
    const on = open === t.id || (t.id === 'looks' && open === 'generated');
    const badge = { messages, fit }[t.id as 'messages' | 'fit'];
    return (
      <button
        key={t.id}
        type="button"
        role="tab"
        aria-selected={on}
        aria-controls="pattern-right-panel"
        tabIndex={on ? 0 : -1}
        onClick={() => setTab(t.id)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          const all = [
            ...e.currentTarget
              .closest('[role="tablist"]')!
              .querySelectorAll<HTMLButtonElement>('[role="tab"]'),
          ];
          const step = e.key === 'ArrowRight' ? 1 : all.length - 1;
          const next = all[(all.indexOf(e.currentTarget) + step) % all.length]!;
          next.focus();
          next.click();
        }}
        className={cn(
          'flex items-center rounded border px-2 font-semibold whitespace-nowrap',
          wide ? 'h-8 w-full justify-center gap-1.5 text-[12px]' : 'h-6 text-[11px]',
          choice(on),
        )}
        data-testid={`tab-${t.id}`}
      >
        {wide ? <ScissorsIcon className="size-3.5" aria-hidden /> : null}
        {t.label}
        {badge ? (
          <span
            className="ml-1 rounded-full bg-amber-500 px-1.5 text-[10px] text-white"
            data-testid={`pattern-right-badge-${t.id}`}
          >
            {badge}
          </span>
        ) : null}
      </button>
    );
  };
  return (
    <div
      role="tablist"
      aria-label="Sidebar"
      className="flex shrink-0 flex-col border-b"
      data-testid="side-tabs"
    >
      <div className="flex flex-col gap-2 p-2">
        {button(PIECES, true)}
        <div
          className="flex h-6 items-center gap-1.5 rounded bg-primary/5 px-2 text-[11px]"
          role="presentation"
        >
          <span className="shrink-0 text-muted-foreground">Working on</span>
          <span className="min-w-0 truncate font-semibold" data-testid="side-piece-name">
            {piece ? piece.name : 'the whole garment'}
          </span>
          {piece ? (
            <button
              type="button"
              className="ml-auto flex shrink-0 items-center gap-0.5 rounded px-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => setSelected(null)}
              data-testid="side-whole-garment"
            >
              <XIcon className="size-3" aria-hidden /> Whole garment
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1" role="presentation">
          {WORK_TABS.map((t) => button(t))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1 border-t p-2" role="presentation">
        <span className="mr-1 text-[11px] text-muted-foreground">Garment settings</span>
        {GARMENT_TABS.map((t) => button(t))}
      </div>
    </div>
  );
}

export function PatternRightContent() {
  const own = useSelectedPiece();
  const open = usePatternSideTab((s) => s.tab);
  const panel =
    open === 'pieces' ? (
      <PatternPieceList />
    ) : open === 'library' ? (
      <PatternLibraryPanel />
    ) : open === 'sketch' ? (
      <SketchPanel />
    ) : open === 'messages' ? (
      <MessagesPanel />
    ) : open === 'configuration' ? (
      <ConfigurationPanel />
    ) : open === 'fabric' ? (
      own ? (
        <PieceFabric piece={own} />
      ) : (
        <MaterialsPanel only="fabric" />
      )
    ) : open === 'materials' ? (
      own ? (
        <PieceMaterials piece={own} />
      ) : (
        <MaterialsPanel only="materials" />
      )
    ) : open === 'changes' ? (
      <PieceChanges piece={own} />
    ) : open === 'looks' || open === 'generated' ? (
      // V4: Looks and Generated in one tab, "Generated output".
      <div className="flex h-full min-h-0 flex-col overflow-auto">
        <LooksPanel />
        <div className="border-t">
          <GeneratedPanel />
        </div>
      </div>
    ) : open === 'references' ? (
      <ReferenceNotes />
    ) : (
      <div className="flex h-full min-h-0 flex-col">
        <PatternSidePanel tab={open === 'fit' ? 'fit' : 'measure'} />
      </div>
    );
  return (
    <div
      role="tabpanel"
      id="pattern-right-panel"
      aria-label={own ? own.name : 'Whole garment'}
      className="h-full min-h-0"
    >
      {/* The garment's settings are about all of it, whatever piece is picked. */}
      {has(GARMENT_TABS, open) ? <WholeGarment>{panel}</WholeGarment> : panel}
    </div>
  );
}
