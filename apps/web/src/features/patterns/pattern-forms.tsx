'use client';

import {
  type BodyMeasurementKey,
  type CustomSizeChart,
  type PatternAudience,
  type PatternSpec,
  type SizeSystem,
} from '@ai-designer/garment-model';
import {
  BODY_LABELS,
  convertSize,
  defaultSizeFor,
  GARMENT_TYPE_LABEL,
  type GarmentType,
  garmentTypeOf,
  withGarmentType,
  measurementsForSpec,
  resolve,
  type SeamCheck,
  PROVISIONAL_SYSTEMS,
  SIZE_SYSTEM_LABELS,
  sizeLabel,
  sizesFor,
  specMeasurements,
} from '@ai-designer/pattern-model';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2Icon, CircleAlertIcon, RotateCcwIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { sizeChartsApi } from '@/features/sizes/api';
import { SaveSizeButton } from '@/features/sizes/save-size-dialog';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import {
  AUDIENCE_LABEL,
  COMPONENTS,
  fieldsFor,
  fmt,
  GARMENT_TYPE_OPTIONS,
  isUsed,
  parseLength,
  type Unit,
} from './options';

/** The organization's size charts for an audience, as spec snapshots (ADR-067). */
export function useCustomCharts(audience: PatternAudience): CustomSizeChart[] {
  const { active } = useOrganization();
  const charts = useQuery({
    queryKey: queryKeys.org(active.id).sizeCharts(),
    queryFn: ({ signal }) => sizeChartsApi.list(active.id, signal),
    staleTime: 60_000,
  });
  return (charts.data?.items ?? [])
    .filter((c) => c.audience === audience)
    .map((c) => ({
      id: c.id,
      name: c.name,
      audience: c.audience,
      ...(c.kind === 'dress_form' ? { kind: 'dress_form' as const } : {}),
      sizes: c.sizes.map((x) => ({ label: x.label, body: x.body })),
    }));
}

const STANDARD_SYSTEMS: Exclude<SizeSystem, 'custom'>[] = ['intl', 'uk', 'us', 'eu', 'in'];

/**
 * Garment type, who it is for, size standard and size (ADR-067) — changing the family resets the
 * style to its defaults; changing the standard keeps about the same size; a custom chart is copied
 * into the spec.
 */
