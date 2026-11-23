'use client';

import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';

import { createTabStore, PanelTabContent, PanelTabs } from '../components/panel-tabs';
import { LooksPanel } from '../looks/looks-panel';
import { MessagesPanel, useOpenMessageCount } from '../messages/messages-panel';
import { HistoryPanel } from '../revisions/history-panel';
import { useEditor } from '../store-context';

import { MaterialsPanel } from './materials-panel';
import { PatternSidePanel } from './pattern-workspace';

/**
 * Right panel of the pattern editor (ADR-062): the pattern tabs plus the design panels the
 * component editor has — look previews (ADR-064), revision history (compare, inspect, restore) and
 * the reference images, and the Messages panel (R3: questions and notes instead of pop-ups). The session's changes and validation findings are in the bottom bar
 * (Operations, Validation), not repeated here.
 */

type Tab = 'pattern' | 'messages' | 'materials' | 'looks' | 'history' | 'references';
export const usePatternRightTab = createTabStore<Tab>('pattern');
const TABS = [
  { id: 'pattern', label: 'Pattern' },
  { id: 'messages', label: 'Messages' },
  { id: 'materials', label: 'Materials' },
  { id: 'looks', label: 'Looks' },
  { id: 'history', label: 'History' },
  { id: 'references', label: 'Sketch' },
] as const;

export function PatternRightTabs() {
  const open = useOpenMessageCount();
  return (
    <PanelTabs
      name="pattern-right"
      label="Right panel"
      tabs={TABS}
      store={usePatternRightTab}
      badges={{ messages: open }}
    />
  );
}

export function PatternRightContent() {
  return (
    <PanelTabContent
      name="pattern-right"
      store={usePatternRightTab}
      render={(tab) =>
        tab === 'messages' ? (
          <MessagesPanel />
        ) : tab === 'materials' ? (
          <MaterialsPanel />
        ) : tab === 'looks' ? (
          <LooksPanel />
        ) : tab === 'history' ? (
          <HistoryPanel />
        ) : tab === 'references' ? (
          <References />
        ) : (
          // Also for a tab remembered from before (Changes / Checks moved to the bottom bar).
          <div className="flex h-full min-h-0 flex-col">
            <PatternSidePanel />
          </div>
        )
      }
    />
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
