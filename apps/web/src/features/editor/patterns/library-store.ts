import type { PartId } from '@ai-designer/pattern-model';
import { create } from 'zustand';

import { createTabStore } from '../components/panel-tabs';

/**
 * The pattern editor's one sidebar (owner request S2): what used to be the left panel (pieces, the
 * part library ADR-077, the sketch marks ADR-082) and the right one, as one set of tabs.
 */
export type PatternSideTab =
  | 'pieces'
  | 'measure'
  | 'sizes'
  | 'style'
  | 'fit'
  | 'library'
  | 'sketch'
  | 'configuration'
  /** Fabric has its own tab, apart from the other materials (ADR-125). */
  | 'fabric'
  | 'materials'
  | 'looks'
  | 'generated'
  | 'messages'
  | 'history'
  | 'references'
  /** U2: the selected piece's changes in this session. */
  | 'changes';
export const usePatternSideTab = createTabStore<PatternSideTab>('pieces');

/** Which half of the sidebar is open: the selected piece's tabs, or the whole garment's (ADR-127). */
export type SideScope = 'piece' | 'garment';
export const useSideScope = create<{ scope: SideScope; setScope: (s: SideScope) => void }>(
  (set) => ({ scope: 'garment', setScope: (scope) => set({ scope }) }),
);
/** The same store under its earlier name (the left panel's tabs). */
export const usePatternLeftTab = usePatternSideTab;

/** The part the library shows open (set from the library, the canvas or the flat). */
export const usePartFocus = create<{
  focus: { id: PartId; garment: string } | null;
  setFocus: (f: { id: PartId; garment: string } | null) => void;
}>((set) => ({ focus: null, setFocus: (focus) => set({ focus }) }));
