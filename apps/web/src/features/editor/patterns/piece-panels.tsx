'use client';

import {
  type Material,
  type MaterialType,
  MaterialTypes,
  type PatternPiece,
} from '@ai-designer/garment-model';
import { partOfTemplate, PART_TITLES } from '@ai-designer/pattern-model';
import { CheckIcon, LockIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { LOCKED_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { applyFabrics, initialSetup } from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';

import { pieceNeeds } from './material-status';
import {
  MATERIAL_LABELS,
  MaterialThumb,
  NewMaterialCard,
  QuantityField,
  useGroups,
} from './materials-panel';
import { patchMaterial, usePatternUi, useSetMaterials } from './pattern-ui';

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

/** Fabric → the fabric of the selected piece's part. */
export function PieceFabric({ piece }: { piece: PatternPiece }) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const profile = pieceProfile(piece);
  const groups = useGroups();
  const fabrics = (display.materials ?? []).filter((m) => m.type === 'fabric');
  const setup = useMemo(() => initialSetup(display, groups), [display, groups]);
  const current = pieceNeeds(display, piece).find((n) => n.type === 'fabric')?.material?.id ?? null;
  const [adding, setAdding] = useState(false);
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
    <div className="flex flex-col gap-2 p-3 text-[12px]" data-testid="piece-fabric">
      <h3 className="text-[13px] font-semibold">Fabric of {profile?.title ?? piece.name}</h3>
      {!profile ? (
        <NotAPart />
      ) : fabrics.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Fabric">
          {fabrics.map((f) => (
            <PickRow
              key={f.id}
              material={f}
              on={current === f.id}
              disabled={!canEdit}
              onClick={() => pick(f.id)}
              testId={`piece-fabric-${f.id}`}
            />
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No fabric yet — add one below.</p>
      )}
      {canEdit && profile ? (
        adding ? (
          <NewMaterialCard
            type="fabric"
            forPart={{ key: profile.key, title: profile.title }}
            onDone={() => setAdding(false)}
          />
        ) : (
          <Button
            size="sm"
            className="h-7 self-start px-2 text-[11px]"
            onClick={() => setAdding(true)}
            data-testid="piece-material-add-fabric"
          >
            <PlusIcon className="size-3" aria-hidden /> Add a fabric
          </Button>
        )
      ) : null}
      {profile ? (
        <p className="text-[11px] text-muted-foreground">
          It goes on every piece of the {profile.title.toLowerCase()}.
        </p>
      ) : null}
    </div>
  );
}

const NotAPart = () => (
  <p className="text-muted-foreground">
    This piece is not part of a drafted garment part. Choose “Whole garment” above to work on all of
    it.
  </p>
);

/** A material to put on the piece: highlighted with a tick when it is on. */
function PickRow({
  material: m,
  on,
  disabled,
  locked = false,
  onClick,
  testId,
}: {
  material: Material;
  on: boolean;
  disabled: boolean;
  /** On the piece by its marks, so it cannot be taken off here. */
  locked?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 rounded-md border px-2 py-1.5 text-left',
        locked
          ? LOCKED_CLASS
          : on
            ? 'border-status-confirmed bg-status-confirmed/10 font-medium'
            : 'hover:bg-accent',
      )}
      data-testid={testId}
    >
      <MaterialThumb material={m} size={28} />
      <span className="min-w-0 flex-1 truncate">{m.name}</span>
      {locked ? (
        <span className="flex items-center gap-1 text-[11px]">
          <LockIcon className="size-3.5" aria-hidden /> Marked on this piece
        </span>
      ) : on ? (
        <span className="flex items-center gap-1 text-[11px] text-status-confirmed">
          <CheckIcon className="size-3.5" aria-hidden /> On this piece
        </span>
      ) : null}
    </button>
  );
}

