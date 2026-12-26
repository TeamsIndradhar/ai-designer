'use client';

import {
  type GarmentDesignState,
  type LookModel,
  type Material,
  type MaterialChoice,
  modelForAudience,
  type PatternSpec,
} from '@ai-designer/garment-model';
import {
  PART_TITLES,
  type PartId,
  partOfTemplate,
  templateOf,
  withSurface,
} from '@ai-designer/pattern-model';
import { ImageUpIcon, Loader2Icon } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';

import { SimpleSelect } from '@/components/ui/select';
import { useUpload } from '@/features/assets/use-upload';
import { useOrganization } from '@/features/organizations/organization-provider';
import { cn } from '@/lib/utils';

import { MaterialThumb, newMaterial } from '../patterns/materials-panel';

/**
 * Preview look, on a model (owner request R5, ADR-097): the model (from the design's audience),
 * the fabrics (one for everything, or one per part group) and the closures the garment has
 * (buttons, zip) — chosen from the design's materials, or added from a picture right here. The
 * choices are written into the design (part surfaces + materials) before the look is drawn, so the
 * look, the tech pack and later looks use the same materials.
 */

export interface LookSetupValue {
  model: LookModel;
  fabricMode: 'one' | 'many';
  /** One fabric: the material id. */
  all: string | null;
  /** Different fabrics: `garment:part` → material id. */
  parts: Record<string, string | null>;
  buttons: string | null;
  zip: string | null;
}

export interface PartGroup {
  key: string;
  garment: string;
  part: PartId;
  title: string;
}

export const MODEL_LABELS: Record<LookModel, string> = {
  female: 'Female model',
  male: 'Male model',
  girl: 'Girl model',
  boy: 'Boy model',
};

/** The part groups of the garment, from its pieces (body front, back, sleeves, collar, cuffs…). */
export function partGroups(
  state: Pick<GarmentDesignState, 'patternPieces'>,
  garmentNames: Record<string, string>,
): PartGroup[] {
  const out = new Map<string, PartGroup>();
  for (const p of state.patternPieces ?? []) {
    const t = templateOf(p);
    const part = t ? partOfTemplate(t) : null;
    if (!part) continue;
    const key = `${part.garment}:${part.id}`;
    if (!out.has(key))
      out.set(key, {
        key,
        garment: part.garment,
        part: part.id,
        title:
          Object.keys(garmentNames).length > 1
            ? `${garmentNames[part.garment] ?? part.garment} — ${PART_TITLES[part.id]}`
            : PART_TITLES[part.id],
      });
  }
  return [...out.values()];
}

/** What the garment needs closures for: buttons marked, a zip marked or chosen in its style. */
export function closuresNeeded(state: Pick<GarmentDesignState, 'patternPieces' | 'patternSpec'>) {
  const marks = (state.patternPieces ?? []).flatMap((p) => p.markings ?? []);
  const style = JSON.stringify(state.patternSpec ?? {});
  return {
    buttons: marks.some((m) => m.kind === 'button' || m.kind === 'buttonhole'),
    zip: marks.some((m) => m.kind === 'zip') || /"[a-z_]*":"[a-z_]*zip[a-z_]*"/.test(style),
  };
}

/** The setup the design already has (its surfaces' materials and choices), else the defaults. */
export function initialSetup(
  state: GarmentDesignState,
  groups: readonly PartGroup[],
): LookSetupValue {
  const spec = state.patternSpec;
  const surf = spec?.surface ?? {};
  const fabrics = (state.materials ?? []).filter((m) => m.type === 'fabric');
  const parts: Record<string, string | null> = {};
  let anyPart = false;
  for (const g of groups) {
    const s = surf[g.garment];
    const own = s?.parts[g.part]?.materialId ?? null;
    if (own) anyPart = true;
    parts[g.key] = own ?? s?.base?.materialId ?? null;
  }
  const base = Object.values(surf).find((s) => s.base?.materialId)?.base?.materialId ?? null;
  const choice = state.materialChoice;
  return {
    model: choice?.model ?? modelForAudience(spec?.audience),
    fabricMode: anyPart ? 'many' : 'one',
    all: base ?? (fabrics.length === 1 ? fabrics[0]!.id : null),
    parts,
    buttons: choice?.buttons ?? null,
    zip: choice?.zip ?? null,
  };
}

