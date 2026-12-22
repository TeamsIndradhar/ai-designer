'use client';

import { draftPattern, draftToState } from '@ai-designer/pattern-model';
import { WandSparklesIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DesignWizard } from '@/features/studio/design-wizard';

import { TopLabel } from './components/top-label';
import { useEditor, useEditorStore } from './store-context';

/**
 * Design wizard for a design without patterns yet — the pattern editor no longer has it (ADR-128).
 * Design wizard inside the editor (ADR-079): prefilled from the design's patterns (or from scratch
 * for a blank design); finishing redrafts the patterns from the choices as one undoable change —
 * pieces edited by hand stay as they are.
 */
export function WizardButton() {
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const spec = useEditor((s) => s.display.patternSpec) ?? null;
  const apply = useEditor((s) => s.apply);
  const store = useEditorStore();
  const [open, setOpen] = useState(false);
  if (!canEdit) return null;
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => setOpen(true)}
        data-testid="wizard-open"
        aria-label="Choose the garment"
        title="Who it is for, the garment, its parts and colours"
      >
        <WandSparklesIcon className="size-4" />
        <TopLabel main>Choose the garment</TopLabel>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Design wizard</DialogTitle>
            <DialogDescription>
              {spec
                ? 'Change the garment step by step. The patterns are redrafted when you apply; pieces you edited by hand are kept.'
                : 'Build the garment step by step. The patterns are drafted when you apply — no AI.'}
            </DialogDescription>
          </DialogHeader>
          {open ? (
            <DesignWizard
              initial={spec}
              askName={false}
              finishLabel={spec ? 'Apply to the design' : 'Draft the patterns'}
              onCancel={() => setOpen(false)}
              onFinish={(next) => {
                const state = store.getState().display;
                const draft = draftPattern(next);
                const drafted = draftToState(state, draft, {
                  ...(state.patternSpec ? { gradeFrom: state.patternSpec } : {}),
                });
                apply(
                  {
                    type: 'set_pattern_draft',
                    patternSpec: draft.spec,
                    components: drafted.components,
                    patternPieces: drafted.patternPieces,
                    garmentType: draft.garmentType,
                    garmentCategory: draft.category,
                  },
                  { label: 'Design wizard' },
                );
                setOpen(false);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