/** Materials → what the selected piece needs, what it has, and what else to put on it (ADR-125). */
export function PieceMaterials({ piece }: { piece: PatternPiece }) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const setMaterials = useSetMaterials();
  const profile = pieceProfile(piece);
  const [adding, setAdding] = useState<MaterialType | null>(null);
  const needs = pieceNeeds(display, piece).filter((n) => n.type !== 'fabric');
  const missing = needs.filter((n) => !n.material);
  const others = (display.materials ?? []).filter((m) => m.type !== 'fabric');
  // Marked on the piece itself (buttons, zip): there by the pattern, not by a choice here.
  const fixed = new Set(
    needs.flatMap((n) => (n.material && n.key !== n.material.id ? [n.material.id] : [])),
  );
  const toggle = (m: Material) => {
    if (!profile) return;
    const on = m.parts?.includes(profile.key);
    const parts = on
      ? m.parts!.filter((k) => k !== profile.key)
      : [...(m.parts ?? []), profile.key];
    const { parts: _old, partQuantities, ...rest } = m;
    const kept = Object.fromEntries(
      Object.entries(partQuantities ?? {}).filter(([k]) => parts.includes(k)),
    );
    setMaterials(
      (store.getState().display.materials ?? []).map((x) =>
        x.id === m.id
          ? {
              ...rest,
              ...(parts.length ? { parts } : {}),
              ...(Object.keys(kept).length ? { partQuantities: kept } : {}),
            }
          : x,
      ),
      `${m.name} ${on ? 'off' : 'on'} the ${profile.title.toLowerCase()}`,
    );
  };
  return (
    <div className="flex flex-col gap-2 p-3 text-[12px]" data-testid="piece-materials">
      <h3 className="text-[13px] font-semibold">Materials of {profile?.title ?? piece.name}</h3>
      {missing.map((n) => (
        <div
          key={n.key}
          className="flex items-center gap-2 rounded-md border border-status-needs-review/60 bg-status-needs-review/5 px-2 py-1.5"
          data-testid="piece-missing"
        >
          <TriangleAlertIcon className="size-3.5 shrink-0 text-status-needs-review" aria-hidden />
          <span className="flex-1">{n.label} missing</span>
          {canEdit ? (
            <button
              type="button"
              className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
              onClick={() => setAdding(n.type)}
            >
              Add
            </button>
          ) : null}
        </div>
      ))}
      {!profile ? (
        <NotAPart />
      ) : others.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Materials">
          {others.map((m) => (
            <div key={m.id} className="flex flex-col gap-1">
              <PickRow
                material={m}
                on={fixed.has(m.id) || !!m.parts?.includes(profile.key)}
                disabled={!canEdit || (fixed.has(m.id) && !m.parts?.includes(profile.key))}
                locked={fixed.has(m.id) && !m.parts?.includes(profile.key)}
                onClick={() => toggle(m)}
                testId={`piece-material-${m.id}`}
              />
              {m.parts?.includes(profile.key) ? (
                <div className={canEdit ? 'pl-2' : 'pointer-events-none pl-2 opacity-60'}>
                  <QuantityField
                    material={m}
                    only={profile.key}
                    onChange={(patch, label) =>
                      setMaterials(
                        (store.getState().display.materials ?? []).map((x) =>
                          x.id === m.id ? patchMaterial(x, patch) : x,
                        ),
                        `${m.name}: ${label}`,
                      )
                    }
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No materials yet — add one below.</p>
      )}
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
              Add to the {profile.title.toLowerCase()}
            </span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Add a material">
              {MaterialTypes.filter((t) => t !== 'fabric').map((t) => (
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
    </div>
  );
}

/** View changes → this session's changes, newest first; with a piece, only those that name it. */
export function PieceChanges({ piece }: { piece: PatternPiece | null }) {
  const undo = useEditor((s) => s.history.undo);
  const mine = [...undo].reverse().filter((e) => !piece || mentionsPiece(e.label, piece));
  return (
    <div className="flex flex-col gap-1 p-3 text-[12px]" data-testid="piece-changes">
      <h3 className="text-[13px] font-semibold">Changes to {piece ? piece.name : 'the garment'}</h3>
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
          No changes {piece ? 'to this piece ' : ''}in this session. Earlier versions are in
          History, in the top bar.
        </p>
      )}
    </div>
  );
}