/** The spec with the chosen fabrics written into the part surfaces (others kept). */
export function applyFabrics(
  spec: PatternSpec,
  value: LookSetupValue,
  materials: readonly Material[],
  groups: readonly PartGroup[],
): PatternSpec {
  const surfaceOf = (id: string | null) => {
    const m = id ? materials.find((x) => x.id === id) : null;
    return m
      ? {
          materialId: m.id,
          fabricAssetId: m.assetIds[0] ?? null,
          fabricName: m.name,
          color: m.color,
          colorName: m.colorName,
        }
      : null;
  };
  const garments = [...new Set(['main', ...groups.map((g) => g.garment)])];
  let next = spec;
  if (value.fabricMode === 'one') {
    const s = surfaceOf(value.all);
    if (!s) return spec;
    for (const g of garments) {
      next = withSurface(next, g, null, s);
      // Parts coloured from a material follow the one fabric now.
      for (const grp of groups.filter((x) => x.garment === g))
        if (next.surface?.[g]?.parts[grp.part]?.materialId)
          next = withSurface(next, g, grp.part, null);
    }
    return next;
  }
  for (const grp of groups) {
    const s = surfaceOf(value.parts[grp.key] ?? null);
    if (s) next = withSurface(next, grp.garment, grp.part, s);
  }
  return next;
}

/** The configuration with the setup's model and closures (the rest of it kept). */
export const choiceOf = (value: LookSetupValue, prev?: MaterialChoice | null): MaterialChoice => ({
  zipLengthCm: null,
  notes: null,
  production: {},
  ...prev,
  model: value.model,
  buttons: value.buttons,
  zip: value.zip,
});

export function LookSetup({
  value,
  onChange,
  materials,
  onAddMaterial,
  groups,
  needs,
}: {
  value: LookSetupValue;
  onChange: (v: LookSetupValue) => void;
  materials: readonly Material[];
  /** A picture uploaded here becomes a new material (returns nothing; the list updates). */
  onAddMaterial: (m: Material) => void;
  groups: readonly PartGroup[];
  needs: { buttons: boolean; zip: boolean };
}) {
  const of = (t: Material['type']) => materials.filter((m) => m.type === t);
  const fabrics = of('fabric');
  const options = (list: readonly Material[], none: string) => [
    { value: '__none', label: none },
    ...list.map((m) => ({ value: m.id, label: m.name })),
  ];
  const set = (patch: Partial<LookSetupValue>) => onChange({ ...value, ...patch });
  const body = groups.find((g) => g.part === 'front') ?? groups[0];
  return (
    <div className="flex flex-col gap-3" data-testid="look-setup">
      <Step n={1} title="Model">
        <SimpleSelect
          value={value.model}
          onValueChange={(v) => set({ model: v as LookModel })}
          options={(Object.keys(MODEL_LABELS) as LookModel[]).map((m) => ({
            value: m,
            label: MODEL_LABELS[m],
          }))}
          aria-label="Model"
          data-testid="look-model"
        />
      </Step>

      <Step n={2} title="Fabrics">
        <div className="flex gap-1.5" role="radiogroup" aria-label="Fabrics">
          {(['one', 'many'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={value.fabricMode === m}
              className={cn(
                'rounded-md border px-2 py-1 text-[12px]',
                value.fabricMode === m ? 'border-primary bg-primary/10' : 'hover:bg-accent',
              )}
              onClick={() => set({ fabricMode: m })}
              data-testid={`look-fabric-${m}`}
            >
              {m === 'one' ? 'One fabric for everything' : 'Different fabrics'}
            </button>
          ))}
        </div>
        {value.fabricMode === 'one' ? (
          <MaterialPick
            label="Fabric"
            value={value.all}
            options={options(fabrics, 'Colours as they are')}
            materials={materials}
            onPick={(id) => set({ all: id })}
            testId="look-fabric-all"
          />
        ) : (
          <div className="flex flex-col gap-1" data-testid="look-fabric-parts">
            <div className="flex flex-wrap gap-1">
              {body ? (
                <button
                  type="button"
                  className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
                  onClick={() =>
                    set({
                      parts: Object.fromEntries(
                        groups.map((g) => [g.key, value.parts[body.key] ?? null]),
                      ),
                    })
                  }
                  data-testid="look-fabric-same"
                >
                  All like the {body.title.toLowerCase()}
                </button>
              ) : null}
              {groups.some((g) => g.part === 'sleeve') && groups.some((g) => g.part === 'cuff') ? (
                <button
                  type="button"
                  className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
                  onClick={() => {
                    const parts = { ...value.parts };
                    for (const g of groups.filter((x) => x.part === 'cuff'))
                      parts[g.key] = value.parts[`${g.garment}:sleeve`] ?? null;
                    set({ parts });
                  }}
                  data-testid="look-fabric-cuffs"
                >
                  Cuffs like the sleeves
                </button>
              ) : null}
            </div>
            {groups.map((g) => (
              <MaterialPick
                key={g.key}
                label={g.title}
                value={value.parts[g.key] ?? null}
                options={options(fabrics, 'As the garment')}
                materials={materials}
                onPick={(id) => set({ parts: { ...value.parts, [g.key]: id } })}
                testId={`look-fabric-${g.garment}-${g.part}`}
              />
            ))}
          </div>
        )}
        <QuickAdd
          type="fabric"
          label="Add a fabric from a picture"
          onAdd={onAddMaterial}
          testId="look-add-fabric"
        />
      </Step>

      {needs.buttons || needs.zip ? (
        <Step n={3} title="Closures">
          {needs.buttons ? (
            <>
              <MaterialPick
                label="Which buttons?"
                value={value.buttons}
                options={options(of('button'), 'Plain buttons')}
                materials={materials}
                onPick={(id) => set({ buttons: id })}
                testId="look-buttons"
              />
              <QuickAdd
                type="button"
                label="Add buttons from a picture"
                onAdd={onAddMaterial}
                testId="look-add-button"
              />
            </>
          ) : null}
          {needs.zip ? (
            <>
              <MaterialPick
                label="Which zip?"
                value={value.zip}
                options={options(of('zip'), 'A plain zip')}
                materials={materials}
                onPick={(id) => set({ zip: id })}
                testId="look-zip"
              />
              <QuickAdd
                type="zip"
                label="Add a zip from a picture"
                onAdd={onAddMaterial}
                testId="look-add-zip"
              />
            </>
          ) : null}
        </Step>
      ) : null}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" aria-label={title}>
      <span className="flex items-center gap-1.5 text-sm font-medium">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">
          {n}
        </span>
        {title}
      </span>
      {children}
    </section>
  );
}

