'use client';

import type { Artifact } from '@ai-designer/contracts';
import {
  accessoryClass,
  type AccessoryMark,
  type Material,
  materialSchema,
  type MaterialType,
  newMaterialId,
  type Trim,
  TRIM_CATALOG,
  TRIM_GROUP_LABELS,
  trimAccessory,
  TrimGroups,
  type TrimInfo,
  type TrimKind,
  TrimKinds,
  trimSource,
} from '@ai-designer/garment-model';
import { trimNeeded, trimStripPieces, trimWhere } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkPlusIcon, LibraryIcon, PlusIcon, RibbonIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { libraryApi } from '@/features/library/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { useSketch } from '@/features/patterns/cad/sketch-store';
import { TrimSwatch } from '@/features/patterns/trim-swatch';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { useEditor } from '../store-context';

import { AccessoryDetails } from './accessories';
import { usePatternUi, useSetMaterials, useSetTrims } from './pattern-ui';

/**
 * Trims (ADR-083): the Trim tool's options (which trim, its width and colour) and the Trims list
 * in the Sketch tab — every trim with its place, length and what it is, editable in place.
 * ADR-084: trims from the library (supplier, article, price per metre), saved to it, and bought or
 * cut from the garment fabric.
 */

const NO_TRIMS: Trim[] = [];
const NO_MATERIALS: Material[] = [];
const LIBRARY_FILTER = { tag: 'trim' } as const;

/** The organization's and your own trim library entries (artifacts tagged `trim`). */
function useTrimLibrary() {
  const { active } = useOrganization();
  return useQuery({
    queryKey: queryKeys.org(active.id).artifacts(LIBRARY_FILTER),
    queryFn: ({ signal }) => libraryApi.list(active.id, LIBRARY_FILTER, undefined, signal),
    select: (d) =>
      d.items.filter(
        (a): a is Artifact & { trim: NonNullable<Artifact['trim']> } =>
          !!a.trim && a.trim.kind in TRIM_CATALOG,
      ),
  });
}

