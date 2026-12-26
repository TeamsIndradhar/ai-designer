'use client';

import type { PatternPiece } from '@ai-designer/garment-model';
import {
  draftPattern,
  draftToState,
  type RecordableEdit,
  recordStep,
} from '@ai-designer/pattern-model';
import { BookmarkPlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { create } from 'zustand';

import { Button } from '@/components/ui/button';

import { useEditor } from '../store-context';

/**
 * Keep a hand edit as a recipe step (G5 part 3, ADR-111). After a construction tool changes a
 * drafted piece, a bar offers to keep the change in the garment's recipe: the pieces are then
 * redrafted from the recipe, so the change follows every size and style change.
 */
export interface RecordOffer {
  edit: RecordableEdit;
  label: string;
  /** The pieces before the edit (the edit's points are on them). */
  before: PatternPiece[];
  /** Pieces the edit changed or added (redrafted from the recipe when kept). */
  changed: string[];
}

export const useRecordOffer = create<{
  offer: RecordOffer | null;
  set: (o: RecordOffer | null) => void;
}>((set) => ({ offer: null, set: (offer) => set({ offer }) }));

export function RecordStepBar() {
  const offer = useRecordOffer((s) => s.offer);
  const clear = useRecordOffer((s) => s.set);
  const state = useEditor((s) => s.display);
  const apply = useEditor((s) => s.apply);
  const [error, setError] = useState<string | null>(null);
  if (!offer || !state.patternSpec) return null;
  const keep = () => {
    const r = recordStep(state.patternSpec!, offer.before, offer.edit, offer.label);
    if (!r.ok) {
      setError(r.reason);
      return;
    }
    // Redraft the changed pieces from the recipe (other hand edits stay).
    const prev = {
      components: state.components,
      patternPieces: (state.patternPieces ?? []).filter((p) => !offer.changed.includes(p.pieceId)),
    };
    const draft = draftPattern(r.spec);
    const next = draftToState(prev, draft, { gradeFrom: state.patternSpec! });
    apply(
      {
        type: 'set_pattern_draft',
        patternSpec: draft.spec,
        components: next.components,
        patternPieces: next.patternPieces,
        garmentType: draft.garmentType,
        garmentCategory: draft.category,
      },
      { label: `Keep as a recipe step: ${offer.label}` },
    );
    setError(null);
    clear(null);
  };
  return (
    <div
      className="absolute top-2 left-1/2 z-20 flex max-w-[560px] -translate-x-1/2 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-[12px] shadow-sm"
      data-testid="record-step-bar"
      role="status"
    >
      <span className="min-w-0 flex-1">
        {error ? (
          <>Could not keep it as a step: {error}.</>
        ) : (
          <>
            <b>{offer.label}</b> — keep it as a recipe step? It then follows every size and style
            change.
          </>
        )}
      </span>
      {error ? null : (
        <Button
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          onClick={keep}
          data-testid="record-step-keep"
        >
          <BookmarkPlusIcon /> Keep as a step
        </Button>
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Not now"
        onClick={() => {
          setError(null);
          clear(null);
        }}
      >
        <XIcon />
      </Button>
    </div>
  );
}
