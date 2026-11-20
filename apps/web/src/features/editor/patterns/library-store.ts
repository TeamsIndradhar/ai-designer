import type { PartId } from '@ai-designer/pattern-model';
import { create } from 'zustand';

import { createTabStore } from '../components/panel-tabs';

/** Left panel of the pattern editor: pieces, the part library (ADR-077) or the sketch marks (ADR-082). */
export const usePatternLeftTab = createTabStore<'pieces' | 'library' | 'sketch'>('pieces');

/** The part the library shows open (set from the library, the canvas or the flat). */
export const usePartFocus = create<{
  focus: { id: PartId; garment: string } | null;
  setFocus: (f: { id: PartId; garment: string } | null) => void;
}>((set) => ({ focus: null, setFocus: (focus) => set({ focus }) }));
