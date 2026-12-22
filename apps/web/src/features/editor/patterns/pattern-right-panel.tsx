'use client';

import { useEffect, useRef } from 'react';

import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { GeneratedPanel } from '../looks/generated-panel';
import { LooksPanel } from '../looks/looks-panel';
import { MessagesPanel, useOpenMessageCount } from '../messages/messages-panel';
import { useEditor } from '../store-context';

import { ConfigurationPanel } from './configuration-panel';
import {
  type PatternSideTab,
  type SideScope,
  usePatternSideTab,
  useSideScope,
} from './library-store';
import { MaterialsPanel } from './materials-panel';
import { PatternLibraryPanel } from './pattern-library-panel';
import { WholeGarment } from './pattern-ui';
import { PatternPieceList, PatternSidePanel, useFitIssueCount } from './pattern-workspace';
import { PieceChanges, PieceFabric, PieceMaterials, useSelectedPiece } from './piece-panels';
import { SketchPanel } from './sketch-panel';

/**
 * The pattern editor's sidebar (ADR-062, one sidebar since S2; two groups since ADR-127): on top the
 * tabs of the highlighted piece, below a line the tabs of the whole garment. Both groups always
 * show, so nothing appears or disappears with the selection; the piece's tabs wait for a piece.
 */
export const usePatternRightTab = usePatternSideTab;

interface Tab {
  id: PatternSideTab;
  label: string;
}
/** Owner's names and order (2026-12-22). */
const PIECE_TABS: readonly Tab[] = [
  { id: 'measure', label: 'Measurement' },
  { id: 'fit', label: 'Fit defects' },
  { id: 'sketch', label: 'Edit pattern' },
  { id: 'library', label: 'Library' },
  { id: 'fabric', label: 'Fabric' },
  { id: 'materials', label: 'Materials' },
  { id: 'changes', label: 'View changes' },
];
const GARMENT_TABS: readonly Tab[] = [
  { id: 'pieces', label: 'Pieces' },
  { id: 'configuration', label: 'Global configuration' },
  { id: 'fit', label: 'Fit defects' },
  { id: 'sketch', label: 'Edit pattern' },
  { id: 'library', label: 'Library' },
  { id: 'fabric', label: 'Fabric' },
  { id: 'materials', label: 'Materials' },
  { id: 'looks', label: 'Generated output' },
  { id: 'messages', label: 'Messages' },
  { id: 'references', label: 'Reference' },
];
const has = (tabs: readonly Tab[], id: PatternSideTab) => tabs.some((t) => t.id === id);

/** The open tab and its group; a tab that only one group has opens that group. */
function useSide() {
  const piece = useSelectedPiece();
  const { tab, setTab } = usePatternSideTab();
  const { scope, setScope } = useSideScope();
  const inScope = has(scope === 'piece' ? PIECE_TABS : GARMENT_TABS, tab);
  const side: SideScope = !piece
    ? 'garment'
    : inScope
      ? scope
      : has(PIECE_TABS, tab)
        ? 'piece'
        : 'garment';
  // Without a piece, a piece-only tab has nothing to show.
  const open = side === 'garment' && !has(GARMENT_TABS, tab) ? 'pieces' : tab;
  return { piece, side, open, setTab, setScope };
}

/** Selecting a piece opens its tabs (the same one when it has it); clearing it goes back. */
function useFollowSelection() {
  const pieceId = useSelectedPiece()?.pieceId ?? null;
  const before = useRef(pieceId);
  useEffect(() => {
    if (before.current === pieceId) return;
    const was = before.current;
    before.current = pieceId;
    const { tab, setTab } = usePatternSideTab.getState();
    useSideScope.getState().setScope(pieceId ? 'piece' : 'garment');
    if (pieceId && !was && !has(PIECE_TABS, tab)) setTab('measure');
    if (!pieceId && !has(GARMENT_TABS, tab)) setTab('pieces');
  }, [pieceId]);
}

export function PatternRightTabs() {
  useFollowSelection();
  const messages = useOpenMessageCount();
  const fit = useFitIssueCount();
  const { piece, side, open, setTab, setScope } = useSide();
  const group = (scope: SideScope, label: string, tabs: readonly Tab[]) => (
    <div
      role="tablist"
      aria-label={label}
      className="flex flex-wrap gap-1"
      data-testid={`side-${scope}`}
    >
      {tabs.map((t) => {
        const on = side === scope && open === t.id;
        const badge =
          scope === 'garment' ? { messages, fit }[t.id as 'messages' | 'fit'] : undefined;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls="pattern-right-panel"
            tabIndex={on ? 0 : -1}
            disabled={scope === 'piece' && !piece}
            onClick={() => {
              setScope(scope);
              setTab(t.id);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              const all = [...e.currentTarget.parentElement!.querySelectorAll('button')];
              const next =
                all[
                  (all.indexOf(e.currentTarget) + (e.key === 'ArrowRight' ? 1 : all.length - 1)) %
                    all.length
                ]!;
              next.focus();
              next.click();
            }}
            className={cn(
              'flex h-6 items-center rounded border px-2 text-[11px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40',
              choice(on),
            )}
            data-testid={`tab-${scope}-${t.id}`}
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
      })}
    </div>
  );
  return (
    <div className="flex shrink-0 flex-col border-b" data-testid="side-tabs">
      <section
        className={cn('flex flex-col gap-1.5 p-2', side === 'piece' && 'bg-primary/5')}
        aria-label="Highlighted piece"
      >
        <h2 className="flex items-baseline gap-1.5 text-[11px] text-muted-foreground">
          <span className="font-semibold">Highlighted piece</span>
          <span
            className={cn('min-w-0 truncate', piece && 'font-semibold text-foreground')}
            data-testid="side-piece-name"
          >
            {piece ? piece.name : 'none — click a piece to work on it'}
          </span>
        </h2>
        {group('piece', 'Highlighted piece', PIECE_TABS)}
      </section>
      <section
        className={cn('flex flex-col gap-1.5 border-t p-2', side === 'garment' && 'bg-primary/5')}
        aria-label="Whole garment"
      >
        <h2 className="text-[11px] font-semibold text-muted-foreground">Whole garment</h2>
        {group('garment', 'Whole garment', GARMENT_TABS)}
      </section>
    </div>
  );
}

export function PatternRightContent() {
  const { piece, side, open } = useSide();
  const own = side === 'piece' ? piece : null;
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
    ) : open === 'changes' && own ? (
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
      <References />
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
      {/* The piece list keeps showing which piece is highlighted. */}
      {side === 'garment' && open !== 'pieces' ? <WholeGarment>{panel}</WholeGarment> : panel}
    </div>
  );
}

const NO_SOURCES: never[] = [];

function References() {
  const sources = useEditor((s) => s.display.sources) ?? NO_SOURCES;
  const { active } = useOrganization();
  if (!sources.length)
    return <p className="p-3 text-[12px] text-muted-foreground">No reference images.</p>;
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-3" data-testid="references-panel">
      {sources.map((s) => (
        <figure key={s.assetId} className="flex flex-col gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={assetContentUrl(active.id, s.assetId, 'preview_1024')}
            alt={s.label ?? 'Reference'}
            className="w-full rounded-md border bg-white object-contain"
          />
          <figcaption className="text-[11px] text-muted-foreground">
            {s.label ?? s.role} · {s.role}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
