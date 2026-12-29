'use client';

import type { PatternSpec } from '@ai-designer/garment-model';
import { MessagesSquareIcon, SparklesIcon } from 'lucide-react';
import { useState } from 'react';
import { create } from 'zustand';

import { Button } from '@/components/ui/button';

import { useEditor } from '../store-context';

import { useConversationUi } from './conversation-store';
import { usePatternUi } from './pattern-ui';

/**
 * Ask the AI anywhere (owner request U5, ADR-118): one prompt box above the pattern. Its scope is
 * the selection — nothing selected = the whole garment, one piece, or several (Ctrl / ⌘-click adds
 * pieces). A message goes to the conversation (ADR-131), which opens beside the canvas and takes the
 * box's place; each message is an explicit, metered AI run.
 */

/** Pieces added to the selection with Ctrl / ⌘-click (the main selection is in `usePatternUi`). */
export const usePromptScope = create<{
  also: string[];
  toggle: (id: string) => void;
  clear: () => void;
}>((set) => ({
  also: [],
  toggle: (id) =>
    set((s) => ({ also: s.also.includes(id) ? s.also.filter((x) => x !== id) : [...s.also, id] })),
  clear: () => set({ also: [] }),
}));

/** A style change applied to the spec (main garment or a set garment). */
export function withStyleChanges(
  spec: PatternSpec,
  changes: { garment: string; key: string; value: unknown }[],
): PatternSpec {
  let next: PatternSpec = spec;
  for (const c of changes) {
    if (c.garment === 'main')
      next = { ...next, style: { ...next.style, [c.key]: c.value } as PatternSpec['style'] };
    else
      next = {
        ...next,
        garments: next.garments.map((g) =>
          g.key === c.garment
            ? { ...g, style: { ...g.style, [c.key]: c.value } as PatternSpec['style'] }
            : g,
        ),
      };
  }
  return next;
}

/** What a message is about: the selected pieces, by id and in words. */
export function usePromptTarget(): { ids: string[]; label: string } {
  const pieces = useEditor((s) => s.display.patternPieces) ?? [];
  const { selected } = usePatternUi();
  const also = usePromptScope((s) => s.also);
  const ids = [...new Set([selected, ...also].filter((x): x is string => !!x))].filter((id) =>
    pieces.some((p) => p.pieceId === id),
  );
  const first = pieces.find((p) => p.pieceId === ids[0])?.name ?? 'piece';
  return {
    ids,
    label: !ids.length
      ? 'Whole garment'
      : ids.length === 1
        ? first
        : `${first} + ${ids.length - 1} more`,
  };
}

export function PromptScope({ label }: { label: string }) {
  return (
    <span
      className="max-w-48 shrink-0 truncate rounded-md border border-primary/40 px-2 py-1 text-[11px] font-medium text-primary"
      title="The selection decides what the message is about. Ctrl / ⌘-click adds pieces; click on empty space for the whole garment."
      data-testid="ai-prompt-scope"
    >
      {label}
    </span>
  );
}

export function AiPromptBar() {
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const target = usePromptTarget();
  const { open, setOpen, setOutbox } = useConversationUi();
  const [text, setText] = useState('');
  if (open) return null;
  return (
    <div className="border-b bg-panel px-2 py-1.5" data-testid="ai-prompt-bar">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || !canEdit) return;
          setOutbox(text.trim());
          setText('');
          setOpen(true);
        }}
      >
        <PromptScope label={target.label} />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          disabled={!canEdit}
          placeholder={
            target.ids.length
              ? 'Ask about the selected piece(s), or describe a change…'
              : 'Ask about the garment, describe a change, or ask for a picture…'
          }
          aria-label="Message to the AI"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-[13px]"
          data-testid="ai-prompt-input"
        />
        <Button
          type="submit"
          size="sm"
          className="h-8"
          disabled={!canEdit || !text.trim()}
          data-testid="ai-prompt-send"
        >
          <SparklesIcon /> Ask AI
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          onClick={() => setOpen(true)}
          data-testid="ai-conversation-open"
        >
          <MessagesSquareIcon /> Conversation
        </Button>
      </form>
    </div>
  );
}
