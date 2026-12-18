'use client';

import {
  type Material,
  materialSchema,
  type MaterialType,
  MaterialTypes,
  newMaterialId,
} from '@ai-designer/garment-model';
import { designGarments } from '@ai-designer/pattern-model';
import { ImageUpIcon, Loader2Icon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { assetContentUrl } from '@/features/assets/api';
import { useUpload } from '@/features/assets/use-upload';
import { useOrganization } from '@/features/organizations/organization-provider';
import { cn } from '@/lib/utils';

import { applyFabrics, initialSetup, partGroups } from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';

import { useSetMaterials } from './pattern-ui';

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

const NO_MATERIALS: Material[] = [];

export function useMaterials(): Material[] {
  return useEditor((s) => s.display.materials) ?? NO_MATERIALS;
}

/** A new material of a type, parsed (defaults filled). */
export const newMaterial = (type: MaterialType, patch: Partial<Material> = {}): Material =>
  materialSchema.parse({ id: newMaterialId(), type, name: NEW_NAME[type], ...patch });

export function MaterialsPanel() {
  const materials = useMaterials();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const [open, setOpen] = useState<string | null>(null);
  // S4: a new material asks for its picture and the parts it goes on before it is added.
  const [adding, setAdding] = useState<MaterialType | null>(null);
  const grouped = MaterialTypes.map((t) => ({
    type: t,
    items: materials.filter((m) => m.type === t),
  })).filter((g) => g.items.length);
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2 overflow-auto p-3 text-[12px]"
      data-testid="materials-panel"
    >
      <p className="text-[11px] text-muted-foreground">
        What the design is made of. The look preview, the bill of materials and the cutting layout
        use these.
      </p>
      {canEdit && adding ? (
        <NewMaterialCard
          key={adding}
          type={adding}
          onDone={(id) => {
            setAdding(null);
            if (id) setOpen(id);
          }}
        />
      ) : null}
      {canEdit && !adding ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Add a material">
          {MaterialTypes.map((t) => (
            <button
              key={t}
              type="button"
              className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
              onClick={() => setAdding(t)}
              data-testid={`material-add-${t}`}
            >
              <PlusIcon className="size-3" aria-hidden /> {MATERIAL_LABELS[t]}
            </button>
          ))}
        </div>
      ) : null}
      {!grouped.length ? (
        <p className="text-muted-foreground" data-testid="materials-empty">
          No materials yet — add the fabric first.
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
}: {
  type: MaterialType;
  onDone: (id: string | null) => void;
  forPart?: { key: string; title: string };
}) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const [draft, setDraft] = useState<Material>(() =>
    newMaterial(
      type,
      forPart && type !== 'fabric' ? { note: `On the ${forPart.title.toLowerCase()}` } : {},
    ),
  );
  const garments = useMemo(
    () => (display.patternSpec ? designGarments(display.patternSpec) : []),
    [display.patternSpec],
  );
  const groups = useMemo(
    () => partGroups(display, Object.fromEntries(garments.map((g) => [g.key, g.name]))),
    [display, garments],
  );
  const firstFabric = !materials.some((m) => m.type === 'fabric');
  const [parts, setParts] = useState<Set<string>>(
    () =>
      new Set(
        forPart ? [forPart.key] : type === 'fabric' && firstFabric ? groups.map((g) => g.key) : [],
      ),
  );
  const closure = type === 'button' || type === 'zip';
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
    const all = [...materials, draft];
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
      <div className="font-medium">New {MATERIAL_LABELS[type].toLowerCase()}</div>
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
      {type === 'fabric' && groups.length ? (
        <div className="flex flex-col gap-1" data-testid="new-material-parts">
          <span className="text-[11px] text-muted-foreground">Goes on</span>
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
          Add {MATERIAL_LABELS[type].toLowerCase()}
        </button>
      </div>
    </div>
  );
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

function MaterialRow({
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
      materials.map((x) => (x.id === m.id ? materialSchema.parse({ ...x, ...patch }) : x)),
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
          ) : m.type === 'button' || m.type === 'zip' ? (
            <Field label={m.type === 'button' ? 'Size' : 'Length / type'}>
              <Commit
                value={m.size ?? ''}
                placeholder={m.type === 'button' ? '11 mm, 4 holes' : '18 cm, invisible'}
                onCommit={(v) => save({ size: v.trim() || null }, 'size')}
                testId="material-size"
              />
            </Field>
          ) : null}
          <Field label="Supplier">
            <Commit
              value={m.supplier ?? ''}
              placeholder="Supplier"
              onCommit={(v) => save({ supplier: v.trim() || null }, 'supplier')}
            />
            <Commit
              value={m.article ?? ''}
              placeholder="Article"
              onCommit={(v) => save({ article: v.trim() || null }, 'article')}
            />
          </Field>
          <Field label={m.type === 'fabric' || m.type === 'trim' ? 'Price / m' : 'Price / piece'}>
            <Commit
              value={m.price !== null ? String(m.price) : ''}
              placeholder="0.00"
              onCommit={(v) => {
                const n = Number.parseFloat(v.replace(',', '.'));
                save(
                  { price: Number.isFinite(n) && n >= 0 ? n : null, currency: m.currency ?? 'EUR' },
                  'price',
                );
              }}
            />
            <Commit
              value={m.currency ?? ''}
              placeholder="EUR"
              onCommit={(v) =>
                save(
                  { currency: /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : null },
                  'currency',
                )
              }
            />
          </Field>
          <Pictures material={m} onChange={(assetIds, label) => save({ assetIds }, label)} />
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
  material: Material;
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
    </div>
  );
}