export function GarmentBasics({
  spec,
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
}) {
  const custom = useCustomCharts(spec.audience);
  const system = spec.sizeSystem ?? 'intl';
  const systemValue = system === 'custom' ? `custom:${spec.customChart?.id ?? ''}` : system;
  const systemOptions = [
    ...STANDARD_SYSTEMS.map((s) => ({
      value: s,
      // G4 (ADR-107): Indian sizes follow the body chart until a survey source is named.
      label: PROVISIONAL_SYSTEMS.includes(s)
        ? `${SIZE_SYSTEM_LABELS[s]} (provisional)`
        : SIZE_SYSTEM_LABELS[s],
    })),
    ...custom.map((c) => ({
      value: `custom:${c.id}`,
      label: c.kind === 'dress_form' ? `Dress form · ${c.name}` : c.name,
    })),
    // A chart copied earlier that was since deleted or renamed stays selectable.
    ...(system === 'custom' &&
    spec.customChart &&
    !custom.some((c) => c.id === spec.customChart!.id)
      ? [{ value: systemValue, label: `${spec.customChart.name} (copy)` }]
      : []),
  ];
  const setSystem = (value: string) => {
    const nextChart = value.startsWith('custom:')
      ? (custom.find((c) => `custom:${c.id}` === value) ?? spec.customChart ?? null)
      : null;
    const to: SizeSystem = nextChart ? 'custom' : (value as SizeSystem);
    const size = convertSize(
      spec.audience,
      { system, size: spec.size, custom: spec.customChart ?? null },
      { system: to, custom: nextChart },
    );
    const next: PatternSpec = { ...spec, sizeSystem: to, size };
    if (nextChart) next.customChart = nextChart;
    else delete next.customChart;
    onChange(next, `Sizes: ${nextChart?.name ?? SIZE_SYSTEM_LABELS[to]} ${size}`);
  };
  return (
    <div className="@container" data-testid="garment-basics">
      <div className="grid grid-cols-2 gap-2 @2xl:grid-cols-4">
        <div className="flex flex-col gap-1">
          <Label className="text-[12px]">Garment</Label>
          <SimpleSelect
            aria-label="Garment type"
            value={garmentTypeOf(spec)}
            disabled={disabled}
            onValueChange={(v) =>
              onChange(
                withGarmentType(spec, v as GarmentType),
                `Garment type: ${GARMENT_TYPE_LABEL[v as GarmentType]}`,
              )
            }
            options={GARMENT_TYPE_OPTIONS}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-[12px]">For</Label>
          <SimpleSelect
            aria-label="Who it is for"
            value={spec.audience}
            disabled={disabled}
            onValueChange={(v) => {
              const audience = v as PatternAudience;
              // A custom chart belongs to one audience: fall back to International for another.
              const sys: SizeSystem = system === 'custom' ? 'intl' : system;
              const sizes = sizesFor(audience, sys);
              const next: PatternSpec = {
                ...spec,
                audience,
                sizeSystem: sys,
                size: sizes.includes(spec.size) ? spec.size : defaultSizeFor(audience, sys),
                body: {},
              };
              delete next.customChart;
              onChange(next, `For: ${AUDIENCE_LABEL[audience]}`);
            }}
            options={Object.entries(AUDIENCE_LABEL).map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-[12px]">Size standard</Label>
          <SimpleSelect
            aria-label="Size standard"
            value={systemValue}
            disabled={disabled}
            onValueChange={setSystem}
            options={systemOptions}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-[12px]">Size</Label>
          <SimpleSelect
            aria-label="Size"
            value={spec.size}
            disabled={disabled}
            onValueChange={(size) =>
              onChange({ ...spec, size, body: {} }, `Size ${sizeLabel({ ...spec, size })}`)
            }
            options={sizesFor(spec.audience, system, spec.customChart ?? null).map((s) => ({
              value: s,
              label: s,
            }))}
          />
        </div>
      </div>
    </div>
  );
}

type StyleField = ReturnType<typeof fieldsFor>[number];

/** The options of a garment, split into the ones it has and the ones it could have. */
export function splitFields(spec: PatternSpec): { used: StyleField[]; unused: StyleField[] } {
  const fields = fieldsFor(spec.family, spec.style);
  const used = (f: StyleField) => isUsed(f, spec.style[f.key] ?? f.fallback);
  return { used: fields.filter(used), unused: fields.filter((f) => !used(f)) };
}

/** Every choice of several yes/no spots as one drop-down ("Hem + neckline"). */
function combinations(options: Record<string, string>): { value: string; label: string }[] {
  const keys = Object.keys(options);
  const out = [{ value: '', label: 'None' }];
  for (let bits = 1; bits < 1 << keys.length; bits++) {
    const on = keys.filter((_, i) => bits & (1 << i));
    out.push({ value: on.join('+'), label: on.map((k) => options[k]).join(' + ') });
  }
  return out.sort((a, b) => a.value.split('+').length - b.value.split('+').length);
}

/** One option as a drop-down. */
function StyleSelect({
  field: f,
  value,
  disabled,
  onPick,
}: {
  field: StyleField;
  value: unknown;
  disabled?: boolean | undefined;
  onPick: (value: unknown, text: string) => void;
}) {
  const common = { 'aria-label': f.label, disabled: !!disabled };
  if (f.kind === 'count')
    return (
      <SimpleSelect
        {...common}
        value={value === null || value === undefined ? 'auto' : String(value)}
        onValueChange={(v) => onPick(v === 'auto' ? null : Number(v), v)}
        options={[
          ...(f.key === 'buttons' || f.auto ? [{ value: 'auto', label: 'Automatic' }] : []),
          ...Array.from(
            { length: Math.floor(((f.max ?? 5) - (f.min ?? 0)) / (f.step ?? 1)) + 1 },
            (_, i) => {
              const n = (f.min ?? 0) + i * (f.step ?? 1);
              return { value: String(n), label: n === 0 ? 'None' : String(n) };
            },
          ),
        ]}
      />
    );
  if (f.kind === 'multi') {
    const all = combinations(f.options ?? {});
    const list = Array.isArray(value) ? (value as string[]) : [];
    const current = Object.keys(f.options ?? {})
      .filter((k) => list.includes(k))
      .join('+');
    return (
      <SimpleSelect
        {...common}
        value={current || 'none'}
        onValueChange={(v) =>
          onPick(
            v === 'none' ? [] : v.split('+'),
            all.find((o) => o.value === (v === 'none' ? '' : v))?.label.toLowerCase() ?? v,
          )
        }
        options={all.map((o) => ({ ...o, value: o.value || 'none' }))}
      />
    );
  }
  if (f.kind === 'boolean')
    return (
      <SimpleSelect
        {...common}
        value={value ? 'yes' : 'no'}
        onValueChange={(v) => onPick(v === 'yes', v)}
        options={[
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ]}
      />
    );
  return (
    <SimpleSelect
      {...common}
      value={String(value ?? f.fallback)}
      onValueChange={(v) => onPick(v, f.options?.[v] ?? v)}
      options={Object.entries(f.options ?? {}).map(([v, label]) => ({ value: v, label }))}
    />
  );
}

/** A labelled drop-down with the "sketch" / "check" marks of the AI reading. */
export function OptionCell({
  label,
  mark,
  children,
}: {
  label: string;
  mark?: { sketch?: boolean | undefined; check?: string | null } | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label className="flex items-center gap-1 text-[12px]">
        <span className="truncate">{label}</span>
        {mark?.sketch ? (
          <span
            className="rounded bg-primary/10 px-1 text-[10px] text-primary"
            title="Read from your sketch"
          >
            sketch
          </span>
        ) : null}
        {mark?.check ? (
          <span
            className="rounded bg-status-needs-review/15 px-1 text-[10px] text-status-needs-review"
            title="The AI was not sure — check this against your design"
            data-testid={`unsure-${mark.check}`}
          >
            check
          </span>
        ) : null}
      </Label>
      {children}
    </div>
  );
}

/** A component of the garment with its options. */
export function OptionCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      className="flex break-inside-avoid flex-col gap-2 rounded-lg border p-3"
      aria-label={title}
      data-testid="option-card"
    >
      <h4 className="text-[12px] font-semibold">{title}</h4>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">{children}</div>
    </section>
  );
}

