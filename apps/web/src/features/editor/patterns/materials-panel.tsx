'use client';

import type { LibraryItem } from '@ai-designer/contracts';
import { materialQuantity, materialUnit, neededMaterials } from '@ai-designer/design-ai';
import {
  type AccessoryClass,
  accessoryClass,
  DEFAULT_CURRENCY,
  type Material,
  materialSchema,
  type MaterialType,
  MaterialTypes,
  newMaterialId,
} from '@ai-designer/garment-model';
import { designGarments } from '@ai-designer/pattern-model';
import {
  ImagesIcon,
  ImageUpIcon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { assetContentUrl } from '@/features/assets/api';
import { useUpload } from '@/features/assets/use-upload';
import { libraryBody, materialFromLibrary, useSaveToLibrary } from '@/features/media-library/api';
import { LibraryPickerDialog } from '@/features/media-library/library-picker';
import { useOrganization } from '@/features/organizations/organization-provider';
import { cn } from '@/lib/utils';

import { applyFabrics, initialSetup, partGroups } from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';

import { patchMaterial, useSetMaterials } from './pattern-ui';
import { ReferencesFor } from './reference-strip';

/**
 * Materials of the design (owner request R5, ADR-097): fabrics, buttons, zips, labels, threads,
 * interfacings, trims — with pictures, colour, supplier, article and price, and for fabrics the
 * composition and width. The single source for the look preview, the bill of materials and the
 * cutting layout per fabric. Every change is one undo step.
 */

export const MATERIAL_LABELS: Record<MaterialType, string> = {
  fabric: 'Fabric',
  button: 'Buttons',
  zip: 'Zip',
  label: 'Label',
  thread: 'Thread',
  interfacing: 'Interfacing',
  trim: 'Trim',
  other: 'Other',
};

const NEW_NAME: Record<MaterialType, string> = {
  fabric: 'New fabric',
  button: 'New buttons',
  zip: 'New zip',
  label: 'New label',
  thread: 'New thread',
  interfacing: 'New interfacing',
  trim: 'New trim',
  other: 'New material',
};

/** What a material is, in words: its accessory class, else its type. */
export const materialLabel = (m: Pick<Material, 'type' | 'accessory'>): string =>
  (m.accessory ? accessoryClass(m)?.label : null) ?? MATERIAL_LABELS[m.type];

/** The library a material belongs to (ADR-134). */
export const libraryOf = (m: Pick<Material, 'type' | 'accessory'>): string =>
  m.type === 'fabric' ? 'fabric library' : m.accessory ? 'accessory library' : 'material library';

const NO_MATERIALS: Material[] = [];

export function useMaterials(): Material[] {
  return useEditor((s) => s.display.materials) ?? NO_MATERIALS;
}

/** A new material of a type, parsed (defaults filled). */
export const newMaterial = (type: MaterialType, patch: Partial<Material> = {}): Material =>
  materialSchema.parse({ id: newMaterialId(), type, name: NEW_NAME[type], ...patch });

/** The types of a tab: fabric has its own (owner request 2026-12-22). */
const typesOf = (only: 'fabric' | 'materials'): readonly MaterialType[] =>
  only === 'fabric' ? ['fabric'] : MaterialTypes.filter((t) => t !== 'fabric');

/** The garment's part groups (front, back, sleeves…). */
export function useGroups() {
  const display = useEditor((s) => s.display);
  return useMemo(() => {
    const garments = display.patternSpec ? designGarments(display.patternSpec) : [];
    return partGroups(display, Object.fromEntries(garments.map((g) => [g.key, g.name])));
  }, [display]);
}

export function MaterialsPanel({ only }: { only: 'fabric' | 'materials' }) {
  const materials = useMaterials();
  const types = typesOf(only);
  const display = useEditor((s) => s.display);
  const missing = useMemo(
    () => neededMaterials(display).filter((n) => !n.found && types.includes(n.type)),
    [display, types],
  );
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const [open, setOpen] = useState<string | null>(null);
  // S4: a new material asks for its picture and the parts it goes on before it is added.
  const [adding, setAdding] = useState<{ type: MaterialType; name?: string } | null>(null);
  const grouped = types
    .map((t) => ({
      type: t,
      // Accessories have their own library (ADR-134).
      items: materials.filter((m) => m.type === t && !m.accessory),
    }))
    .filter((g) => g.items.length);
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2 overflow-auto p-3 text-[12px]"
      data-testid={only === 'fabric' ? 'fabric-panel' : 'materials-panel'}
    >
      <p className="text-[11px] text-muted-foreground">
        {only === 'fabric'
          ? 'The fabrics of the whole garment. The preview, the cutting layout and the bill of materials (BoM) use them.'
          : 'Zips, thread, labels, interfacing and buttons. Lace, embroidery and other decorations are in the Accessory library. All are listed in the bill of materials (BoM).'}
      </p>
      <ReferencesFor types={types} />
      {missing.length ? (
        <ul
          className="flex flex-col gap-1 rounded-md border border-status-needs-review/60 bg-status-needs-review/5 p-2"
          aria-label="Still missing"
          data-testid="materials-missing"
        >
          {missing.map((m) => (
            <li key={m.key} className="flex items-center gap-2">
              <TriangleAlertIcon
                className="size-3.5 shrink-0 text-status-needs-review"
                aria-hidden
              />
              <span className="flex-1">{m.label} missing</span>
              {canEdit ? (
                <button
                  type="button"
                  className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
                  onClick={() => setAdding({ type: m.type, name: m.label })}
                >
                  Add
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit && adding ? (
        <NewMaterialCard
          key={`${adding.type}-${adding.name ?? ''}`}
          type={adding.type}
          {...(adding.name ? { name: adding.name } : {})}
          onDone={(id) => {
            setAdding(null);
            if (id) setOpen(id);
          }}
        />
      ) : null}
      {canEdit && !adding ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Add a material">
          {types.map((t) => (
            <button
              key={t}
              type="button"
              className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
              onClick={() => setAdding({ type: t })}
              data-testid={`material-add-${t}`}
            >
              <PlusIcon className="size-3" aria-hidden />{' '}
              {t === 'fabric' ? 'Add a fabric' : MATERIAL_LABELS[t]}
            </button>
          ))}
        </div>
      ) : null}
      {!grouped.length ? (
        <p className="text-muted-foreground" data-testid="materials-empty">
          {only === 'fabric' ? 'No fabric yet.' : 'No materials yet.'}
        </p>
      ) : (
        grouped.map((g) => (
          <section
            key={g.type}
            className="flex flex-col gap-1"
            aria-label={MATERIAL_LABELS[g.type]}
          >
            <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
              {MATERIAL_LABELS[g.type]}
            </h3>
            {g.items.map((m) => (
              <MaterialRow
                key={m.id}
                material={m}
                open={open === m.id}
                onToggle={() => setOpen(open === m.id ? null : m.id)}
                disabled={!canEdit}
              />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

/**
 * A material being added (S4): its name, picture and the parts it goes on, then Add. `forPart`
 * (V6, ADR-120): added from a selected piece — that part is ticked and named in the note.
 */
export function NewMaterialCard({
  type,
  onDone,
  forPart,
  name,
  accessory,
}: {
  type: MaterialType;
  /** An accessory of this class: placed on the pattern, which also counts it (ADR-134). */
  accessory?: AccessoryClass;
  /** What is being added ("Care label"). */
  name?: string;
  onDone: (id: string | null) => void;
  forPart?: { key: string; title: string };
}) {
  const store = useEditorStore();
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const [draft, setDraft] = useState<Material>(() =>
    newMaterial(type, {
      ...(name ? { name } : accessory ? { name: `New ${accessory.label.toLowerCase()}` } : {}),
      ...(accessory ? { accessory: accessory.id } : {}),
    }),
  );
  // ADR-125: a library entry fills the card; a new one is kept in the library unless unticked.
  const [picking, setPicking] = useState(false);
  const [fromLibrary, setFromLibrary] = useState(false);
  const [keep, setKeep] = useState(true);
  const { can } = useOrganization();
  const saveToLibrary = useSaveToLibrary();
  const library = libraryOf(draft);
  const what = (accessory?.label ?? MATERIAL_LABELS[type]).toLowerCase();
  const groups = useGroups();
  const firstFabric = !materials.some((m) => m.type === 'fabric');
  const [parts, setParts] = useState<Set<string>>(
    () =>
      new Set(
        forPart ? [forPart.key] : type === 'fabric' && firstFabric ? groups.map((g) => g.key) : [],
      ),
  );
  const closure = !accessory && (type === 'button' || type === 'zip');
  const [useAsClosure, setUseAsClosure] = useState(true);
  const toggle = (key: string) =>
    setParts((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const add = () => {
    const group = globalThis.crypto.randomUUID();
    const added: Material =
      type !== 'fabric' && parts.size ? { ...draft, parts: [...parts] } : draft;
    const all = [...materials, added];
    if (keep && !fromLibrary && can('artifact.create')) saveToLibrary.mutate(libraryBody(draft));
    const st = store.getState().display;
    const choice = st.materialChoice;
    const nextChoice =
      closure && useAsClosure
        ? {
            model: null,
            zipLengthCm: null,
            notes: null,
            production: {},
            buttons: null,
            zip: null,
            ...choice,
            [type === 'button' ? 'buttons' : 'zip']: draft.id,
          }
        : undefined;
    setMaterials(all, `Add ${draft.name}`, nextChoice, group);
    if (type === 'fabric' && parts.size && st.patternSpec) {
      const setup = initialSetup(st, groups);
      const value =
        parts.size === groups.length
          ? { ...setup, fabricMode: 'one' as const, all: draft.id }
          : {
              ...setup,
              fabricMode: 'many' as const,
              parts: Object.fromEntries(
                groups.map((g) => [
                  g.key,
                  parts.has(g.key) ? draft.id : (setup.parts[g.key] ?? setup.all ?? null),
                ]),
              ),
            };
      const next = applyFabrics(st.patternSpec, value, all, groups);
      store.getState().apply(
        {
          type: 'set_pattern_draft',
          patternSpec: next,
          components: st.components,
          patternPieces: st.patternPieces ?? [],
          ...(st.garmentType ? { garmentType: st.garmentType } : {}),
          ...(st.garmentCategory ? { garmentCategory: st.garmentCategory } : {}),
        },
        { label: `${draft.name} on the parts`, groupId: group },
      );
    }
    onDone(draft.id);
  };
  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-primary/50 bg-background p-2"
      data-testid="new-material"
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 font-medium">
          {fromLibrary ? '' : 'New '}
          {what}
        </span>
        <button
          type="button"
          className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
          onClick={() => setPicking(true)}
          data-testid="new-material-library"
        >
          <ImagesIcon className="size-3" aria-hidden />{' '}
          {accessory ? 'From library' : `Choose from ${library}`}
        </button>
      </div>
      {picking ? (
        <LibraryPickerDialog
          title={`Your ${library}`}
          description="Pick a saved one, or close and upload a new one."
          // Buttons and laces saved as materials before there were accessories are found too.
          kinds={type === 'fabric' ? ['fabric'] : ['material', 'accessory']}
          {...(type === 'fabric' ? {} : { fits: (i) => fitsCard(i, type, accessory) })}
          empty={`No ${what} saved yet — add one here and keep it for next time.`}
          onPick={(item) => {
            setDraft((d) => ({
              ...materialFromLibrary(item),
              id: d.id,
              ...(accessory ? { accessory: accessory.id } : {}),
            }));
            setFromLibrary(true);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
      <ReferencesFor types={[type]} />
      <Input
        className="h-7 text-[12px]"
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        aria-label="Name"
        data-testid="new-material-name"
      />
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-muted-foreground">Picture</span>
        <Pictures material={draft} onChange={(assetIds) => setDraft((d) => ({ ...d, assetIds }))} />
      </div>
      {groups.length && !accessory ? (
        <div className="flex flex-col gap-1" data-testid="new-material-parts">
          <span className="text-[11px] text-muted-foreground">
            {type === 'fabric' ? 'Goes on' : 'Goes on (none = the whole garment)'}
          </span>
          <div className="flex flex-wrap gap-1">
            {groups.map((g) => (
              <label
                key={g.key}
                className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
              >
                <input
                  type="checkbox"
                  checked={parts.has(g.key)}
                  onChange={() => toggle(g.key)}
                  data-testid={`new-material-part-${g.key}`}
                />
                {g.title}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      {type !== 'fabric' ? (
        <QuantityField
          material={parts.size ? { ...draft, parts: [...parts] } : draft}
          onChange={(patch) => setDraft((d) => patchMaterial(d, patch))}
        />
      ) : null}
      <BuyingFields material={draft} onChange={(p) => setDraft((d) => patchMaterial(d, p))} />
      {closure ? (
        <label className="flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={useAsClosure}
            onChange={(e) => setUseAsClosure(e.target.checked)}
            data-testid="new-material-closure"
          />
          Use for the garment&apos;s {type === 'button' ? 'buttons' : 'zip'}
        </label>
      ) : null}
      {!fromLibrary && can('artifact.create') ? (
        <label className="flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={keep}
            onChange={(e) => setKeep(e.target.checked)}
            data-testid="new-material-keep"
          />
          Save it in the {library} too
        </label>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-accent"
          onClick={() => onDone(null)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded bg-primary px-2 py-0.5 text-primary-foreground disabled:opacity-50"
          disabled={!draft.name.trim()}
          onClick={add}
          data-testid="new-material-save"
        >
          {accessory ? 'Add and place' : `Add ${what}`}
        </button>
      </div>
    </div>
  );
}

/** A library entry that can be used where this kind is added. */
function fitsCard(item: LibraryItem, type: MaterialType, accessory?: AccessoryClass): boolean {
  const own = typeof item.data.accessory === 'string' ? item.data.accessory : null;
  if (!accessory) return item.data.type === type && item.kind === 'material';
  return own ? own === accessory.id : item.data.type === accessory.type;
}

export function MaterialThumb({ material, size = 32 }: { material: Material; size?: number }) {
  const { active } = useOrganization();
  const id = material.assetIds[0];
  return id ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={assetContentUrl(active.id, id, 'preview_1024')}
      alt=""
      className="shrink-0 rounded border object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="shrink-0 rounded border"
      style={{ width: size, height: size, background: material.color ?? 'transparent' }}
      aria-hidden
    />
  );
}

export function MaterialRow({
  material: m,
  open,
  onToggle,
  disabled,
}: {
  material: Material;
  open: boolean;
  onToggle: () => void;
  disabled: boolean;
}) {
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const save = (patch: Partial<Material>, label: string) =>
    setMaterials(
      materials.map((x) => (x.id === m.id ? materialSchema.parse(patchMaterial(x, patch)) : x)),
      `${m.name}: ${label}`,
    );
  return (
    <div
      className="rounded-md border"
      data-testid="material-row"
      data-type={m.type}
      data-material-id={m.id}
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-accent"
        aria-expanded={open}
        onClick={onToggle}
        data-testid="material-toggle"
      >
        <MaterialThumb material={m} />
        <span className="min-w-0 flex-1 truncate font-medium" data-testid="material-name-text">
          {m.name}
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">
          {[m.composition, m.widthCm ? `${m.widthCm} cm wide` : null, m.size]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </button>
      {open ? (
        <div
          className={cn(
            'flex flex-col gap-1.5 border-t p-2',
            disabled && 'pointer-events-none opacity-60',
          )}
        >
          <MaterialFields material={m} onChange={save} />
          <button
            type="button"
            className="flex items-center gap-1 self-end rounded px-2 py-0.5 text-[11px] text-destructive hover:bg-destructive/10"
            onClick={() =>
              setMaterials(
                materials.filter((x) => x.id !== m.id),
                `Remove ${m.name}`,
              )
            }
            data-testid="material-delete"
          >
            <Trash2Icon className="size-3" aria-hidden /> Remove
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every detail of a material: in the sidebar's libraries, and in Product costing and BoM and costing
 * (ADR-133), so it can be corrected wherever it is seen.
 */
export function MaterialFields({
  material: m,
  onChange: save,
  quantity = true,
}: {
  material: Material;
  onChange: (patch: Partial<Material>, label: string) => void;
  /** The quantity has its own field where the material is shown. */
  quantity?: boolean;
}) {
  return (
    <>
      <Field label="Name">
        <Commit
          value={m.name}
          onCommit={(v) => v.trim() && save({ name: v.trim() }, 'name')}
          testId="material-name"
        />
      </Field>
      <Field label="Colour">
        <input
          type="color"
          value={m.color ?? '#ffffff'}
          onChange={(e) => save({ color: e.target.value }, 'colour')}
          className="h-6 w-10 cursor-pointer rounded border bg-transparent"
          aria-label="Colour"
          data-testid="material-color"
        />
        <Commit
          value={m.colorName ?? ''}
          placeholder="Colour name"
          onCommit={(v) => save({ colorName: v.trim() || null }, 'colour name')}
        />
      </Field>
      {m.type === 'fabric' ? (
        <>
          <Field label="Composition">
            <Commit
              value={m.composition ?? ''}
              placeholder="100% cotton"
              onCommit={(v) => save({ composition: v.trim() || null }, 'composition')}
              testId="material-composition"
            />
          </Field>
          <Field label="Width (cm)">
            <Commit
              value={m.widthCm ? String(m.widthCm) : ''}
              placeholder="145"
              onCommit={(v) => {
                const n = Number.parseFloat(v.replace(',', '.'));
                save({ widthCm: Number.isFinite(n) && n >= 10 ? n : null }, 'width');
              }}
              testId="material-width"
            />
          </Field>
        </>
      ) : m.type === 'zip' || m.type === 'button' || m.accessory ? (
        <Field label={m.type === 'zip' ? 'Length / type' : 'Size'}>
          <Commit
            value={m.size ?? ''}
            placeholder={
              m.type === 'zip'
                ? '18 cm, invisible'
                : m.type === 'button'
                  ? '11 mm, 4 holes'
                  : m.type === 'trim'
                    ? '30 mm wide'
                    : '8 cm'
            }
            onCommit={(v) => save({ size: v.trim() || null }, 'size')}
            testId="material-size"
          />
        </Field>
      ) : null}
      {m.type !== 'fabric' && !m.accessory ? <PartsField material={m} onChange={save} /> : null}
      {m.type !== 'fabric' && quantity ? <QuantityField material={m} onChange={save} /> : null}
      <BuyingFields material={m} onChange={save} />
      <Pictures material={m} onChange={(assetIds, label) => save({ assetIds }, label)} />
      <Field label="Note">
        <Commit
          value={m.note ?? ''}
          placeholder="Anything to remember"
          onCommit={(v) => save({ note: v.trim() || null }, 'note')}
          testId="material-note"
        />
      </Field>
    </>
  );
}

/** Who sells it and what it costs: when it is added, and among its details. */
function BuyingFields({
  material: m,
  onChange: save,
}: {
  material: Material;
  onChange: (patch: Partial<Material>, label: string) => void;
}) {
  return (
    <>
      <Field label="Supplier">
        <Commit
          value={m.supplier ?? ''}
          placeholder="Supplier"
          onCommit={(v) => save({ supplier: v.trim() || null }, 'supplier')}
          testId="material-supplier"
        />
        <Commit
          value={m.article ?? ''}
          placeholder="Article no."
          onCommit={(v) => save({ article: v.trim() || null }, 'article')}
          testId="material-article"
        />
      </Field>
      <Field label={materialUnit(m.type) === 'm' ? 'Price / m' : 'Price / piece'}>
        <Commit
          value={m.price !== null ? String(m.price) : ''}
          placeholder="0.00"
          onCommit={(v) => {
            const n = Number.parseFloat(v.replace(',', '.'));
            save(
              {
                price: Number.isFinite(n) && n >= 0 ? n : null,
                currency: m.currency ?? DEFAULT_CURRENCY,
              },
              'price',
            );
          }}
          testId="material-price"
        />
        <Commit
          value={m.currency ?? ''}
          placeholder={DEFAULT_CURRENCY}
          onCommit={(v) =>
            save(
              { currency: /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : null },
              'currency',
            )
          }
        />
      </Field>
    </>
  );
}

/** The parts a material goes on (ADR-125); none ticked = the whole garment. */
function PartsField({
  material,
  onChange,
}: {
  material: Material;
  onChange: (patch: Partial<Material>, label: string) => void;
}) {
  const groups = useGroups();
  if (!groups.length) return null;
  const on = new Set(material.parts ?? []);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">Goes on (none = the whole garment)</span>
      <div className="flex flex-wrap gap-1">
        {groups.map((g) => (
          <label
            key={g.key}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
          >
            <input
              type="checkbox"
              checked={on.has(g.key)}
              onChange={() => {
                const next = on.has(g.key) ? [...on].filter((k) => k !== g.key) : [...on, g.key];
                onChange({ parts: next.length ? next : undefined }, `on ${g.title.toLowerCase()}`);
              }}
            />
            {g.title}
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * How much of a material one garment needs (ADR-128): one number, or one per part it goes on. Empty
 * = what the pattern says, shown in grey.
 */
export function QuantityField({
  material: m,
  onChange,
  only,
}: {
  material: Material;
  onChange: (patch: Partial<Material>, label: string) => void;
  /** Just this part (the highlighted piece's). */
  only?: string;
}) {
  const display = useEditor((s) => s.display);
  const groups = useGroups();
  const all = display.materials ?? [];
  const state = {
    ...display,
    materials: all.some((x) => x.id === m.id)
      ? all.map((x) => (x.id === m.id ? m : x))
      : [...all, m],
  };
  const auto = materialQuantity(state, m);
  const unit = materialUnit(m.type) === 'm' ? 'm' : 'pc';
  const parts = groups.filter((g) => m.parts?.includes(g.key) && (!only || g.key === only));
  const read = (v: string): number | null | undefined => {
    if (!v.trim()) return null;
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n <= 100_000 ? n : undefined;
  };
  if (!parts.length)
    return only ? null : (
      <Field label="Quantity">
        <Commit
          value={typeof m.quantity === 'number' ? String(m.quantity) : ''}
          placeholder={
            auto.n === null
              ? m.accessory
                ? 'Counted'
                : 'How many'
              : `${auto.n} ${auto.source === 'pattern' ? 'on the pattern' : ''}`
          }
          onCommit={(v) => {
            const n = read(v);
            if (n !== undefined) onChange({ quantity: n }, 'quantity');
          }}
          testId="material-quantity"
        />
        <span className="shrink-0 text-[11px] text-muted-foreground">{unit} per garment</span>
      </Field>
    );
  const set = (key: string, v: string) => {
    const n = read(v);
    if (n === undefined) return;
    const { [key]: _old, ...rest } = m.partQuantities ?? {};
    const next = n === null ? rest : { ...rest, [key]: n };
    onChange(
      { partQuantities: Object.keys(next).length ? next : undefined, quantity: undefined },
      'quantity',
    );
  };
  return (
    <div className="flex flex-col gap-1" data-testid="material-quantities">
      {parts.map((g) => (
        <Field key={g.key} label={only ? 'Quantity' : g.title}>
          <Commit
            value={m.partQuantities?.[g.key] !== undefined ? String(m.partQuantities[g.key]) : ''}
            placeholder="How many"
            onCommit={(v) => set(g.key, v)}
            testId={`material-quantity-${g.key}`}
          />
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {unit} on the {g.title.toLowerCase()}
          </span>
        </Field>
      ))}
      <span className="text-[11px] text-muted-foreground" data-testid="material-quantity-total">
        {auto.n === null
          ? 'Enter how many: it is not in the cost yet.'
          : `${auto.n} ${unit} for one garment${auto.source === 'pattern' ? ', from the pattern' : ''}`}
      </span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-20 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

/** A text field that commits on blur / Enter (one change, one undo step). */
function Commit({
  value,
  onCommit,
  placeholder,
  testId,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Input
      className="h-6 min-w-0 flex-1 text-[12px]"
      value={draft}
      placeholder={placeholder}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        e.stopPropagation();
      }}
      data-testid={testId}
    />
  );
}

/** Pictures of a material: upload (several), remove. */
export function Pictures({
  material,
  onChange,
}: {
  material: Pick<Material, 'assetIds' | 'type'>;
  onChange: (assetIds: string[], label: string) => void;
}) {
  const { active } = useOrganization();
  const latest = useRef({ material, onChange });
  useEffect(() => {
    latest.current = { material, onChange };
  });
  const { items, upload } = useUpload(active.id, {
    assetType: material.type === 'fabric' ? 'fabric_image' : 'source_image',
    onSettled: (asset) => {
      const { material: m, onChange: change } = latest.current;
      if (asset.status === 'ready' && m.assetIds.length < 6)
        change([...m.assetIds, asset.id], 'picture added');
    },
  });
  const uploading = items.some((i) => !['ready', 'rejected', 'failed'].includes(i.phase));
  // Only the newest one: a picture that worked afterwards answers the earlier trouble.
  const last = items.at(-1);
  const problem =
    last && ['rejected', 'failed'].includes(last.phase)
      ? `${last.fileName}: ${last.error ?? 'The picture could not be added.'}`
      : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="material-pictures">
      {material.assetIds.map((id) => (
        <span key={id} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={assetContentUrl(active.id, id, 'preview_1024')}
            alt=""
            className="size-12 rounded border object-cover"
            data-testid="material-picture"
          />
          <button
            type="button"
            className="absolute -top-1 -right-1 rounded-full border bg-background p-0.5"
            aria-label="Remove the picture"
            onClick={() =>
              onChange(
                material.assetIds.filter((x) => x !== id),
                'picture removed',
              )
            }
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      {material.assetIds.length < 6 ? (
        <label
          className="flex cursor-pointer items-center gap-1 rounded-md border border-dashed px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
          data-testid="material-upload"
        >
          {uploading ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <ImageUpIcon className="size-3.5" />
          )}
          {uploading ? 'Uploading…' : 'Add a picture'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Material picture"
            onChange={(e) => {
              const f = e.target.files;
              if (f?.length) void upload([...f].slice(0, 6 - material.assetIds.length));
              e.target.value = '';
            }}
          />
        </label>
      ) : null}
      {problem ? (
        <p role="alert" className="w-full text-[11px] text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
