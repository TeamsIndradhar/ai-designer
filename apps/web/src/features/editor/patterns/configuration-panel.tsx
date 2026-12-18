'use client';

import { LOOK_STYLE_VIEWS, type LookView } from '@ai-designer/contracts';
import { neededMaterials } from '@ai-designer/design-ai';
import {
  type LookModel,
  type Material,
  LookModels,
  type MaterialChoice,
  patternSpecSchema,
  type PatternSpec,
} from '@ai-designer/garment-model';
import { designGarments, SIZE_SYSTEM_LABELS, sizesFor } from '@ai-designer/pattern-model';
import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon, FileTextIcon, ShirtIcon } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { studioApi } from '@/features/studio/api';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { choice as choiceClass } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import {
  applyFabrics,
  closuresNeeded,
  initialSetup,
  type LookSetupValue,
  MODEL_LABELS,
  partGroups,
} from '../looks/look-setup';
import { useEditor, useEditorStore } from '../store-context';
import { useQuickLook, useQuickTechPack } from '../studio/quick-generate';

import { usePatternSideTab } from './library-store';
import { MATERIAL_LABELS, MaterialThumb, useMaterials } from './materials-panel';
import { useSetMaterials } from './pattern-ui';
import { PatternSidePanel } from './pattern-workspace';

/**
 * Configuration (owner request S5): everything the Preview look and the Tech pack need, saved with
 * the design — the model, one fabric or one per part, the closures and the zip's length, other
 * specifications, and the production quantity per size. Generate preview look and Generate tech
 * pack then run in one click. What is still missing is listed here, not in a pop-up.
 */

const EMPTY: MaterialChoice = {
  model: null,
  buttons: null,
  zip: null,
  zipLengthCm: null,
  notes: null,
  production: {},
};