/** Native select with the trims grouped (lace / piping / braid / ruffle). */
function TrimKindSelect({
  value,
  onChange,
  disabled,
  label,
  testId,
}: {
  value: TrimKind;
  onChange: (k: TrimKind) => void;
  disabled?: boolean;
  label: string;
  testId: string;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as TrimKind)}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={label}
      className="h-6 min-w-0 rounded border bg-background px-1 text-[12px]"
      data-testid={testId}
    >
      {TrimGroups.map((g) => (
        <optgroup key={g} label={TRIM_GROUP_LABELS[g]}>
          {TrimKinds.filter((k) => TRIM_CATALOG[k].group === g).map((k) => (
            <option key={k} value={k}>
              {TRIM_CATALOG[k].label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** What marks or trims are made of: one of the design's materials of some types (ADR-133). */
export function MadeOfSelect({
  value,
  types,
  mark,
  onChange,
  none,
  label,
  disabled,
  testId,
}: {
  value: string | null | undefined;
  types: readonly MaterialType[];
  /** Accessories are offered where they can be put on this way (ADR-134). */
  mark?: AccessoryMark;
  onChange: (m: Material | null) => void;
  /** What no choice means. */
  none: string;
  label: string;
  disabled?: boolean;
  testId: string;
}) {
  const all = useEditor((s) => s.display.materials) ?? NO_MATERIALS;
  const list = all.filter((m) =>
    m.accessory && mark ? accessoryClass(m)?.mark === mark : types.includes(m.type),
  );
  if (!list.length) return null;
  return (
    <select
      value={list.some((m) => m.id === value) ? value! : ''}
      disabled={disabled}
      onChange={(e) => onChange(list.find((m) => m.id === e.target.value) ?? null)}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={label}
      className="h-6 max-w-48 min-w-0 rounded border bg-background px-1 text-[12px]"
      data-testid={testId}
    >
      <option value="">{none}</option>
      {list.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
  );
}

/** Options strip of the Trim tool. */
export function TrimOptions() {
  const sk = useSketch();
  const library = useTrimLibrary();
  const entries = library.data ?? [];
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="trim-options">
      <MadeOfSelect
        value={sk.markMaterial.trim}
        types={['trim']}
        none="Material…"
        label="Material of the trim"
        onChange={(m) =>
          sk.set({
            markMaterial: { ...sk.markMaterial, trim: m?.id ?? null },
            ...(m ? { trimLibrary: null, ...(m.color ? { trimColor: m.color } : {}) } : {}),
          })
        }
        testId="trim-material"
      />
      {entries.length ? (
        <label className="flex items-center gap-1">
          <LibraryIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <select
            value={sk.trimLibrary?.artifactId ?? ''}
            onChange={(e) => {
              const a = entries.find((x) => x.id === e.target.value);
              if (!a || !a.currentRevisionId) {
                sk.set({ trimLibrary: null });
                return;
              }
              sk.set({
                markMaterial: { ...sk.markMaterial, trim: null },
                trimKind: a.trim.kind as TrimKind,
                trimWidthMm: a.trim.widthMm,
                trimColor: a.trim.color,
                trimLibrary: {
                  artifactId: a.id,
                  artifactRevisionId: a.currentRevisionId,
                  name: a.name,
                  supplier: a.trim.supplier,
                  article: a.trim.article,
                  pricePerMetre: a.trim.pricePerMetre,
                  currency: a.trim.currency,
                },
              });
            }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="From the trim library"
            className="h-6 max-w-44 min-w-0 rounded border bg-background px-1 text-[12px]"
            data-testid="trim-library"
          >
            <option value="">Library…</option>
            {entries.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.trim.pricePerMetre !== null
                  ? ` · ${a.trim.currency} ${a.trim.pricePerMetre.toFixed(2)}/m`
                  : ''}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <TrimKindSelect
        value={sk.trimKind}
        onChange={(k) => sk.pickTrim(k)}
        label="Trim"
        testId="trim-kind"
      />
      <label className="flex items-center gap-1">
        <span className="text-muted-foreground">Width</span>
        <input
          type="number"
          min={1}
          max={200}
          step={1}
          value={sk.trimWidthMm}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= 1 && v <= 200) sk.set({ trimWidthMm: v });
          }}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Trim width (mm)"
          className="h-6 w-14 rounded border bg-background px-1 tabular-nums"
          data-testid="trim-width"
        />
        <span className="text-muted-foreground">mm</span>
      </label>
      <input
        type="color"
        value={sk.trimColor}
        onChange={(e) => sk.set({ trimColor: e.target.value })}
        aria-label="Trim colour"
        className="h-5 w-7 cursor-pointer rounded border bg-transparent"
        data-testid="trim-color"
      />
    </div>
  );
}

/** A text field that saves on blur. */
function Field({
  value,
  onSave,
  disabled,
  label,
  testId,
  placeholder = 'Article, supplier or description',
}: {
  value: string;
  onSave: (v: string) => void;
  disabled: boolean;
  label: string;
  testId: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      value={draft}
      maxLength={120}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      aria-label={label}
      className="h-6 min-w-0 flex-1 rounded border bg-background px-1.5 text-[12px]"
      data-testid={testId}
    />
  );
}

/** The Trims list, in the Edit tool and in Markings. */
export function TrimsSection({ group = 'sketch' }: { group?: 'sketch' | 'details' }) {
  const trims = useEditor((s) => s.display.trims) ?? NO_TRIMS;
  const pieces = useEditor((s) => s.display.patternPieces);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const materials = useEditor((s) => s.display.materials) ?? NO_MATERIALS;
  const setMaterials = useSetMaterials();
  const setTrims = useSetTrims();
  const ui = usePatternUi();
  const sk = useSketch();
  const update = (id: string, patch: Partial<Trim>, label: string) =>
    setTrims(
      trims.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      label,
    );

  return (
    <section
      className="flex flex-col gap-1.5 rounded-md border bg-background p-2"
      aria-label="Trims"
      data-testid="trims-section"
    >
      <div className="flex items-center gap-1.5">
        <RibbonIcon className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="flex-1 font-medium">Lace and trims</span>
        <Button
          size="sm"
          variant="outline"
          className="h-6 px-2 text-[11px]"
          disabled={!canEdit}
          onClick={() => {
            ui.setTool('sketch-trim', group);
          }}
          data-testid="trim-add"
        >
          Add a trim
        </Button>
      </div>
      {!trims.length ? (
        <p className="text-[11px] text-muted-foreground">
          Lace, piping, ribbon, ruffles… Choose the Trim tool, then click a seam (or a mark you
          drew). Trims show on the flat, the looks and the tech pack.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5" data-testid="trim-rows">
          {trims.map((t) => {
            const piece = pieces?.find((p) => p.pieceId === t.pieceId);
            const len = trimNeeded(piece, t);
            const label = TRIM_CATALOG[t.kind].label;
            return (
              <li
                key={t.id}
                className={cn(
                  'flex flex-col gap-1 rounded-md border p-1.5',
                  sk.selectedTrim === t.id && 'border-violet-500',
                )}
                onClick={() => {
                  sk.set({ selectedTrim: t.id });
                  ui.cad.current?.reveal?.(t.pieceId);
                }}
                data-testid="trim-row"
                data-kind={t.kind}
              >
                <div className="flex items-center gap-1.5">
                  <TrimSwatch kind={t.kind} widthMm={t.widthMm} color={t.color} className="w-10" />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{label}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {piece?.name ?? 'missing piece'} {trimWhere(t)}
                      {piece && piece.cutQuantity > 1 ? ` · ×${piece.cutQuantity}` : ''}
                    </span>
                  </span>
                  <span
                    className="shrink-0 tabular-nums text-muted-foreground"
                    title="Finished length for one garment: every piece cut, both halves of a piece cut on the fold"
                    data-testid="trim-length"
                  >
                    {(len / 10).toFixed(1)} cm
                  </span>
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-40"
                    aria-label={`Remove ${label}`}
                    disabled={!canEdit}
                    onClick={(e) => {
                      e.stopPropagation();
                      setTrims(
                        trims.filter((x) => x.id !== t.id),
                        `Remove ${label.toLowerCase()}`,
                      );
                    }}
                    data-testid="trim-remove"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <TrimKindSelect
                    value={t.kind}
                    disabled={!canEdit}
                    onChange={(k) =>
                      update(
                        t.id,
                        // The usual width and colour of that trim come with it.
                        { kind: k, widthMm: TRIM_CATALOG[k].widthMm, color: TRIM_CATALOG[k].color },
                        `Change to ${TRIM_CATALOG[k].label.toLowerCase()}`,
                      )
                    }
                    label={`Kind of ${label}`}
                    testId="trim-row-kind"
                  />
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={t.widthMm}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v >= 1 && v <= 200) update(t.id, { widthMm: v }, `${label} width`);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    aria-label={`${label} width (mm)`}
                    className="h-6 w-12 rounded border bg-background px-1 tabular-nums"
                    data-testid="trim-row-width"
                  />
                  <span className="text-muted-foreground">mm</span>
                  <input
                    type="color"
                    value={t.color}
                    disabled={!canEdit}
                    onChange={(e) => update(t.id, { color: e.target.value }, `${label} colour`)}
                    aria-label={`${label} colour`}
                    className="h-6 w-8 cursor-pointer rounded border bg-transparent"
                    data-testid="trim-row-color"
                  />
                </div>
                {t.edge ? (
                  <label
                    className="flex items-center gap-1 text-[11px] text-muted-foreground"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="flex-1">Distance in from the {t.edge.replace(/_/g, ' ')}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={(t.offsetMm ?? 0) / 10}
                      disabled={!canEdit}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 0 && v <= 100)
                          update(t.id, { offsetMm: Math.round(v * 10) }, `${label} position`);
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      aria-label={`${label}: distance from the seam (cm)`}
                      className="h-6 w-16 rounded border bg-background px-1 text-right text-[12px] text-foreground tabular-nums"
                      data-testid="trim-row-offset"
                    />
                    cm
                  </label>
                ) : null}
                <div className="flex" onClick={(e) => e.stopPropagation()}>
                  <Field
                    value={t.name}
                    disabled={!canEdit}
                    onSave={(v) => update(t.id, { name: v }, `${label} description`)}
                    label={`${label} description`}
                    testId="trim-row-name"
                  />
                </div>
                <TrimExtras
                  trim={t}
                  piece={piece}
                  canEdit={canEdit}
                  onChange={(patch, what) => update(t.id, patch, `${label} ${what}`)}
                  onMaterial={(material, same) => {
                    // A new one joins the materials in the same step; every trim like it takes it.
                    const step = globalThis.crypto.randomUUID();
                    if (material && !materials.some((m) => m.id === material.id))
                      setMaterials(
                        [...materials, material],
                        `Add ${material.name}`,
                        undefined,
                        step,
                      );
                    setTrims(
                      trims.map((x) =>
                        x.id === t.id || (same && sameTrim(x, t)) ? madeOf(x, material) : x,
                      ),
                      `${label} material`,
                      step,
                    );
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Two trims that are the same lace: changed together when one becomes a material. */
const sameTrim = (a: Trim, b: Trim) =>
  a.kind === b.kind && a.color === b.color && a.widthMm === b.widthMm && a.name === b.name;

/** The trim made of a material (its name and colour come with it), or of none. */
function madeOf(t: Trim, m: Material | null): Trim {
  const { materialId: _old, ...rest } = t;
  return m
    ? {
        ...rest,
        source: 'bought',
        materialId: m.id,
        name: m.name,
        ...(m.color ? { color: m.color } : {}),
      }
    : rest;
}

/** Bought or cut from fabric, supplier and price, and "Save to library" (ADR-084). */
function TrimExtras({
  trim: t,
  piece,
  canEdit,
  onChange,
  onMaterial,
}: {
  trim: Trim;
  /** Made of a material; `same`: every trim like this one too. */
  onMaterial: (m: Material | null, same: boolean) => void;
  piece: Parameters<typeof trimStripPieces>[0][number] | undefined;
  canEdit: boolean;
  onChange: (patch: Partial<Trim>, what: string) => void;
}) {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const key = useRef(globalThis.crypto.randomUUID());
  const info = TRIM_CATALOG[t.kind] as TrimInfo;
  const source = trimSource(t);
  const strip = useMemo(
    () => (piece && source === 'self' ? trimStripPieces([piece], [t])[0] : undefined),
    [piece, t, source],
  );
  const label = info.label;
  const material =
    (useEditor((s) => s.display.materials) ?? NO_MATERIALS).find((m) => m.id === t.materialId) ??
    null;
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      libraryApi.create(
        active.id,
        {
          category: info.group === 'lace' ? 'lace' : 'trim',
          name: t.name || label,
          scope: can('artifact.publish') ? 'organization' : 'user',
          tags: ['trim'],
          definition: {
            compatibleTargetTypes: ['hem'],
            placementModes: ['follow_boundary'],
            trim: {
              kind: t.kind,
              widthMm: t.widthMm,
              color: t.color,
              supplier: t.supplier ?? '',
              article: t.article ?? '',
              pricePerMetre: t.pricePerMetre ?? null,
              currency: t.currency ?? 'INR',
            },
          },
        },
        key.current,
      ),
    onSuccess: async (a) => {
      key.current = globalThis.crypto.randomUUID();
      if (a.currentRevisionId)
        onChange({ artifactRevisionId: a.currentRevisionId }, 'saved to library');
      toast.success(`Saved to the trim library as ${a.displayId}`);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.org(active.id).artifacts(LIBRARY_FILTER),
      });
    },
    onError: (e) => toast.error(`Could not save the trim: ${toApiError(e).message}`),
  });
  return (
    <div className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1">
        {info.strip ? (
          <div
            className="flex rounded border p-0.5"
            role="group"
            aria-label={`${label}: bought or cut`}
          >
            {(['bought', 'self'] as const).map((v) => (
              <button
                key={v}
                type="button"
                disabled={!canEdit}
                aria-pressed={source === v}
                onClick={() =>
                  // Cut from the garment's fabric, it is no longer made of a bought material.
                  onChange(
                    v === 'self' ? { source: v, materialId: undefined } : { source: v },
                    v === 'self' ? 'cut from fabric' : 'bought',
                  )
                }
                className={cn('rounded px-1.5 py-0.5 text-[11px]', choice(source === v))}
                data-testid={`trim-row-source-${v}`}
              >
                {v === 'self' ? 'Cut from fabric' : 'Bought'}
              </button>
            ))}
          </div>
        ) : null}
        {source === 'bought' ? (
          <MadeOfSelect
            value={t.materialId}
            types={['trim']}
            none="No material"
            label={`Material of ${label}`}
            disabled={!canEdit}
            onChange={(m) => onMaterial(m, false)}
            testId="trim-row-material"
          />
        ) : null}
        {source === 'bought' && !material ? (
          <button
            type="button"
            disabled={!canEdit}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent disabled:opacity-40"
            title="Add it to the garment's materials: then its supplier, price and every other detail are kept there"
            onClick={() =>
              onMaterial(
                materialSchema.parse({
                  id: newMaterialId(),
                  type: 'trim',
                  accessory: trimAccessory(t.kind),
                  name: t.name || label,
                  color: t.color,
                  size: `${t.widthMm} mm`,
                  supplier: t.supplier?.slice(0, 120) || null,
                  article: t.article?.slice(0, 80) || null,
                  price: t.pricePerMetre ?? null,
                  currency: t.pricePerMetre != null ? (t.currency ?? 'INR') : null,
                }),
                true,
              )
            }
            data-testid="trim-row-add-material"
          >
            <PlusIcon className="size-3" aria-hidden /> Add picture, supplier and price
          </button>
        ) : null}
        {source === 'bought' && !material ? (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            data-testid="trim-row-details"
          >
            {t.pricePerMetre != null
              ? `${t.currency ?? 'INR'} ${t.pricePerMetre.toFixed(2)}/m`
              : 'Supplier & price'}
          </button>
        ) : null}
        <span className="flex-1" />
        {source === 'self' || material ? null : t.artifactRevisionId ? (
          <span
            className="flex items-center gap-1 text-[11px] text-muted-foreground"
            data-testid="trim-row-in-library"
          >
            <LibraryIcon className="size-3" aria-hidden /> In library
          </span>
        ) : (
          <button
            type="button"
            disabled={!canEdit || !can('artifact.create') || save.isPending}
            onClick={() => save.mutate()}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent disabled:opacity-40"
            title="Save this trim (with supplier and price) to the library to reuse it"
            data-testid="trim-row-save"
          >
            <BookmarkPlusIcon className="size-3" aria-hidden /> Save to library
          </button>
        )}
      </div>
      {strip ? (
        <p className="text-[11px] text-muted-foreground" data-testid="trim-row-strip">
          Cut {strip.piece.cutQuantity} {strip.grain} strip{strip.piece.cutQuantity > 1 ? 's' : ''}{' '}
          {(strip.widthMm / 10).toFixed(1)} × {(strip.lengthMm / 10).toFixed(1)} cm from the main
          fabric — in the cutting list and layout.
        </p>
      ) : null}
      {material ? (
        <div data-testid="trim-row-made-of">
          <AccessoryDetails key={material.id} material={material} canEdit={canEdit} />
        </div>
      ) : null}
      {open && source === 'bought' && !material ? (
        <div className="grid grid-cols-2 gap-1">
          <Field
            value={t.supplier ?? ''}
            disabled={!canEdit}
            onSave={(v) => onChange({ supplier: v }, 'supplier')}
            label={`${label} supplier`}
            placeholder="Supplier"
            testId="trim-row-supplier"
          />
          <Field
            value={t.article ?? ''}
            disabled={!canEdit}
            onSave={(v) => onChange({ article: v }, 'article')}
            label={`${label} article`}
            placeholder="Article no."
            testId="trim-row-article"
          />
          <Price trim={t} disabled={!canEdit} onChange={onChange} />
        </div>
      ) : null}
    </div>
  );
}

/** Price per metre and currency, saved on blur. */
function Price({
  trim: t,
  disabled,
  onChange,
}: {
  trim: Trim;
  disabled: boolean;
  onChange: (patch: Partial<Trim>, what: string) => void;
}) {
  const [draft, setDraft] = useState(t.pricePerMetre != null ? String(t.pricePerMetre) : '');
  useEffect(
    () => setDraft(t.pricePerMetre != null ? String(t.pricePerMetre) : ''),
    [t.pricePerMetre],
  );
  const commit = () => {
    const v = draft.trim() === '' ? null : Number(draft.replace(',', '.'));
    if (v !== null && (!Number.isFinite(v) || v < 0)) return;
    if (v !== (t.pricePerMetre ?? null)) onChange({ pricePerMetre: v }, 'price');
  };
  return (
    <div className="col-span-2 flex items-center gap-1">
      <input
        inputMode="decimal"
        value={draft}
        disabled={disabled}
        placeholder="Price per metre"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        aria-label="Price per metre"
        className="h-6 min-w-0 flex-1 rounded border bg-background px-1.5 text-[12px] tabular-nums"
        data-testid="trim-row-price"
      />
      <select
        value={t.currency ?? 'INR'}
        disabled={disabled}
        onChange={(e) => onChange({ currency: e.target.value }, 'currency')}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label="Currency"
        className="h-6 rounded border bg-background px-1 text-[12px]"
        data-testid="trim-row-currency"
      >
        {['INR', 'USD', 'EUR', 'GBP', 'CNY', 'JPY'].map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <span className="text-[11px] text-muted-foreground">/ m</span>
    </div>
  );
}
