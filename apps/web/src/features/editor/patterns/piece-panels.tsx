'use client';

import {
  type Material,
  materialSchema,
  type MaterialType,
  MaterialTypes,
  type PatternPiece,
} from '@ai-designer/garment-model';
import { partOfTemplate, PART_TITLES } from '@ai-designer/pattern-model';
import { CheckIcon, LockIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { LOCKED_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { applyFabrics, initialSetup } from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';

import { usePromptScope } from './ai-prompt-bar';
import { pieceNeeds } from './material-status';
import {
  FabricPieces,
  goesOnPieces,
  MATERIAL_LABELS,
  MaterialFields,
  MaterialThumb,
  NewMaterialCard,
  ShortWarning,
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

/** The highlighted pieces (the selected one and those added with Ctrl-click) and their parts. */
function useHighlighted(piece: PatternPiece) {
  const all = useEditor((s) => s.display.patternPieces);
  const also = usePromptScope((s) => s.also);
  return useMemo(() => {
    const pieces = [
      piece,
      ...(all ?? []).filter((p) => p.pieceId !== piece.pieceId && also.includes(p.pieceId)),
    ];
    const parts = new Map<string, { key: string; title: string }>();
    for (const p of pieces) {
      const profile = pieceProfile(p);
      if (profile) parts.set(profile.key, { key: profile.key, title: profile.title });
    }
    const targets = [...parts.values()];
    return {
      pieces,
      targets,
      title: targets.map((t) => t.title).join(', ') || pieces.map((p) => p.name).join(', '),
    };
  }, [all, also, piece]);
}

/** Fabric → the fabric of the highlighted pieces' parts. */
export function PieceFabric({ piece }: { piece: PatternPiece }) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const { pieces, targets, title } = useHighlighted(piece);
  const groups = useGroups();
  const fabrics = (display.materials ?? []).filter((m) => m.type === 'fabric');
  const setup = useMemo(() => initialSetup(display, groups), [display, groups]);
  // On when every highlighted piece is cut from it.
  const cut = pieces.flatMap((p) => pieceNeeds(display, p).filter((n) => n.type === 'fabric'));
  const current = cut.length
    ? cut.every((n) => n.material?.id === cut[0]!.material?.id)
      ? (cut[0]!.material?.id ?? null)
      : null
    : null;
  const chosen = fabrics.find((f) => f.id === current) ?? null;
  const [adding, setAdding] = useState(false);
  const pick = (id: string) => {
    const st = store.getState().display;
    if (!targets.length || !st.patternSpec) return;
    const value = {
      ...setup,
      fabricMode: 'many' as const,
      parts: Object.fromEntries(
        groups.map((g) => [
          g.key,
          targets.some((t) => t.key === g.key) ? id : (setup.parts[g.key] ?? setup.all),
        ]),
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
      { label: `Fabric of ${title}` },
    );
  };
  return (
    <div className="flex flex-col gap-2 p-3 text-[12px]" data-testid="piece-fabric">
      <h3 className="text-[13px] font-semibold">Fabric of {title}</h3>
      {!targets.length ? (
        <NotAPart />
      ) : fabrics.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Fabric">
          {fabrics.map((f) => (
            <Editable key={f.id} material={f} canEdit={canEdit}>
              <PickRow
                material={f}
                on={current === f.id}
                disabled={!canEdit}
                onClick={() => pick(f.id)}
                testId={`piece-fabric-${f.id}`}
              />
            </Editable>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No fabric yet — add one below.</p>
      )}
      {canEdit && targets.length && chosen && !adding ? (
        <div className="flex flex-col gap-1 rounded-md border p-2">
          <span className="truncate font-medium">{chosen.name}</span>
          <FabricPieces key={chosen.id} material={chosen} />
        </div>
      ) : null}
      {canEdit && targets.length ? (
        adding ? (
          <NewMaterialCard type="fabric" forParts={targets} onDone={() => setAdding(false)} />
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
    </div>
  );
}

const NotAPart = () => (
  <p className="text-muted-foreground">
    This piece is not part of a drafted garment part. Choose “Whole garment” above to work on all of
    it.
  </p>
);

/** A material's row with its Edit button, and its details under it. */
function Editable({
  material: m,
  canEdit,
  children,
}: {
  material: Material;
  canEdit: boolean;
  children: React.ReactNode;
}) {
  const store = useEditorStore();
  const setMaterials = useSetMaterials();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        {canEdit ? (
          <Button
            size="sm"
            variant="outline"
            className="h-7 shrink-0 gap-1 px-2 text-[11px]"
            aria-expanded={open}
            aria-label={`${open ? 'Close' : 'Edit'} the details of ${m.name}`}
            onClick={() => setOpen(!open)}
            data-testid={`piece-edit-${m.id}`}
          >
            {open ? null : <PencilIcon className="size-3" aria-hidden />}
            {open ? 'Done' : 'Edit'}
          </Button>
        ) : null}
      </div>
      <ShortWarning material={m} />
      {open && canEdit ? (
        <div className="flex flex-col gap-1.5 rounded-md border p-2">
          <MaterialFields
            material={m}
            onChange={(patch, label) =>
              setMaterials(
                (store.getState().display.materials ?? []).map((x) =>
                  x.id === m.id ? materialSchema.parse(patchMaterial(x, patch)) : x,
                ),
                `${m.name}: ${label}`,
              )
            }
          />
        </div>
      ) : null}
    </div>
  );
}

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
  const { pieces, targets, title } = useHighlighted(piece);
  const [adding, setAdding] = useState<MaterialType | null>(null);
  const needs = pieces.flatMap((p) => pieceNeeds(display, p)).filter((n) => n.type !== 'fabric');
  const placed = (m: Material) => targets.some((t) => m.parts?.includes(t.key));
  // Marked on the piece itself (buttons, zip): there by the pattern, not by a choice here.
  const fixed = new Set(
    needs.flatMap((n) => (n.material && n.key !== n.material.id ? [n.material.id] : [])),
  );
  // Labels and thread have their own place, so they are not offered for a piece.
  const others = (display.materials ?? []).filter(
    (m) => m.type !== 'fabric' && (goesOnPieces(m) || fixed.has(m.id) || placed(m)),
  );
  const onAll = (m: Material) =>
    targets.length > 0 && targets.every((t) => m.parts?.includes(t.key));
  const toggle = (m: Material) => {
    if (!targets.length) return;
    // A label put on a piece earlier can only be taken off.
    const on = onAll(m) || !goesOnPieces(m);
    const keys = targets.map((t) => t.key);
    const parts = on
      ? (m.parts ?? []).filter((k) => !keys.includes(k))
      : [...new Set([...(m.parts ?? []), ...keys])];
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
      `${m.name} ${on ? 'off' : 'on'} the ${title.toLowerCase()}`,
    );
  };
  return (
    <div className="flex flex-col gap-2 p-3 text-[12px]" data-testid="piece-materials">
      <h3 className="text-[13px] font-semibold">Materials of {title}</h3>
      {!targets.length ? (
        <NotAPart />
      ) : others.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Materials">
          {others.map((m) => (
            <Editable key={m.id} material={m} canEdit={canEdit}>
              <PickRow
                material={m}
                on={fixed.has(m.id) || onAll(m)}
                disabled={!canEdit || (fixed.has(m.id) && !placed(m))}
                locked={fixed.has(m.id) && !placed(m)}
                onClick={() => toggle(m)}
                testId={`piece-material-${m.id}`}
              />
            </Editable>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground">No materials yet — add one below.</p>
      )}
      {canEdit && targets.length ? (
        adding ? (
          <NewMaterialCard
            key={adding}
            type={adding}
            forParts={targets}
            onDone={() => setAdding(null)}
          />
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              Add to the {title.toLowerCase()}
            </span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Add a material">
              {MaterialTypes.filter((t) => t !== 'fabric' && goesOnPieces({ type: t })).map((t) => (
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
