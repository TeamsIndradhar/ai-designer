'use client';

import { materialQuantity, materialUnit } from '@ai-designer/design-ai';
import {
  ACCESSORY_CLASSES,
  type Material,
  type MaterialType,
  type PatternPiece,
  TRIM_CATALOG,
} from '@ai-designer/garment-model';
import {
  centredLeft,
  type MarkGroup,
  type MarkGroupKind,
  markGroups,
  metresToBuy,
  placeMarks,
  removeMarks,
  setMarksMaterial,
  trimUses,
} from '@ai-designer/pattern-model';
import { PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { type MarkMaterialKind, useSketch } from '@/features/patterns/cad/sketch-store';
import { type CadTool, CATEGORIES, TOOLS } from '@/features/patterns/cad/tools';
import { cn } from '@/lib/utils';

import { useEditor } from '../store-context';

import { AccessoryChooser, AccessoryDetails } from './accessories';
import { materialLabel, MaterialThumb, NewMaterialCard } from './materials-panel';
import { useEditPiece, usePatternUi } from './pattern-ui';
import { useSelectedPiece } from './piece-panels';
import { MadeOfSelect, TrimOptions, TrimsSection } from './trims-panel';

/**
 * Markings (ADR-133; the tools are ADR-071): everything sewn, punched or put on the pieces — lace,
 * buttons, holes and eyelets, pockets and labels, embroidery, prints and patches. Here each one is
 * lined up in centimetres and given the material it is made of; how much one garment needs is then
 * counted from the pattern, and the bill of materials, the costing and the purchase order use it.
 */

const NO_PIECES: PatternPiece[] = [];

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

/** What a mark can be made of; the others are work, not material. */
const MADE_OF: Partial<
  Record<MarkGroupKind, { types: MaterialType[]; none: string; mark?: MarkMaterialKind }>
> = {
  buttons: { types: ['button'], none: 'The garment’s buttons', mark: 'button' },
  zip: { types: ['zip'], none: 'The garment’s zip' },
  eyelet: { types: ['other'], none: 'Not chosen yet', mark: 'hole' },
  motif: { types: ['other', 'label'], none: 'Not chosen yet', mark: 'motif' },
  label: { types: ['label', 'other'], none: 'Not chosen yet', mark: 'label' },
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
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const own = useSelectedPiece();
  const ui = usePatternUi();
  const pieces = useMemo(
    () => (own ? all.filter((p) => p.pieceId === own.pieceId) : all),
    [all, own],
  );
  const groups = useMemo(
    () => pieces.flatMap((piece) => markGroups(piece).map((group) => ({ piece, group }))),
    [pieces],
  );
  const tools = CATEGORIES.find((c) => c.id === 'details')!.tools;
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-[12px]"
      data-testid="markings-panel"
    >
      {canEdit ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-medium">What goes on the garment?</h3>
          <p className="text-[11px] text-muted-foreground">
            Choose the kind, give it its picture, supplier and price, then click on the pattern.
          </p>
          <AccessoryChooser />
          <h3 className="mt-1 font-medium">Marks only</h3>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Add a marking">
            {tools.map((t) => {
              const d = TOOLS[t];
              return (
                <Button
                  key={t}
                  size="sm"
                  variant="outline"
                  aria-pressed={ui.tool === t}
                  className="h-7 gap-1 px-2 text-[11px]"
                  onClick={() => ui.setTool(t, 'details')}
                  data-testid={`marking-add-${t}`}
                >
                  <d.icon className="size-3.5" aria-hidden /> {d.label}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}
      <Needed />
      <TrimsSection group="details" />
      <section className="flex flex-col gap-1.5" aria-label="Marks on the pieces">
        <h3 className="font-medium">
          Marks on {own ? own.name : 'the pieces'} ({groups.length})
        </h3>
        {groups.length ? (
          <ul className="flex flex-col gap-1.5">
            {groups.map(({ piece, group }) => (
              <MarkRow key={group.key} piece={piece} group={group} canEdit={canEdit} />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">Nothing marked {own ? 'on this piece ' : ''}yet.</p>
        )}
      </section>
    </div>
  );
}

const cm = (mm: number) => `${Math.round(mm) / 10} cm`;

function MarkRow({
  piece,
  group: g,
  canEdit,
}: {
  piece: PatternPiece;
  group: MarkGroup;
  canEdit: boolean;
}) {
  const edit = useEditPiece();
  const ui = usePatternUi();
  const [adding, setAdding] = useState(false);
  const display = useEditor((s) => s.display);
  const made = MADE_OF[g.kind];
  // Buttons and zips without one of their own are the garment's.
  const garments =
    g.kind === 'buttons' || g.kind === 'zip'
      ? (display.materialChoice?.[g.kind] ??
        display.materials?.find((m) => m.type === (g.kind === 'zip' ? 'zip' : 'button'))?.id)
      : null;
  const material =
    display.materials?.find((m) => m.id === g.materialId) ??
    display.materials?.find((m) => m.id === garments) ??
    null;
  const cls = ACCESSORY_CLASSES.find((c) =>
    g.kind === 'motif'
      ? c.markLabel === g.label
      : c.id === { buttons: 'button', eyelet: 'eyelet', label: 'label' }[g.kind as 'label'],
  );
  const title =
    g.kind === 'note'
      ? g.label
      : g.kind === 'motif'
        ? (cls?.label ?? g.label.replace(/^accessory: /, ''))
        : TITLES[g.kind];
  const facts = [
    g.kind === 'buttons' && g.count > 1
      ? `${g.count} buttons${g.spacingMm ? `, ${cm(g.spacingMm)} apart` : ''}`
      : null,
    g.kind === 'eyelet' ? g.label : null,
    g.kind === 'pocket' ? g.label : null,
    ['motif', 'label', 'pocket'].includes(g.kind)
      ? `${cm(g.box.width)}${g.box.height ? ` × ${cm(g.box.height)}` : ''}`
      : null,
    g.lengthMm ? `${cm(g.lengthMm)} long` : null,
  ].filter(Boolean);
  const centre = centredLeft(piece, g);
  // A piece drawn as a half is measured from its fold, to the middle of the mark.
  const shown = { left: piece.foldLine ? g.box.left - centre : g.box.left, top: g.box.top };
  return (
    <li
      className="flex flex-col gap-1 rounded-md border p-1.5"
      onClick={() => ui.cad.current?.reveal?.(piece.pieceId)}
      data-testid="mark-row"
      data-kind={g.kind}
    >
      <div className="flex items-start gap-1.5">
        <span className="min-w-0 flex-1">
          <span className="block font-medium first-letter:uppercase">{title}</span>
          <span className="block text-[11px] text-muted-foreground">
            {[piece.name, ...facts].join(' · ')}
          </span>
        </span>
        <button
          type="button"
          className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-40"
          aria-label={`Remove ${title} from ${piece.name}`}
          disabled={!canEdit}
          onClick={(e) => {
            e.stopPropagation();
            edit(removeMarks(piece, g), `Remove ${title.toLowerCase()} from ${piece.name}`);
          }}
          data-testid="mark-remove"
        >
          <Trash2Icon className="size-3.5" aria-hidden />
        </button>
      </div>
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        {(['left', 'top'] as const).map((side) => (
          <label key={side} className="flex items-center gap-1">
            {side === 'left' && piece.foldLine ? 'From the fold' : `From the ${side}`}
            <Centimetres
              value={shown[side]}
              disabled={!canEdit}
              label={`${title} on ${piece.name}: distance from the ${side === 'left' && piece.foldLine ? 'fold' : side} (cm)`}
              onCommit={(mm) =>
                edit(
                  placeMarks(piece, g, {
                    [side]: side === 'left' && piece.foldLine ? centre + mm : mm,
                  }),
                  `Move ${title.toLowerCase()}`,
                )
              }
              testId={`mark-${side}`}
            />
            cm
          </label>
        ))}
        <button
          type="button"
          className="rounded border px-1.5 py-0.5 hover:bg-accent disabled:opacity-40"
          disabled={!canEdit || Math.abs(centre - g.box.left) < 0.1}
          onClick={() =>
            edit(placeMarks(piece, g, { left: centre }), `Centre ${title.toLowerCase()}`)
          }
          data-testid="mark-centre"
        >
          Centre
        </button>
      </div>
      {g.outside ? (
        <p className="flex items-center gap-1 text-[11px] text-status-needs-review">
          <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden /> Partly outside the piece.
        </p>
      ) : null}
      {made ? (
        <div className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <MadeOfSelect
            value={g.materialId}
            types={made.types}
            {...(made.mark ? { mark: made.mark } : {})}
            none={made.none}
            label={`Material of ${title}`}
            disabled={!canEdit}
            onChange={(m) =>
              edit(
                setMarksMaterial(piece, g, m?.id ?? null),
                `${title}: ${m?.name ?? 'no material'}`,
              )
            }
            testId="mark-row-material"
          />
          {canEdit && !adding ? (
            <button
              type="button"
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent"
              onClick={() => setAdding(true)}
              data-testid="mark-row-add-material"
            >
              <PlusIcon className="size-3" aria-hidden />
              {material ? 'Add another' : 'Add picture, supplier and price'}
            </button>
          ) : null}
          {adding ? (
            <div className="w-full">
              <NewMaterialCard
                type={cls?.type ?? made.types[0]!}
                {...(cls ? { accessory: cls } : {})}
                name={title}
                onDone={(id) => {
                  setAdding(false);
                  if (id) edit(setMarksMaterial(piece, g, id), `${title}: new material`);
                }}
              />
            </div>
          ) : null}
          {material && !adding ? (
            <AccessoryDetails key={material.id} material={material} canEdit={canEdit} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** A distance in cm that is taken on blur or Enter. */
function Centimetres({
  value,
  onCommit,
  disabled,
  label,
  testId,
}: {
  /** Millimetres. */
  value: number;
  onCommit: (mm: number) => void;
  disabled: boolean;
  label: string;
  testId: string;
}) {
  const shown = String(Math.round(value) / 10);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  return (
    <input
      inputMode="decimal"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const n = Number(draft.replace(',', '.'));
        if (draft === shown) return;
        if (draft.trim() && Number.isFinite(n) && Math.abs(n) <= 500) onCommit(n * 10);
        else setDraft(shown);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      aria-label={label}
      className="h-6 w-14 rounded border bg-background px-1 text-right text-[12px] text-foreground tabular-nums"
      data-testid={testId}
    />
  );
}

/** How much of everything marked one garment needs, counted from the pattern. */
function Needed() {
  const display = useEditor((s) => s.display);
  const rows = useMemo(() => {
    const pieces = display.patternPieces ?? [];
    const used = new Set([
      ...pieces.flatMap((p) => (p.markings ?? []).map((m) => m.materialId)),
      ...(display.trims ?? []).map((t) => t.materialId),
    ]);
    const marked = new Set(pieces.flatMap((p) => (p.markings ?? []).map((m) => m.kind)));
    const main = (type: 'button' | 'zip') =>
      marked.has(type)
        ? (display.materialChoice?.[type === 'button' ? 'buttons' : 'zip'] ??
          display.materials?.find((m) => m.type === type)?.id)
        : undefined;
    for (const id of [main('button'), main('zip')]) if (id) used.add(id);
    const materials = (display.materials ?? []).filter((m) => used.has(m.id));
    const known = new Set((display.materials ?? []).map((m) => m.id));
    return {
      materials: materials.map((m) => ({ m, q: materialQuantity(display, m) })),
      // Trims that are not one of the materials yet.
      trims: trimUses(pieces, display.trims ?? []).filter(
        (u) => u.source === 'bought' && !(u.materialId && known.has(u.materialId)),
      ),
    };
  }, [display]);
  if (!rows.materials.length && !rows.trims.length) return null;
  const line = (key: string, m: Material | null, name: string, kind: string, amount: string) => (
    <tr key={key} className="border-t">
      <td className="py-1 pr-2">
        <span className="flex items-center gap-1.5">
          {m ? <MaterialThumb material={m} size={20} /> : null}
          <span>
            {name} <span className="text-muted-foreground">{kind}</span>
          </span>
        </span>
      </td>
      <td className={cn('py-1 text-right tabular-nums')}>{amount}</td>
    </tr>
  );
  return (
    <section
      className="flex flex-col gap-1 rounded-md border p-2"
      aria-label="Needed for one garment"
      data-testid="markings-needed"
    >
      <h3 className="font-medium">Needed for one garment</h3>
      <table className="w-full">
        <tbody>
          {rows.materials.map(({ m, q }) =>
            line(
              m.id,
              m,
              m.name,
              materialLabel(m),
              q.n === null ? '—' : `${q.n} ${materialUnit(m.type)}`,
            ),
          )}
          {rows.trims.map((u, i) =>
            line(
              `t${i}`,
              null,
              u.name || TRIM_CATALOG[u.kind].label,
              'not a material yet',
              `${metresToBuy(u.lengthMm)} m`,
            ),
          )}
        </tbody>
      </table>
      <p className="text-[11px] text-muted-foreground">
        Metres include 5 % for joins. Other sizes are worked out in BoM and costing.
      </p>
    </section>
  );
}