/**
 * Style options of a garment (owner request 2026-12-22): `used` — what the garment has, as one card per component;
 * `unused` — what it could have ("None", "No"), as plain cells. Picking an option moves it up.
 */
export function StyleForm({
  spec,
  part,
  onChange,
  disabled,
  highlight,
  unsure,
}: {
  spec: PatternSpec;
  part: 'used' | 'unused';
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean | undefined;
  /** Fields the AI read from the sketch (marked). */
  highlight?: ReadonlySet<string>;
  /** Fields the AI guessed (marked "check"). */
  unsure?: ReadonlySet<string>;
}) {
  const fields = splitFields(spec)[part];
  const cell = (f: StyleField) => (
    <OptionCell
      key={f.key}
      label={f.label}
      mark={{ sketch: highlight?.has(f.key), check: unsure?.has(f.key) ? f.key : null }}
    >
      <StyleSelect
        field={f}
        value={spec.style[f.key]}
        disabled={disabled}
        onPick={(v, text) =>
          onChange(
            {
              ...spec,
              style: {
                ...spec.style,
                [f.key]: v,
                ...(f.key === 'length' ? { lengthMm: null } : {}),
                ...(f.key === 'sleeve' ? { sleeveLengthMm: null } : {}),
              },
            },
            `${f.label}: ${text}`,
          )
        }
      />
    </OptionCell>
  );
  if (part === 'unused') return <>{fields.map(cell)}</>;
  return (
    <>
      {COMPONENTS.map((c) => {
        const mine = c.keys.flatMap((k) => fields.filter((f) => f.key === k));
        return mine.length ? (
          <OptionCard key={c.title} title={c.title}>
            {mine.map(cell)}
          </OptionCard>
        ) : null;
      })}
    </>
  );
}

