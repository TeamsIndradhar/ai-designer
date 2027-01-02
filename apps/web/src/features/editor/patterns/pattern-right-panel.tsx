'use client';

import { XIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { GeneratedPanel } from '../looks/generated-panel';
import { LooksPanel } from '../looks/looks-panel';
import { MessagesPanel, useOpenMessageCount } from '../messages/messages-panel';
import { SavedPurchaseOrders } from '../studio/purchase-order';

import { usePromptScope } from './ai-prompt-bar';
import { ConfigurationPanel } from './configuration-panel';
import { type PatternSideTab, usePatternSideTab } from './library-store';
import { MarkingsPanel } from './markings-panel';
import { MaterialsPanel } from './materials-panel';
import { PatternLibraryPanel } from './pattern-library-panel';
import { usePatternUi, WholeGarment } from './pattern-ui';
import { PatternPieceList, PatternSidePanel, useFitIssueCount } from './pattern-workspace';
import { PieceChanges, PieceFabric, PieceMaterials, useSelectedPiece } from './piece-panels';
import { ReferenceNotes } from './reference-notes';
import { SketchPanel } from './sketch-panel';

/**
 * The pattern editor's sidebar (ADR-129): one set of tabs. “Highlight pattern pieces” lists the
 * pieces, “Highlight whole garment” lights all of them (ADR-131); picking one (there or on the canvas) turns the tabs below to that piece, and with nothing
 * picked they are about the whole garment. The garment's own settings are apart, at the bottom.
 */
export const usePatternRightTab = usePatternSideTab;

interface Tab {
  id: PatternSideTab;
  label: string;
}
/** Owner's names and order (2026-12-24). */
const PIECES: Tab = { id: 'pieces', label: 'Highlight pattern pieces' };
const WORK_TABS: readonly Tab[] = [
  { id: 'measure', label: 'Measurement' },
  { id: 'fit', label: 'Fit defects' },
  { id: 'sketch', label: 'Edit tool' },
  { id: 'markings', label: 'Masking' },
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
  const { whole } = usePatternUi();
  const pieceId = useSelectedPiece()?.pieceId ?? null;
  const before = useRef(pieceId);
  useEffect(() => {
    if (before.current === pieceId) return;
    before.current = pieceId;
    const { tab, setTab } = usePatternSideTab.getState();
    if (pieceId && !has(WORK_TABS, tab)) setTab('measure');
    if (!pieceId && !whole && tab === 'measure') setTab('pieces');
  }, [pieceId, whole]);
}

/** The group of tools a tab belongs to; tabs without one go with the arrow. */
const groupOf = (tab: PatternSideTab) =>
  tab === 'sketch' ? 'sketch' : tab === 'markings' ? 'details' : 'select';

/** The bar above the canvas follows the sidebar, also when something else opened the tab. */
function useFollowTab() {
  const { category, setCategory } = usePatternUi();
  const tab = usePatternSideTab((s) => s.tab);
  const latest = useRef({ category, setCategory });
  useEffect(() => {
    latest.current = { category, setCategory };
  });
  useEffect(() => {
    const now = latest.current;
    const group = groupOf(tab);
    if (now.category === group) return;
    // Points and the other groups have no tab of their own: only a click on a tab ends them.
    if (group !== 'select' || now.category === 'sketch' || now.category === 'details')
      now.setCategory(group);
  }, [tab]);
}

export function PatternRightTabs() {
  useFollowSelection();
  useFollowTab();
  const messages = useOpenMessageCount();
  const fit = useFitIssueCount();
  const piece = useSelectedPiece();
  const { whole, setWhole, category, setCategory } = usePatternUi();
  const { tab: open, setTab } = usePatternSideTab();
  /** Every piece lit; the tabs below then work on the garment as one. */
  const highlightWhole = () => {
    usePromptScope.getState().clear();
    setWhole(!whole);
    if (!whole && open === 'pieces') setTab('measure');
    if (whole && open === 'measure') setTab('pieces');
  };
  const button = (t: Tab, wide = false) => {
    const on = open === t.id || (t.id === 'looks' && open === 'generated');
    // Working on one piece keeps “Highlight pattern pieces” chosen, whatever tab is open.
    const lit = on || (t.id === 'pieces' && !!piece && !whole);
    const badge = { messages, fit }[t.id as 'messages' | 'fit'];
    return (
      <button
        key={t.id}
        type="button"
        role="tab"
        aria-selected={on}
        aria-controls="pattern-right-panel"
        tabIndex={on ? 0 : -1}
        onClick={() => {
          if (t.id === 'pieces' && whole) setWhole(false);
          setTab(t.id);
          if (category !== groupOf(t.id)) setCategory(groupOf(t.id));
        }}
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
          wide ? 'h-8 min-w-0 flex-1 justify-center gap-1.5 text-[11px]' : 'h-6 text-[11px]',
          choice(lit),
        )}
        data-testid={`tab-${t.id}`}
      >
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
        <div className="flex gap-1.5" role="presentation">
          {button(PIECES, true)}
          <button
            type="button"
            aria-pressed={whole}
            onClick={highlightWhole}
            className={cn(
              'flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded border px-2 text-[11px] font-semibold whitespace-nowrap',
              choice(whole),
            )}
            data-testid="highlight-whole"
          >
            Highlight whole garment
          </button>
        </div>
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
              onClick={highlightWhole}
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
    ) : open === 'markings' ? (
      <MarkingsPanel />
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
        <SavedPurchaseOrders />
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
