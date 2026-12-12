'use client';

import { LibraryIcon, RulerIcon } from 'lucide-react';

import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { cn } from '@/lib/utils';

import { PanelTabContent, PanelTabs } from '../components/panel-tabs';
import { GeneratedPanel } from '../looks/generated-panel';
import { LooksPanel } from '../looks/looks-panel';
import { MessagesPanel, useOpenMessageCount } from '../messages/messages-panel';
import { HistoryPanel } from '../revisions/history-panel';
import { useEditor } from '../store-context';

import { BriefPanel } from './brief-panel';
import { ConfigurationPanel } from './configuration-panel';
import { type PatternSideTab, usePatternSideTab } from './library-store';
import { MaterialsPanel } from './materials-panel';
import { PatternLibraryPanel } from './pattern-library-panel';
import { usePatternUi } from './pattern-ui';
import { PatternPieceList, PatternSidePanel, useFitIssueCount } from './pattern-workspace';
import { SketchPanel } from './sketch-panel';

/**
 * The pattern editor's sidebar (ADR-062; one sidebar since owner request S2): pieces, measurements
 * (Measure = the piece's measurements on top, its size, cut and transformations below), sizes,
 * style, seam fit, the part library, the sketch marks, materials, looks (ADR-064), messages (R3),
 * revision history and the reference images. The tabs wrap onto more rows as the width needs.
 * The session's changes and validation findings are in the bottom bar.
 */

export const usePatternRightTab = usePatternSideTab;
const TABS: readonly { id: PatternSideTab; label: string; testId?: string }[] = [
  { id: 'pieces', label: 'Pieces' },
  { id: 'brief', label: 'Brief' },
  { id: 'measure', label: 'Measure', testId: 'tab-measure' },
  { id: 'sizes', label: 'Sizes' },
  { id: 'style', label: 'Style' },
  { id: 'fit', label: 'Fit' },
  { id: 'library', label: 'Library' },
  { id: 'sketch', label: 'Sketch' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'materials', label: 'Materials' },
  { id: 'looks', label: 'Looks' },
  { id: 'generated', label: 'Generated' },
  { id: 'messages', label: 'Messages' },
  { id: 'history', label: 'History' },
  { id: 'references', label: 'Reference' },
];

export function PatternRightTabs() {
  const open = useOpenMessageCount();
  const fit = useFitIssueCount();
  return (
    <PanelTabs
      name="pattern-right"
      label="Sidebar"
      tabs={TABS}
      store={usePatternSideTab}
      badges={{ messages: open, fit }}
      chips
    />
  );
}

/**
 * A piece is selected (owner request S3): change it through its measurements or through the part
 * library — both open here in the sidebar, never in a pop-up.
 */
function SelectedPieceActions() {
  const { selected } = usePatternUi();
  const piece = useEditor((s) =>
    selected ? (s.display.patternPieces ?? []).find((p) => p.pieceId === selected) : undefined,
  );
  const { tab, setTab } = usePatternSideTab();
  if (!piece) return null;
  const btn = (active: boolean) =>
    cn(
      'flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-center text-[11px] leading-tight font-medium',
      active
        ? 'border-primary bg-primary/10 text-primary'
        : 'border-border bg-background hover:bg-accent',
    );
  return (
    <div className="flex flex-col gap-1.5 border-b p-2" data-testid="piece-actions">
      <span className="truncate text-[12px] font-semibold">{piece.name}</span>
      <div className="flex gap-1.5">
        <button
          type="button"
          className={btn(tab === 'measure')}
          onClick={() => setTab('measure')}
          data-testid="piece-edit-measurements"
        >
          <RulerIcon className="size-3.5" aria-hidden /> Edit through measurements
        </button>
        <button
          type="button"
          className={btn(tab === 'library')}
          onClick={() => setTab('library')}
          data-testid="piece-change-library"
        >
          <LibraryIcon className="size-3.5" aria-hidden /> Change through library
        </button>
      </div>
    </div>
  );
}

export function PatternRightContent() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <SelectedPieceActions />
      <div className="min-h-0 flex-1">
        <PanelTabContent
          name="pattern-right"
          store={usePatternSideTab}
          render={(tab) =>
            tab === 'pieces' ? (
              <PatternPieceList />
            ) : tab === 'brief' ? (
              <BriefPanel />
            ) : tab === 'library' ? (
              <PatternLibraryPanel />
            ) : tab === 'sketch' ? (
              <SketchPanel />
            ) : tab === 'messages' ? (
              <MessagesPanel />
            ) : tab === 'configuration' ? (
              <ConfigurationPanel />
            ) : tab === 'materials' ? (
              <MaterialsPanel />
            ) : tab === 'generated' ? (
              <GeneratedPanel />
            ) : tab === 'looks' ? (
              <LooksPanel />
            ) : tab === 'history' ? (
              <HistoryPanel />
            ) : tab === 'references' ? (
              <References />
            ) : (
              <div className="flex h-full min-h-0 flex-col">
                <PatternSidePanel
                  tab={tab === 'sizes' || tab === 'style' || tab === 'fit' ? tab : 'measure'}
                />
              </div>
            )
          }
        />
      </div>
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
