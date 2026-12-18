'use client';

import { type MaterialType, MaterialTypes, type PatternPiece } from '@ai-designer/garment-model';
import { designGarments, partOfTemplate, PART_TITLES } from '@ai-designer/pattern-model';
import { PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { applyFabrics, initialSetup, partGroups } from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';

import { MATERIAL_LABELS, NewMaterialCard } from './materials-panel';
import { usePatternUi } from './pattern-ui';

/**
 * Sidebar panels for one selected piece (owner request U2, ADR-115): the sidebar shows only what
 * belongs to the selected piece — these panels cover its fabric and its changes; Measure, Fit,
 * Library and Sketch filter themselves to the piece.
 */

/** The selected piece, or null. */
export function useSelectedPiece(): PatternPiece | null {
  const { selected } = usePatternUi();
  return useEditor((s) =>
    selected ? ((s.display.patternPieces ?? []).find((p) => p.pieceId === selected) ?? null) : null,
  );
}

const templateOf = (p: PatternPiece) => p.draft?.template ?? p.partOf ?? null;

/** The library part a piece belongs to (front, sleeve, collar…), when it has one. */
export function pieceProfile(p: PatternPiece | null) {
  const t = p ? templateOf(p) : null;
  const part = t ? partOfTemplate(t) : null;
  return part ? { ...part, key: `${part.garment}:${part.id}`, title: PART_TITLES[part.id] } : null;
}

/** Words that name the piece in seam-check and change labels ("front", "sleeve", "cuff"). */
export function pieceWords(p: PatternPiece): string[] {
  const words = [p.name, templateOf(p) ?? '']
    .join(' ')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !['left', 'right', 'the', 'and', 'piece'].includes(w));
  return [...new Set(words.map((w) => w.replace(/s$/, '')))];
}

/** Whether a label (a seam check, a change) is about the piece. */
export function mentionsPiece(label: string, p: PatternPiece): boolean {
  const l = label.toLowerCase();
  return l.includes(p.name.toLowerCase()) || pieceWords(p).some((w) => l.includes(w));
}

/** Materials → the fabric of the selected piece's part. */
export function PieceMaterials({ piece }: { piece: PatternPiece }) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const profile = pieceProfile(piece);
  const garments = useMemo(
    () => (display.patternSpec ? designGarments(display.patternSpec) : []),
    [display.patternSpec],
  );
  const groups = useMemo(
    () => partGroups(display, Object.fromEntries(garments.map((g) => [g.key, g.name]))),
    [display, garments],
  );
  const fabrics = (display.materials ?? []).filter((m) => m.type === 'fabric');
  const setup = useMemo(() => initialSetup(display, groups), [display, groups]);
  const current = profile ? (setup.parts[profile.key] ?? null) : null;
  const [adding, setAdding] = useState<MaterialType | null>(null);
  const pick = (id: string) => {
    const st = store.getState().display;
    if (!profile || !st.patternSpec) return;
    const value = {
      ...setup,
      fabricMode: 'many' as const,
      parts: Object.fromEntries(
        groups.map((g) => [g.key, g.key === profile.key ? id : (setup.parts[g.key] ?? setup.all)]),
      ),
    };
    const next = applyFabrics(st.patternSpec, value, st.materials ?? [], groups);
    store.getState().apply(
      {
        type: 'set_pattern_draft',
        patternSpec: next,
        components: st.components,
        patternPieces: st.patternPieces ?? [],
        ...(st.garmentType ? { garmentType: st.garmentType } : {}),
        ...(st.garmentCategory ? { garmentCategory: st.garmentCategory } : {}),
      },
      { label: `Fabric of ${profile.title}` },
    );
  };
  return (
    <div className="flex flex-col gap-2 p-3 text-[12px]" data-testid="piece-materials">
      <h3 className="text-[13px] font-semibold">Fabric of {profile?.title ?? piece.name}</h3>
      {!profile ? (
        <p className="text-muted-foreground">
          This piece is not part of a drafted garment part. Clear the selection to set fabrics for
          the whole garment.
        </p>
      ) : fabrics.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Fabric">
          {fabrics.map((f) => (
            <button
              key={f.id}
              type="button"
              disabled={!canEdit}
              aria-pressed={current === f.id}
              onClick={() => pick(f.id)}
              className={cn(
                'flex items-center gap-2 rounded-md px-2 py-1.5 text-left',
                choice(current === f.id),
              )}
              data-testid={`piece-fabric-${f.id}`}
            >
              <span
                className="size-4 shrink-0 rounded border border-white/60"
                style={{ background: f.color ?? 'transparent' }}
                aria-hidden
              />
              <span className="truncate">{f.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No fabric yet — add one below.</p>
      )}
      {/* V6 (ADR-120): add a material for this part straight from the piece. */}
      {canEdit && profile ? (
        adding ? (
          <NewMaterialCard
            key={adding}
            type={adding}
            forPart={{ key: profile.key, title: profile.title }}
            onDone={() => setAdding(null)}
          />
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              Add a material to the {profile.title.toLowerCase()}
            </span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Add a material">
              {MaterialTypes.map((t) => (
                <Button
                  key={t}
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setAdding(t)}
                  data-testid={`piece-material-add-${t}`}
                >
                  <PlusIcon className="size-3" aria-hidden /> {MATERIAL_LABELS[t]}
                </Button>
              ))}
            </div>
          </div>
        )
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        A fabric added here goes on every piece of the {profile?.title.toLowerCase() ?? 'part'}.
        Other materials are noted for this part and listed for the whole garment.
      </p>
    </div>
  );
}

/** Changes → this session's changes that name the piece (newest first). */
export function PieceChanges({ piece }: { piece: PatternPiece }) {
  const undo = useEditor((s) => s.history.undo);
  const mine = [...undo].reverse().filter((e) => mentionsPiece(e.label, piece));
  return (
    <div className="flex flex-col gap-1 p-3 text-[12px]" data-testid="piece-changes">
      <h3 className="text-[13px] font-semibold">Changes to {piece.name}</h3>
      {mine.length ? (
        <ol className="flex flex-col gap-1">
          {mine.map((e) => (
            <li key={e.id} className="rounded border px-2 py-1">
              {e.label}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground">
          No changes to this piece in this session. Earlier versions are in History (clear the
          selection).
        </p>
      )}
    </div>
  );
}
