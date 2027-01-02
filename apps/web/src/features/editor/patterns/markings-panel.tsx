'use client';

import {
  ACCESSORY_CLASSES,
  type AccessoryClass,
  accessoryClass,
  type Material,
  type MaterialType,
  type PatternPiece,
  type Trim,
  TRIM_CATALOG,
  type TrimKind,
  TrimKinds,
} from '@ai-designer/garment-model';
import {
  type MarkGroup,
  type MarkGroupKind,
  markGroups,
  pocketLinks,
  removeMarks,
  setMarksMaterial,
  trimWhere,
} from '@ai-designer/pattern-model';
import { PencilIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { maskMark } from '@/features/patterns/cad/mask-tools';
import { type MarkMaterialKind, useSketch } from '@/features/patterns/cad/sketch-store';
import type { CadTool } from '@/features/patterns/cad/tools';
import { cn } from '@/lib/utils';

import { useEditor } from '../store-context';

import { AccessoryChooser } from './accessories';
import { usePatternSideTab } from './library-store';
import { MaterialThumb } from './materials-panel';
import {
  ALL_GARMENTS,
  useEditPiece,
  useGarmentPieces,
  usePatternUi,
  useSetTrims,
} from './pattern-ui';
import { useSelectedPiece } from './piece-panels';
import { MadeOfSelect, TrimOptions } from './trims-panel';

/**
 * Masking (ADR-133, ADR-134): choose what goes on the garment, put it on the pattern with the
 * masking pencil, and see what is there, one line each. A line picked here is lit on the canvas.
 * How much is needed is counted from the pattern for the bill of materials and the costing.
 */

const NO_PIECES: PatternPiece[] = [];
const NO_TRIMS: Trim[] = [];

const TITLES: Record<MarkGroupKind, string> = {
  buttons: 'Buttons',
  zip: 'Zip',
  eyelet: 'Eyelet',
  hole: 'Hole',
  motif: 'Decoration',
  label: 'Label',
  pocket: 'Pocket',
  stitch: 'Stitching',
  gather: 'Gathers',
  note: 'Note',
};

const TOOL_MATERIALS: Partial<
  Record<CadTool, { kind: MarkMaterialKind; types: MaterialType[]; none: string; label: string }>
> = {
  buttons: {
    kind: 'button',
    types: ['button'],
    none: 'The garment’s buttons',
    label: 'Button to place',
  },
  drill: { kind: 'hole', types: ['other'], none: 'Material…', label: 'Material of the eyelets' },
  placement: {
    kind: 'label',
    types: ['label'],
    none: 'Label…',
    label: 'Label to place',
  },
  motif: {
    kind: 'motif',
    types: ['other', 'label'],
    none: 'Material…',
    label: 'Material of the design',
  },
};

/** Options strip of the Markings tools: what the next mark is made of. */
export function MarkOptions() {
  const { tool } = usePatternUi();
  const sk = useSketch();
  if (tool === 'sketch-trim') return <TrimOptions />;
  const made = TOOL_MATERIALS[tool];
  if (!made) return null;
  return (
    <MadeOfSelect
      value={sk.markMaterial[made.kind]}
      types={made.types}
      mark={made.kind}
      none={made.none}
      label={made.label}
      onChange={(m) => sk.set({ markMaterial: { ...sk.markMaterial, [made.kind]: m?.id ?? null } })}
      testId="mark-material"
    />
  );
}

export function MarkingsPanel() {
  const all = useEditor((s) => s.display.patternPieces) ?? NO_PIECES;
  const trims = useEditor((s) => s.display.trims) ?? NO_TRIMS;
  const materials = useEditor((s) => s.display.materials);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const own = useSelectedPiece();
  const ui = usePatternUi();
  const edit = useEditPiece();
  const setTrims = useSetTrims();
  const selectedMark = useSketch((s) => s.selectedMark);
  const selectedTrim = useSketch((s) => s.selectedTrim);
  const set = useSketch((s) => s.set);
  // Nothing stays lit once the tab is left.
  useEffect(() => () => set({ selectedMark: null, selectedTrim: null }), [set]);
  const pieces = useMemo(
    () => (own ? all.filter((p) => p.pieceId === own.pieceId) : all),
    [all, own],
  );
  const marks = useMemo(
    () => pieces.flatMap((piece) => markGroups(piece).map((group) => ({ piece, group }))),
    [pieces],
  );
  const laces = trims.flatMap((t) => {
    const piece = pieces.find((p) => p.pieceId === t.pieceId);
    return piece ? [{ piece, t }] : [];
  });
  const materialOf = (id: string | null | undefined) =>
    (id ? materials?.find((m) => m.id === id) : null) ?? null;
  const count = marks.length + laces.length;
  const garments = useGarmentPieces();
  const [editing, setEditing] = useState<string | null>(null);
  // Pockets are paired with their place within one garment.
  const links = useMemo(() => {
    const by = new Map<string | null, PatternPiece[]>();
    for (const p of all) {
      const g = garments.garmentOf(p);
      by.set(g, [...(by.get(g) ?? []), p]);
    }
    return [...by.values()].flatMap((own) => pocketLinks(own));
  }, [all, garments.garmentOf]);
  const pocketOf = (piece: PatternPiece, g: MarkGroup) =>
    links.find((l) => l.pieceId === piece.pieceId && g.indexes.includes(l.index))?.pocketId ?? null;
  /** Brings a piece on screen, on the tab of its garment when another one is open. */
  const show = (piece: PatternPiece, also: string[] = []) => {
    const g = garments.garmentOf(piece);
    const elsewhere =
      garments.tabs.length > 0 && garments.active !== ALL_GARMENTS && g !== garments.active;
    if (elsewhere) garments.setActive(g);
    // The other garment has to be drawn first.
    setTimeout(() => ui.cad.current?.reveal?.(piece.pieceId, also), elsewhere ? 120 : 0);
  };
  /** Another accessory in the same place. */
  const change = (piece: PatternPiece, g: MarkGroup, cls: AccessoryClass, m: Material | null) => {
    const list = piece.markings ?? [];
    const main = g.indexes.slice(0, g.count);
    let next: PatternPiece;
    if (cls.mark === 'button' && g.kind === 'buttons')
      next = setMarksMaterial(piece, g, m?.id ?? null);
    else {
      const gone = new Set(g.indexes);
      const box = g.box.width && g.box.height ? { w: g.box.width, h: g.box.height } : null;
      const made = main.flatMap((i) => {
        const old = list[i]!;
        const xs = old.points.map((q) => q.x);
        const ys = old.points.map((q) => q.y);
        const mark = maskMark(
          cls,
          m,
          {
            x: (Math.min(...xs) + Math.max(...xs)) / 2,
            y: (Math.min(...ys) + Math.max(...ys)) / 2,
          },
          // A patch that becomes an embroidery keeps its area, unless the new one has a size.
          g.kind === 'motif' && cls.mark === 'motif' && !m?.size ? box : null,
        );
        return mark ? [{ ...mark, ...(old.oneSide ? { oneSide: true } : {}) }] : [];
      });
      next = {
        ...piece,
        markings: [...list.filter((_, i) => !gone.has(i)), ...made],
        source: 'user',
        status: 'needs_review',
      };
    }
    edit(next, `Change ${markTitle(g).toLowerCase()} on ${piece.name} to ${m?.name ?? cls.label}`);
    // What replaced it stays lit.
    const at = (next.markings?.length ?? 0) - 1;
    const now =
      cls.mark === 'button' && g.kind === 'buttons'
        ? g
        : markGroups(next).find((x) => x.indexes.includes(at));
    set({ selectedMark: now?.key ?? null, selectedTrim: null });
    setEditing(null);
  };
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-[12px]"
      data-testid="markings-panel"
    >
      {canEdit ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-medium">What goes on the garment?</h3>
          <AccessoryChooser />
        </div>
      ) : null}
      {count ? (
        <section className="flex flex-col gap-1" aria-label="Added">
          <h3 className="font-medium">Added ({count})</h3>
          <ul className="flex flex-col divide-y rounded-md border">
            {marks.map(({ piece, group }) => {
              const material = materialOf(group.materialId);
              const on = selectedMark === group.key;
              const pocket = group.kind === 'pocket' ? pocketOf(piece, group) : null;
              return (
                <AddedRow
                  key={group.key}
                  name={material?.name ?? markTitle(group)}
                  detail={`${piece.name}${group.count > 1 ? ` · ${group.count}` : ''}`}
                  material={material}
                  on={on}
                  canEdit={canEdit}
                  kind={group.kind}
                  onPick={() => {
                    set({ selectedMark: on ? null : group.key, selectedTrim: null });
                    if (!on) show(piece, pocket ? [pocket] : []);
                  }}
                  onRemove={() => {
                    set({ selectedMark: null });
                    edit(
                      removeMarks(piece, group),
                      `Remove ${markTitle(group).toLowerCase()} from ${piece.name}`,
                    );
                  }}
                  editing={editing === group.key}
                  {...(CHANGEABLE.has(group.kind) || pocket
                    ? { onEdit: () => setEditing(editing === group.key ? null : group.key) }
                    : {})}
                >
                  {pocket ? (
                    <button
                      type="button"
                      className="h-7 flex-1 rounded border px-2 text-[11px] hover:bg-accent"
                      onClick={() => {
                        // The pocket's own styles; it stays lit with its place.
                        ui.setSelected(pocket);
                        usePatternSideTab.getState().setTab('library');
                      }}
                      data-testid="pocket-style"
                    >
                      Choose another pocket style
                    </button>
                  ) : group.kind === 'zip' ? (
                    <MadeOfSelect
                      value={group.materialId}
                      types={['zip']}
                      none="The garment’s zip"
                      label="Zip"
                      onChange={(m) => {
                        edit(setMarksMaterial(piece, group, m?.id ?? null), `Zip on ${piece.name}`);
                        setEditing(null);
                      }}
                      testId="mark-type"
                    />
                  ) : (
                    <TypeSelect
                      group={group}
                      materials={materials ?? []}
                      onChange={(cls, m) => change(piece, group, cls, m)}
                    />
                  )}
                </AddedRow>
              );
            })}
            {laces.map(({ piece, t }) => {
              const material = materialOf(t.materialId);
              const on = selectedTrim === t.id;
              const name = material?.name ?? (t.name || TRIM_CATALOG[t.kind].label);
              return (
                <AddedRow
                  key={t.id}
                  name={name}
                  detail={[piece.name, t.edge ? trimWhere(t) : null].filter(Boolean).join(' · ')}
                  material={material}
                  on={on}
                  canEdit={canEdit}
                  kind="trim"
                  onPick={() => {
                    set({ selectedTrim: on ? null : t.id, selectedMark: null });
                    if (!on) show(piece);
                  }}
                  onRemove={() => {
                    set({ selectedTrim: null });
                    setTrims(
                      trims.filter((x) => x.id !== t.id),
                      `Remove ${name} from ${piece.name}`,
                    );
                  }}
                  editing={editing === t.id}
                  onEdit={() => setEditing(editing === t.id ? null : t.id)}
                >
                  <TrimTypeSelect
                    trim={t}
                    materials={materials ?? []}
                    onChange={(next) => {
                      setTrims(
                        trims.map((x) => (x.id === t.id ? next : x)),
                        `Change ${name} on ${piece.name}`,
                      );
                      set({ selectedTrim: t.id, selectedMark: null });
                      setEditing(null);
                    }}
                  />
                </AddedRow>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** What can be swapped for another accessory; a zip only for another zip. */
const CHANGEABLE = new Set<MarkGroupKind>(['buttons', 'eyelet', 'motif', 'label', 'zip']);

const SELECT =
  'h-7 min-w-0 flex-1 rounded border bg-background px-1 text-[12px] font-normal text-foreground';

/** Another kind of accessory, or one of those added to the design, for the same place. */
function TypeSelect({
  group,
  materials,
  onChange,
}: {
  group: MarkGroup;
  materials: readonly Material[];
  onChange: (cls: AccessoryClass, m: Material | null) => void;
}) {
  const mine = materials.flatMap((m) => {
    const cls = accessoryClass(m);
    return cls && cls.mark !== 'trim' ? [{ m, cls }] : [];
  });
  const kinds = ACCESSORY_CLASSES.filter((c) => c.mark !== 'trim');
  return (
    <select
      className={SELECT}
      aria-label="Change it to"
      value={mine.some((x) => x.m.id === group.materialId) ? `m:${group.materialId}` : ''}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        const [from, ...rest] = e.target.value.split(':');
        const id = rest.join(':');
        const own = from === 'm' ? mine.find((x) => x.m.id === id) : null;
        const cls = own?.cls ?? kinds.find((c) => c.id === id);
        if (cls) onChange(cls, own?.m ?? null);
      }}
      data-testid="mark-type"
    >
      <option value="" disabled>
        Change it to…
      </option>
      {mine.length ? (
        <optgroup label="In this design">
          {mine.map(({ m, cls }) => (
            <option key={m.id} value={`m:${m.id}`}>
              {m.name} ({cls.label})
            </option>
          ))}
        </optgroup>
      ) : null}
      <optgroup label="Another type">
        {kinds.map((c) => (
          <option key={c.id} value={`c:${c.id}`}>
            {c.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

/** Another lace, ribbon or piping along the same line. */
function TrimTypeSelect({
  trim: t,
  materials,
  onChange,
}: {
  trim: Trim;
  materials: readonly Material[];
  onChange: (next: Trim) => void;
}) {
  const mine = materials.filter((m) => accessoryClass(m)?.mark === 'trim');
  return (
    <select
      className={SELECT}
      aria-label="Change it to"
      value={mine.some((m) => m.id === t.materialId) ? `m:${t.materialId}` : `k:${t.kind}`}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        const id = e.target.value.slice(2);
        // Supplier, price and library entry belong to what it was before.
        const plain: Trim = {
          id: t.id,
          kind: t.kind,
          pieceId: t.pieceId,
          edge: t.edge,
          points: t.points,
          closed: t.closed,
          ...(t.offsetMm ? { offsetMm: t.offsetMm } : {}),
          widthMm: t.widthMm,
          color: t.color,
          name: '',
          ...(t.createdAt ? { createdAt: t.createdAt } : {}),
        };
        if (e.target.value.startsWith('m:')) {
          const m = mine.find((x) => x.id === id);
          if (!m) return;
          onChange({
            ...plain,
            kind: accessoryClass(m)?.trimKind ?? t.kind,
            materialId: m.id,
            name: m.name,
            source: 'bought',
            ...(m.color ? { color: m.color } : {}),
          });
        } else {
          const kind = id as TrimKind;
          const info = TRIM_CATALOG[kind];
          onChange({ ...plain, kind, widthMm: info.widthMm, color: info.color });
        }
      }}
      data-testid="mark-type"
    >
      {mine.length ? (
        <optgroup label="In this design">
          {mine.map((m) => (
            <option key={m.id} value={`m:${m.id}`}>
              {m.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      <optgroup label="Another type">
        {TrimKinds.map((k) => (
          <option key={k} value={`k:${k}`}>
            {TRIM_CATALOG[k].label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

/** What a mark is, in words: its accessory class where it has one. */
function markTitle(g: MarkGroup): string {
  if (g.kind === 'note') return g.label;
  if (g.kind !== 'motif') return TITLES[g.kind];
  return (
    ACCESSORY_CLASSES.find((c) => c.markLabel === g.label)?.label ??
    g.label.replace(/^accessory: /, '')
  );
}

/** One thing on the garment, on one line: a click lights it on the canvas. */
function AddedRow({
  name,
  detail,
  material,
  on,
  canEdit,
  kind,
  onPick,
  onRemove,
  onEdit,
  editing = false,
  children,
}: {
  name: string;
  detail: string;
  material: Material | null;
  on: boolean;
  canEdit: boolean;
  kind: string;
  onPick: () => void;
  onRemove: () => void;
  /** Opens `children` under the line: what to change it to. */
  onEdit?: () => void;
  editing?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li
      className={cn('flex flex-wrap items-center', on && 'bg-primary/10 font-medium')}
      data-testid="mark-row"
      data-kind={kind}
    >
      <button
        type="button"
        aria-pressed={on}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 px-2 text-left hover:bg-accent"
        onClick={onPick}
        data-testid="mark-pick"
      >
        {material ? <MaterialThumb material={material} size={20} /> : null}
        <span className="min-w-0 truncate first-letter:uppercase">{name}</span>
        <span className="ml-auto max-w-[50%] shrink-0 truncate text-[11px] font-normal text-muted-foreground">
          {detail}
        </span>
      </button>
      {canEdit && onEdit ? (
        <button
          type="button"
          className="flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-normal hover:bg-accent"
          aria-expanded={editing}
          aria-label={`Change ${name} (${detail})`}
          onClick={onEdit}
          data-testid="mark-edit"
        >
          <PencilIcon className="size-3" aria-hidden /> Edit
        </button>
      ) : null}
      {canEdit ? (
        <button
          type="button"
          className="mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
          aria-label={`Remove ${name} (${detail})`}
          onClick={onRemove}
          data-testid="mark-remove"
        >
          <Trash2Icon className="size-3.5" aria-hidden />
        </button>
      ) : null}
      {editing && canEdit ? <div className="flex w-full gap-1 px-2 pb-2">{children}</div> : null}
    </li>
  );
}
