'use client';

import { StickyNoteIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { useMessages } from '../messages/messages-context';
import { REFERENCE_NOTE } from '../messages/messages-store';
import { useEditor } from '../store-context';

import { usePatternUi } from './pattern-ui';
import { useSelectedPiece } from './piece-panels';
import { ReferenceImages } from './reference-images';
import { referencePictures, useOrderReferences } from './reference-strip';

/**
 * Reference notes (ADR-129): the designer's own notes, about the garment or the picked piece, above
 * the reference images. Kept with the design as editor messages of their own topic, so they never
 * show among the questions and warnings and are never sent to an AI or printed.
 */
const NONE: never[] = [];

/** Pictures kept with a note saved from the AI conversation (ADR-131). */
function picturesOf(payload: unknown): { assetId: string; title: string }[] {
  const list = (payload as { pictures?: unknown } | null)?.pictures;
  return Array.isArray(list)
    ? list.filter(
        (p): p is { assetId: string; title: string } =>
          typeof (p as { assetId?: unknown } | null)?.assetId === 'string',
      )
    : [];
}

export function ReferenceNotes() {
  const items = useMessages((s) => s.items);
  const post = useMessages((s) => s.post);
  const dismiss = useMessages((s) => s.dismiss);
  const sources = useEditor((s) => s.display.sources) ?? NONE;
  const fromOrder = useOrderReferences();
  // What came with the production order is looked at here too (ADR-133).
  const images = useMemo(() => [...sources, ...referencePictures(fromOrder)], [sources, fromOrder]);
  const pieces = useEditor((s) => s.display.patternPieces) ?? NONE;
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const { setSelected } = usePatternUi();
  const piece = useSelectedPiece();
  const names = useMemo(() => new Map(pieces.map((p) => [p.pieceId, p.name])), [pieces]);
  const [text, setText] = useState('');
  // The picked piece's notes first; the others stay in view.
  const notes = items
    .filter((m) => m.topic === REFERENCE_NOTE && m.state === 'open')
    .sort(
      (a, b) =>
        Number(!!piece && b.pieceIds.includes(piece.pieceId)) -
        Number(!!piece && a.pieceIds.includes(piece.pieceId)),
    );
  const add = () => {
    const note = text.trim();
    if (!note) return;
    post({
      kind: 'info',
      topic: REFERENCE_NOTE,
      text: note,
      pieceIds: piece ? [piece.pieceId] : [],
      onFail: () => {
        toast.error('The note was not saved. Try again.');
        setText((t) => t || note);
      },
    });
    setText('');
  };
  return (
    <div
      className="flex h-full flex-col gap-4 overflow-auto p-3 text-[12px]"
      data-testid="references-panel"
    >
      <section className="flex flex-col gap-2" aria-label="Notes">
        {canEdit ? (
          <>
            <textarea
              value={text}
              rows={3}
              maxLength={2000}
              onChange={(e) => setText(e.target.value)}
              aria-label="New note"
              placeholder={piece ? `Note about the ${piece.name}` : 'Note about the garment'}
              className="rounded-md border bg-background px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="reference-note-text"
            />
            <Button
              size="sm"
              className="h-7 self-start text-xs"
              disabled={!text.trim()}
              onClick={add}
              data-testid="reference-note-add"
            >
              Add note
            </Button>
          </>
        ) : null}
        {notes.length ? (
          <ul className="flex flex-col gap-1.5">
            {notes.map((n) => {
              const about = n.pieceIds.find((id) => names.has(id));
              return (
                <li
                  key={n.id}
                  className={cn(
                    'flex items-start gap-2 rounded-md border px-2.5 py-2',
                    piece && n.pieceIds.includes(piece.pieceId) && 'border-primary bg-primary/5',
                  )}
                  data-testid="reference-note"
                >
                  <StickyNoteIcon
                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="break-words whitespace-pre-wrap">{n.text}</span>
                    {picturesOf(n.payload).length ? (
                      <ReferenceImages
                        images={picturesOf(n.payload).map((p) => ({
                          assetId: p.assetId,
                          label: p.title,
                          role: 'drawn by the AI',
                        }))}
                        className="grid-cols-3"
                      />
                    ) : null}
                    <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      {about ? (
                        <button
                          type="button"
                          className="rounded border px-1.5 hover:bg-accent"
                          onClick={() => setSelected(about)}
                        >
                          {names.get(about)}
                        </button>
                      ) : (
                        'Whole garment'
                      )}
                      {new Date(n.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent"
                      aria-label="Remove the note"
                      onClick={() => dismiss(n.id)}
                      data-testid="reference-note-remove"
                    >
                      <Trash2Icon className="size-3.5" aria-hidden />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted-foreground">No notes yet.</p>
        )}
      </section>
      <section className="flex flex-col gap-2 border-t pt-3" aria-label="Reference images">
        <h3 className="text-[13px] font-semibold">Reference images</h3>
        {images.length ? (
          <ReferenceImages images={images} className="grid-cols-3" />
        ) : (
          <p className="text-muted-foreground">No reference images.</p>
        )}
      </section>
    </div>
  );
}
