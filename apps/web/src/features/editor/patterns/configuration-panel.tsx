'use client';

import { neededMaterials } from '@ai-designer/design-ai';
import {
  type LookModel,
  LookModels,
  type MaterialChoice,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import { designGarments, sizesFor } from '@ai-designer/pattern-model';
import { FileTextIcon, ShirtIcon } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { toApiError } from '@/lib/api/errors';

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
import { useMaterials } from './materials-panel';
import { useSetMaterials } from './pattern-ui';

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
  const techPack = useQuickTechPack();
  const setTab = usePatternSideTab((s) => s.setTab);
  if (!spec) return null;

  const fabrics = materials.filter((m) => m.type === 'fabric');
  const of = (type: string) =>
    materials.filter((m) => m.type === type).map((m) => ({ value: m.id, label: m.name }));
  const sizes = sizesFor(
    spec.audience,
    spec.sizeSystem,
    spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
  );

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
  const total = Object.values(choice.production).reduce((a, b) => a + b, 0);
  const error = look.error ?? techPack.error;

  return (
    <div
      className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-3 text-[12px]"
      data-testid="configuration-panel"
    >
      <p className="text-[11px] text-muted-foreground">
        Saved with the design. The preview look and the tech pack use these settings.
      </p>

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
              <SimpleSelect
                value={setup.all ?? ''}
                onValueChange={(v) =>
                  saveFabrics({ ...setup, all: v }, `Configuration: fabric ${nameOf(v)}`)
                }
                options={of('fabric')}
                placeholder="Choose the fabric"
                disabled={!canEdit}
                className="h-7 text-[12px]"
                aria-label="Fabric"
                data-testid="config-fabric-all"
              />
            ) : (
              <ul className="flex flex-col gap-1" data-testid="config-fabric-parts">
                {groups.map((g) => (
                  <li key={g.key} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 truncate">{g.title}</span>
                    <SimpleSelect
                      value={setup.parts[g.key] ?? ''}
                      onValueChange={(v) =>
                        saveFabrics(
                          { ...setup, parts: { ...setup.parts, [g.key]: v } },
                          `Configuration: ${g.title.toLowerCase()} in ${nameOf(v)}`,
                        )
                      }
                      options={of('fabric')}
                      placeholder="Fabric"
                      disabled={!canEdit}
                      className="h-7 flex-1 text-[12px]"
                      aria-label={`Fabric of ${g.title}`}
                      data-testid={`config-part-${g.key}`}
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

      {needs.buttons || needs.zip ? (
        <Section title="Closures">
          {needs.buttons ? (
            <Row label="Buttons">
              <SimpleSelect
                value={choice.buttons ?? ''}
                onValueChange={(v) => saveChoice({ buttons: v }, 'Configuration: buttons')}
                options={of('button')}
                placeholder={of('button').length ? 'Choose' : 'Add one in Materials'}
                disabled={!canEdit || !of('button').length}
                className="h-7 flex-1 text-[12px]"
                aria-label="Buttons"
                data-testid="config-buttons"
              />
            </Row>
          ) : null}
          {needs.zip ? (
            <>
              <Row label="Zip">
                <SimpleSelect
                  value={choice.zip ?? ''}
                  onValueChange={(v) => saveChoice({ zip: v }, 'Configuration: zip')}
                  options={of('zip')}
                  placeholder={of('zip').length ? 'Choose' : 'Add one in Materials'}
                  disabled={!canEdit || !of('zip').length}
                  className="h-7 flex-1 text-[12px]"
                  aria-label="Zip"
                  data-testid="config-zip"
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
          disabled={look.isPending || techPack.isPending}
          onClick={() => look.mutate()}
          data-testid="quick-look"
        >
          <ShirtIcon /> {look.isPending ? 'Starting the look…' : 'Generate preview look'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          disabled={look.isPending || techPack.isPending}
          onClick={() => techPack.mutate()}
          data-testid="quick-techpack"
        >
          <FileTextIcon /> {techPack.isPending ? 'Building the tech pack…' : 'Generate tech pack'}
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