function LengthInput({
  label,
  valueMm,
  placeholderMm,
  unit,
  onCommit,
  onReset,
  disabled,
  edited,
  testId,
}: {
  label: string;
  valueMm: number;
  placeholderMm?: number;
  unit: Unit;
  onCommit: (mm: number) => void;
  onReset?: () => void;
  disabled?: boolean;
  edited?: boolean;
  testId?: string;
}) {
  const [text, setText] = useState(fmt(valueMm, unit));
  useEffect(() => setText(fmt(valueMm, unit)), [valueMm, unit]);
  const commit = () => {
    const mm = parseLength(text, unit);
    if (mm === null) setText(fmt(valueMm, unit));
    else if (Math.abs(mm - valueMm) > 0.4) onCommit(Math.round(mm * 10) / 10);
  };
  return (
    <div className="grid grid-cols-[1fr_88px_20px] items-center gap-2 text-[12px]">
      <span className={cn(edited && 'font-semibold')}>{label}</span>
      <Input
        aria-label={label}
        className="h-7 text-right text-[12px]"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        placeholder={placeholderMm ? fmt(placeholderMm, unit) : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        data-testid={testId}
      />
      {edited && onReset ? (
        <button
          type="button"
          aria-label={`Reset ${label}`}
          title="Back to the size chart"
          onClick={onReset}
          className="text-muted-foreground hover:text-foreground"
        >
          <RotateCcwIcon className="size-3.5" />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

/** Body measurements (size chart + your changes), ease and finished lengths. */
export function MeasurementsForm({
  spec,
  onChange,
  unit,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  unit: Unit;
  disabled?: boolean;
}) {
  const chart = specMeasurements(spec);
  const ctx = resolve(spec);
  const keys = measurementsForSpec(spec);
  const setBody = (key: BodyMeasurementKey, mm: number | null) => {
    const body = { ...spec.body };
    if (mm === null) delete body[key];
    else body[key] = mm;
    onChange(
      { ...spec, body },
      `${BODY_LABELS[key]} ${mm === null ? 'reset' : `${fmt(mm, unit)} ${unit}`}`,
    );
  };
  return (
    <div className="flex flex-col gap-3" data-testid="measurements-form">
      <section className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Body ({unit}) —{' '}
            {spec.customChart?.kind === 'dress_form'
              ? `dress form ${spec.customChart.name}`
              : `size ${sizeLabel(spec)}`}
          </h3>
          <SaveSizeButton spec={spec} disabled={disabled} onUse={onChange} />
        </div>
        {keys.map((key) => (
          <LengthInput
            key={key}
            label={BODY_LABELS[key]}
            valueMm={spec.body[key] ?? chart[key] ?? 0}
            unit={unit}
            disabled={disabled}
            edited={spec.body[key] !== undefined}
            onCommit={(mm) => setBody(key, mm)}
            onReset={() => setBody(key, null)}
            testId={`body-${key}`}
          />
        ))}
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Ease and finish ({unit})
        </h3>
        {(['bust', 'waist', 'hip'] as const)
          .filter((k) => keys.includes(k))
          .map((k) => (
            <LengthInput
              key={k}
              label={`Ease at ${k === 'bust' ? 'bust / chest' : k}`}
              valueMm={ctx.ease[k]}
              unit={unit}
              disabled={disabled}
              edited={spec.ease[k] !== null}
              onCommit={(mm) =>
                onChange({ ...spec, ease: { ...spec.ease, [k]: mm } }, `Ease at ${k}`)
              }
              onReset={() =>
                onChange({ ...spec, ease: { ...spec.ease, [k]: null } }, `Ease at ${k} reset`)
              }
            />
          ))}
        <LengthInput
          label="Seam allowance"
          valueMm={spec.seamAllowanceMm}
          unit={unit}
          disabled={disabled}
          onCommit={(mm) =>
            onChange({ ...spec, seamAllowanceMm: Math.min(50, mm) }, 'Seam allowance')
          }
        />
        <LengthInput
          label="Hem allowance"
          valueMm={spec.hemAllowanceMm}
          unit={unit}
          disabled={disabled}
          onCommit={(mm) =>
            onChange({ ...spec, hemAllowanceMm: Math.min(100, mm) }, 'Hem allowance')
          }
        />
      </section>
    </div>
  );
}

export function ChecksList({ checks, unit }: { checks: readonly SeamCheck[]; unit: Unit }) {
  if (!checks.length)
    return <p className="text-[12px] text-muted-foreground">No seams to compare.</p>;
  return (
    <ul className="flex flex-col gap-1.5" data-testid="seam-checks">
      {checks.map((c) => (
        <li
          key={c.id}
          className="flex items-start gap-2 text-[12px]"
          data-status={c.status}
          title={c.hint}
        >
          {c.status === 'ok' ? (
            <CheckCircle2Icon
              className="mt-0.5 size-3.5 shrink-0 text-status-confirmed"
              aria-label="fits"
            />
          ) : c.status === 'warning' ? (
            <TriangleAlertIcon
              className="mt-0.5 size-3.5 shrink-0 text-status-needs-review"
              aria-label="check"
            />
          ) : (
            <CircleAlertIcon
              className="mt-0.5 size-3.5 shrink-0 text-destructive"
              aria-label="does not fit"
            />
          )}
          <span className="flex-1">
            {c.label}
            <span className="block text-muted-foreground">
              {fmt(c.a, unit)} ↔ {fmt(c.b, unit)} {unit} · difference {c.difference > 0 ? '+' : ''}
              {fmt(c.difference, unit)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function UnitToggle({ unit, onChange }: { unit: Unit; onChange: (u: Unit) => void }) {
  return (
    <div role="group" aria-label="Units" className="flex gap-1 rounded-md border p-0.5">
      {(['cm', 'mm', 'in'] as const).map((u) => (
        <Button
          key={u}
          size="sm"
          variant="ghost"
          aria-pressed={unit === u}
          className={cn('h-6 px-2 text-xs', unit === u && 'bg-accent')}
          onClick={() => onChange(u)}
        >
          {u}
        </Button>
      ))}
    </div>
  );
}