export function ConfigurationPanel() {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const spec = useMemo(
    () => (display.patternSpec ? patternSpecSchema.parse(display.patternSpec) : null),
    [display.patternSpec],
  );
  const garments = useMemo(() => (spec ? designGarments(spec) : []), [spec]);
  const groups = useMemo(
    () => partGroups(display, Object.fromEntries(garments.map((g) => [g.key, g.name]))),
    [display, garments],
  );
  const setup = useMemo(() => initialSetup(display, groups), [display, groups]);
  const needs = useMemo(() => closuresNeeded(display), [display]);
  const choice: MaterialChoice = { ...EMPTY, ...display.materialChoice };
  const missing = useMemo(() => neededMaterials(display).filter((n) => !n.found), [display]);
  const look = useQuickLook();
  const { active } = useOrganization();
  const ai = useQuery({
    queryKey: queryKeys.org(active.id).aiStatus(),
    queryFn: ({ signal }) => studioApi.aiStatus(active.id, signal),
  });
  const techPack = useQuickTechPack();
  const techPackNoCost = useQuickTechPack('techpack', false);
  const setTab = usePatternSideTab((s) => s.setTab);
  if (!spec) return null;

  const fabrics = materials.filter((m) => m.type === 'fabric');
  const byType = (type: string) => materials.filter((m) => m.type === type);
  const extras = materials.filter((m) => !['fabric', 'button', 'zip'].includes(m.type));
  const lookStyle = choice.lookStyle ?? 'model';
  const views = (choice.lookViews ?? ['front', 'back']).filter((v): v is LookView =>
    (LOOK_STYLE_VIEWS[lookStyle] as readonly string[]).includes(v),
  );
  const chip = (on: boolean) =>
    on
      ? 'flex-1 rounded border border-primary bg-primary/10 px-2 py-1 font-medium text-primary'
      : 'flex-1 rounded border px-2 py-1 hover:bg-accent';
  const saveChoice = (patch: Partial<MaterialChoice>, label: string) =>
    setMaterials(store.getState().display.materials ?? [], label, { ...choice, ...patch });
  const saveFabrics = (value: LookSetupValue, label: string) => {
    const st = store.getState().display;
    if (!st.patternSpec) return;
    const next = applyFabrics(st.patternSpec, value, st.materials ?? [], groups);
    if (JSON.stringify(next) === JSON.stringify(st.patternSpec)) return;
    store.getState().apply(
      {
        type: 'set_pattern_draft',
        patternSpec: next,
        components: st.components,
        patternPieces: st.patternPieces ?? [],
        ...(st.garmentType ? { garmentType: st.garmentType } : {}),
        ...(st.garmentCategory ? { garmentCategory: st.garmentCategory } : {}),
      },
      { label },
    );
  };
  const nameOf = (id: string | null) => materials.find((m) => m.id === id)?.name ?? 'a fabric';
  const error = look.error ?? techPack.error ?? techPackNoCost.error;
  const generating = look.isPending || techPack.isPending || techPackNoCost.isPending;

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-3 text-[12px]"
      data-testid="configuration-panel"
    >
      <p className="text-[11px] text-muted-foreground">
        Saved with the design. The preview look and the tech pack use these settings.
      </p>

      {/* V7 (ADR-120): the size is chosen when the design starts; it can be changed here. */}
      <details className="rounded-md border" data-testid="config-size">
        <summary className="cursor-pointer px-2 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Size · {sizeLabel(spec)}
        </summary>
        <div className="border-t">
          <PatternSidePanel tab="sizes" />
        </div>
      </details>
      {/* V7: the garment's options (collar, closures, pockets…), also changed through the library. */}
      <details className="rounded-md border" data-testid="config-style">
        <summary className="cursor-pointer px-2 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Garment options
        </summary>
        <div className="border-t">
          <PatternSidePanel tab="style" />
        </div>
      </details>

      <Section title="Model">
        <SimpleSelect
          value={choice.model ?? setup.model}
          onValueChange={(v) => saveChoice({ model: v as LookModel }, 'Configuration: model')}
          options={LookModels.map((m) => ({ value: m, label: MODEL_LABELS[m] }))}
          disabled={!canEdit}
          className="h-7 text-[12px]"
          aria-label="Model"
          data-testid="config-model"
        />
      </Section>

      <Section title="Fabric">
        {fabrics.length ? (
          <>
            <div className="flex gap-1" role="group" aria-label="Fabrics">
              {(['one', 'many'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={setup.fabricMode === mode}
                  disabled={!canEdit}
                  className={
                    setup.fabricMode === mode
                      ? 'flex-1 rounded border border-primary bg-primary/10 px-2 py-1 font-medium text-primary'
                      : 'flex-1 rounded border px-2 py-1 hover:bg-accent'
                  }
                  onClick={() =>
                    saveFabrics(
                      mode === 'one'
                        ? { ...setup, fabricMode: 'one', all: setup.all ?? fabrics[0]!.id }
                        : { ...setup, fabricMode: 'many' },
                      mode === 'one'
                        ? 'Configuration: one fabric'
                        : 'Configuration: fabric per part',
                    )
                  }
                  data-testid={`config-fabric-${mode}`}
                >
                  {mode === 'one' ? 'One fabric' : 'Fabric per part'}
                </button>
              ))}
            </div>
            {setup.fabricMode === 'one' ? (
              <MaterialSelect
                value={setup.all}
                onChange={(v) =>
                  saveFabrics({ ...setup, all: v }, `Configuration: fabric ${nameOf(v)}`)
                }
                materials={fabrics}
                placeholder="Choose the fabric"
                disabled={!canEdit}
                label="Fabric"
                testId="config-fabric-all"
              />
            ) : (
              <ul className="flex flex-col gap-1" data-testid="config-fabric-parts">
                {groups.map((g) => (
                  <li key={g.key} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 truncate">{g.title}</span>
                    <MaterialSelect
                      value={setup.parts[g.key] ?? null}
                      onChange={(v) =>
                        saveFabrics(
                          { ...setup, parts: { ...setup.parts, [g.key]: v } },
                          `Configuration: ${g.title.toLowerCase()} in ${nameOf(v)}`,
                        )
                      }
                      materials={fabrics}
                      placeholder="Fabric"
                      disabled={!canEdit}
                      label={`Fabric of ${g.title}`}
                      testId={`config-part-${g.key}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">No fabric yet — add one in Materials.</p>
        )}
      </Section>

      {needs.buttons || needs.zip || byType('button').length || byType('zip').length ? (
        <Section title="Closures">
          {needs.buttons || byType('button').length ? (
            <Row label="Buttons">
              <MaterialSelect
                value={choice.buttons}
                onChange={(v) => saveChoice({ buttons: v }, 'Configuration: buttons')}
                materials={byType('button')}
                placeholder={byType('button').length ? 'Choose' : 'Add one in Materials'}
                disabled={!canEdit || !byType('button').length}
                label="Buttons"
                testId="config-buttons"
              />
            </Row>
          ) : null}
          {needs.zip || byType('zip').length ? (
            <>
              <Row label="Zip">
                <MaterialSelect
                  value={choice.zip}
                  onChange={(v) => saveChoice({ zip: v }, 'Configuration: zip')}
                  materials={byType('zip')}
                  placeholder={byType('zip').length ? 'Choose' : 'Add one in Materials'}
                  disabled={!canEdit || !byType('zip').length}
                  label="Zip"
                  testId="config-zip"
                />
              </Row>
              <Row label="Zip length (cm)">
                <NumberInput
                  value={choice.zipLengthCm}
                  min={1}
                  max={250}
                  step={0.5}
                  disabled={!canEdit}
                  onCommit={(n) => saveChoice({ zipLengthCm: n }, 'Configuration: zip length')}
                  testId="config-zip-length"
                />
              </Row>
            </>
          ) : null}
        </Section>
      ) : null}

      {extras.length ? (
        <Section title="Other materials in this garment">
          <div className="flex flex-col gap-1" data-testid="config-extras">
            {extras.map((m) => {
              const on = !choice.extras || choice.extras.includes(m.id);
              return (
                <label key={m.id} className="flex items-center gap-2 rounded border px-2 py-1">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!canEdit}
                    onChange={() => {
                      const cur = choice.extras ?? extras.map((x) => x.id);
                      const next = on ? cur.filter((x) => x !== m.id) : [...cur, m.id];
                      saveChoice(
                        { extras: next },
                        `Configuration: ${on ? 'without' : 'with'} ${m.name}`,
                      );
                    }}
                    data-testid={`config-extra-${m.id}`}
                  />
                  <MaterialThumb material={m} size={24} />
                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                  <span className="text-[10px] text-muted-foreground uppercase">
                    {MATERIAL_LABELS[m.type]}
                  </span>
                </label>
              );
            })}
          </div>
        </Section>
      ) : null}

      <Section title="Preview look">
        <div className="flex gap-1" role="group" aria-label="Look style">
          {(['model', 'sketch'] as const).map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={lookStyle === st}
              disabled={!canEdit}
              className={chip(lookStyle === st)}
              onClick={() =>
                saveChoice(
                  {
                    lookStyle: st,
                    lookViews: views.filter((v) => LOOK_STYLE_VIEWS[st].includes(v)),
                  },
                  `Configuration: look ${st === 'model' ? 'on a model' : 'as a line sketch'}`,
                )
              }
              data-testid={`config-look-${st}`}
            >
              {st === 'model' ? 'On a model' : 'Line sketch'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Views">
          {LOOK_STYLE_VIEWS[lookStyle].map((v) => (
            <label key={v} className="flex items-center gap-1 rounded border px-1.5 py-0.5">
              <input
                type="checkbox"
                checked={views.includes(v)}
                disabled={!canEdit}
                onChange={() => {
                  const next = views.includes(v) ? views.filter((x) => x !== v) : [...views, v];
                  if (next.length) saveChoice({ lookViews: next }, 'Configuration: look views');
                }}
                data-testid={`config-view-${v}`}
              />
              {v.replaceAll('_', ' ')}
            </label>
          ))}
        </div>
        <Row label="AI provider">
          <SimpleSelect
            value={choice.provider ?? ''}
            onValueChange={(v) =>
              saveChoice({ provider: v === 'default' ? null : v }, 'Configuration: AI provider')
            }
            options={[
              {
                value: 'default',
                label: `Organization default${ai.data?.defaultProvider ? ` (${ai.data.defaultProvider})` : ''}`,
              },
              ...(ai.data?.providers ?? [])
                .filter((p) => p.configured)
                .map((p) => ({ value: p.name, label: p.name })),
            ]}
            placeholder="Organization default"
            disabled={!canEdit}
            className="h-7 flex-1 text-[12px]"
            aria-label="AI provider"
            data-testid="config-provider"
          />
        </Row>
      </Section>

      {/* V8 (ADR-120): the tech pack settings, shared with the "set up now" screen. */}
      <TechPackSettings withCost />

      {missing.length ? (
        <Section title="Still missing">
          <ul className="flex flex-col gap-0.5" data-testid="config-missing">
            {missing.map((m) => (
              <li key={m.key}>• {m.label}</li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            Shown as “to be specified” in the tech pack until added.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="h-7 self-start text-xs"
            onClick={() => setTab('materials')}
          >
            Add in Materials
          </Button>
        </Section>
      ) : null}

      <div className="flex flex-col gap-1.5 border-t pt-3">
        <Button
          size="sm"
          className="h-8"
          disabled={generating}
          onClick={() => look.mutate()}
          data-testid="quick-look"
        >
          <ShirtIcon /> {look.isPending ? 'Starting the look…' : 'Generate preview look'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          disabled={generating}
          onClick={() => techPack.mutate()}
          data-testid="quick-techpack"
        >
          <FileTextIcon />{' '}
          {techPack.isPending ? 'Building the tech pack…' : 'Generate tech pack with cost'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          disabled={generating}
          onClick={() => techPackNoCost.mutate()}
          data-testid="quick-techpack-nocost"
        >
          <FileTextIcon />{' '}
          {techPackNoCost.isPending ? 'Building the tech pack…' : 'Generate tech pack without cost'}
        </Button>
        {error ? (
          <p role="alert" className="text-destructive">
            {toApiError(error).message}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** "Size · UK 12" — the design's standard and size. */
function sizeLabel(spec: PatternSpec): string {
  const std =
    spec.sizeSystem === 'custom'
      ? (spec.customChart?.name ?? 'Custom')
      : SIZE_SYSTEM_LABELS[spec.sizeSystem ?? 'intl'];
  return `${std} ${spec.size}`;
}

/**
 * The tech pack settings (owner request V8, ADR-120): sizes, cover, cutting layouts, materials
 * and costs, specifications, production quantities. Used in Global configuration and in the
 * "set up now" screen of the tech pack; both save into the design, so they always agree.
 */
export function TechPackSettings({ withCost }: { withCost: boolean }) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const setMaterials = useSetMaterials();
  const spec = useMemo(
    () => (display.patternSpec ? patternSpecSchema.parse(display.patternSpec) : null),
    [display.patternSpec],
  );
  if (!spec) return null;
  const choice: MaterialChoice = { ...EMPTY, ...display.materialChoice };
  const chip = (on: boolean) =>
    cn('flex-1 rounded px-2 py-1', on ? 'font-medium' : '', choiceClass(on));
  const sizes = sizesFor(
    spec.audience,
    spec.sizeSystem,
    spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
  );
  const saveChoice = (patch: Partial<MaterialChoice>, label: string) =>
    setMaterials(store.getState().display.materials ?? [], label, { ...choice, ...patch });
  const total = Object.values(choice.production).reduce((a, b) => a + b, 0);
  const tpSizes =
    choice.techpackSizes ??
    Object.entries(choice.production)
      .filter(([sz, n]) => n > 0 && sz !== spec.size)
      .map(([sz]) => sz);
  return (
    <>
      <Section title="Tech pack">
        <span className="text-[11px] text-muted-foreground">
          Sizes (base {spec.size} always included)
          {choice.techpackSizes ? '' : ' — following the production quantities'}
        </span>
        <div className="flex flex-wrap gap-1" data-testid="config-tp-sizes">
          {sizes.map((sz) => (
            <label key={sz} className="flex items-center gap-1 rounded border px-1.5 py-0.5">
              <input
                type="checkbox"
                checked={sz === spec.size || tpSizes.includes(sz)}
                disabled={!canEdit || sz === spec.size}
                onChange={() =>
                  saveChoice(
                    {
                      techpackSizes: tpSizes.includes(sz)
                        ? tpSizes.filter((x) => x !== sz)
                        : [...tpSizes, sz],
                    },
                    'Configuration: tech pack sizes',
                  )
                }
                data-testid={`config-tp-size-${sz}`}
              />
              {sz}
            </label>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label="Cover">
          {(['look', 'flat'] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={(choice.cover ?? 'look') === c}
              disabled={!canEdit}
              className={chip((choice.cover ?? 'look') === c)}
              onClick={() => saveChoice({ cover: c }, 'Configuration: tech pack cover')}
              data-testid={`config-cover-${c}`}
            >
              {c === 'look' ? 'Cover: the look' : 'Cover: the flat'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={choice.cuttingLayout !== false}
            disabled={!canEdit}
            onChange={(e) =>
              saveChoice({ cuttingLayout: e.target.checked }, 'Configuration: cutting layouts')
            }
            data-testid="config-cutting-layout"
          />
          Cutting layouts
        </label>
      </Section>

      <Section title="Specifications">
        <textarea
          className="min-h-16 rounded-md border bg-background px-2 py-1.5 text-[12px] disabled:opacity-50"
          placeholder="Care, finishing, labels, packing… anything the factory must know."
          defaultValue={choice.notes ?? ''}
          key={choice.notes ?? ''}
          disabled={!canEdit}
          onBlur={(e) => {
            const v = e.target.value.trim() || null;
            if (v !== choice.notes) saveChoice({ notes: v }, 'Configuration: specifications');
          }}
          data-testid="config-notes"
        />
      </Section>

      <Section title={`Production quantity${total ? ` · ${total} garments` : ''}`}>
        <ul className="grid grid-cols-2 gap-1" data-testid="config-production">
          {sizes.map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <span className="w-10 shrink-0 font-medium">
                {s}
                {s === spec.size ? <span className="text-muted-foreground">*</span> : null}
              </span>
              <NumberInput
                value={choice.production[s] ?? null}
                min={0}
                max={10_000_000}
                step={1}
                disabled={!canEdit}
                onCommit={(n) => {
                  const next = { ...choice.production };
                  if (n) next[s] = Math.round(n);
                  else delete next[s];
                  saveChoice({ production: next }, `Configuration: ${s} quantity`);
                }}
                testId={`config-qty-${s}`}
              />
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-muted-foreground">
          * base size. The tech pack includes every size with a quantity and its costing.
        </p>
      </Section>

      {withCost ? <MaterialsCosts /> : null}
    </>
  );
}

/** Materials and costs (V8): the price of every material of the design, used for the costing. */
export function MaterialsCosts() {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const materials = useMaterials();
  const setMaterials = useSetMaterials();
  const save = (id: string, patch: Partial<Material>, label: string) =>
    setMaterials(
      (store.getState().display.materials ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
      label,
    );
  const missing = materials.filter((m) => m.price === null).length;
  return (
    <Section title="Materials and costs">
      {materials.length ? (
        <table className="w-full text-[12px]" data-testid="config-costs">
          <thead>
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="py-1 font-medium">Material</th>
              <th className="py-1 font-medium">Price</th>
              <th className="py-1 font-medium">Currency</th>
            </tr>
          </thead>
          <tbody>
            {materials.map((m) => (
              <tr key={m.id} className="border-t">
                <td className="py-1 pr-2">
                  <span className="block truncate font-medium">{m.name}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {MATERIAL_LABELS[m.type]} · per{' '}
                    {['fabric', 'trim', 'lining', 'interfacing'].includes(m.type)
                      ? 'metre'
                      : 'piece'}
                  </span>
                </td>
                <td className="w-24 py-1 pr-1">
                  <NumberInput
                    value={m.price}
                    min={0}
                    max={1_000_000}
                    step={0.01}
                    disabled={!canEdit}
                    onCommit={(n) => save(m.id, { price: n }, `Cost of ${m.name}`)}
                    testId={`config-price-${m.id}`}
                  />
                </td>
                <td className="w-20 py-1">
                  <Input
                    aria-label={`Currency of ${m.name}`}
                    defaultValue={m.currency ?? ''}
                    key={m.currency ?? ''}
                    maxLength={3}
                    placeholder="INR"
                    disabled={!canEdit}
                    className="h-7 text-[12px] uppercase"
                    onBlur={(e) => {
                      const v = e.target.value.trim().toUpperCase();
                      const next = /^[A-Z]{3}$/.test(v) ? v : null;
                      if (next !== m.currency)
                        save(m.id, { currency: next }, `Currency of ${m.name}`);
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground">No materials yet — add them in Materials.</p>
      )}
      {missing ? (
        <p className="text-[11px] text-status-needs-review">
          {missing} material{missing === 1 ? ' has' : 's have'} no price yet — the costing shows
          them as “to be priced”.
        </p>
      ) : null}
    </Section>
  );
}

/** A material picked from a list that shows each one's picture (owner request). */
function MaterialSelect({
  value,
  onChange,
  materials,
  placeholder,
  disabled,
  label,
  testId,
}: {
  value: string | null;
  onChange: (id: string) => void;
  materials: readonly Material[];
  placeholder: string;
  disabled: boolean;
  label: string;
  testId: string;
}) {
  const current = materials.find((m) => m.id === value) ?? null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={label}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border bg-background px-2 text-left text-[12px] disabled:opacity-50"
          data-testid={testId}
        >
          {current ? <MaterialThumb material={current} size={22} /> : null}
          <span className={current ? 'min-w-0 flex-1 truncate' : 'flex-1 text-muted-foreground'}>
            {current?.name ?? placeholder}
          </span>
          <ChevronDownIcon className="size-3.5 shrink-0 opacity-60" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 min-w-56 overflow-auto">
        {materials.map((m) => (
          <DropdownMenuItem
            key={m.id}
            onSelect={() => onChange(m.id)}
            className="gap-2 text-[12px]"
            data-testid={`${testId}-option`}
          >
            <MaterialThumb material={m} size={32} />
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0">{label}</span>
      {children}
    </div>
  );
}

function NumberInput({
  value,
  min,
  max,
  step,
  disabled,
  onCommit,
  testId,
}: {
  value: number | null;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onCommit: (n: number | null) => void;
  testId: string;
}) {
  return (
    <Input
      type="number"
      className="h-7 flex-1 text-[12px]"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      defaultValue={value ?? ''}
      key={String(value)}
      onBlur={(e) => {
        const raw = e.target.value.trim();
        const n = raw === '' ? null : Number(raw);
        if (n !== null && (!Number.isFinite(n) || n < min || n > max)) {
          e.target.value = value === null ? '' : String(value);
          return;
        }
        if (n !== value) onCommit(n);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      data-testid={testId}
    />
  );
}