function MaterialPick({
  label,
  value,
  options,
  materials,
  onPick,
  testId,
}: {
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
  materials: readonly Material[];
  onPick: (id: string | null) => void;
  testId: string;
}) {
  const m = value ? materials.find((x) => x.id === value) : null;
  return (
    <div className="flex items-center gap-2">
      {m ? (
        <MaterialThumb material={m} size={24} />
      ) : (
        <span className="size-6 shrink-0 rounded border border-dashed" />
      )}
      <span className="w-28 shrink-0 truncate text-[12px]">{label}</span>
      <SimpleSelect
        value={value ?? '__none'}
        onValueChange={(v) => onPick(v === '__none' ? null : v)}
        options={options}
        aria-label={label}
        data-testid={testId}
      />
    </div>
  );
}

/** Upload a picture: it becomes a new material of the type (and is picked by the caller's list). */
function QuickAdd({
  type,
  label,
  onAdd,
  testId,
}: {
  type: Material['type'];
  label: string;
  onAdd: (m: Material) => void;
  testId: string;
}) {
  const { active } = useOrganization();
  const latest = useRef(onAdd);
  useEffect(() => {
    latest.current = onAdd;
  });
  const names = useMemo(
    () => ({ fabric: 'Fabric', button: 'Buttons', zip: 'Zip' }) as Record<string, string>,
    [],
  );
  const { items, upload } = useUpload(active.id, {
    assetType: type === 'fabric' ? 'fabric_image' : 'source_image',
    onSettled: (asset) => {
      if (asset.status === 'ready')
        latest.current(
          newMaterial(type, {
            name: `${names[type] ?? 'Material'} ${asset.fileName?.replace(/\.[a-z0-9]+$/i, '').slice(0, 60) ?? ''}`.trim(),
            assetIds: [asset.id],
          }),
        );
    },
  });
  const uploading = items.some((i) => !['ready', 'rejected', 'failed'].includes(i.phase));
  return (
    <label
      className="flex w-fit cursor-pointer items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
      data-testid={testId}
    >
      {uploading ? (
        <Loader2Icon className="size-3.5 animate-spin" />
      ) : (
        <ImageUpIcon className="size-3.5" />
      )}
      {uploading ? 'Uploading…' : label}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files;
          if (f?.length) void upload([f[0]!]);
          e.target.value = '';
        }}
      />
    </label>
  );
}
