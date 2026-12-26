'use client';

import type { SizeChart, SizeChartInput } from '@ai-designer/contracts';
import type { BodyMeasurementKey, PatternAudience, SizeSystem } from '@ai-designer/garment-model';
import {
  BODY_LABELS,
  measurementsFor,
  SIZE_SYSTEM_LABELS,
  sizesFor,
} from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CopyIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  PlusIcon,
  RulerIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/shell/page-header';
import { ErrorState, LoadingState } from '@/components/states/states';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { sizeChartsApi } from './api';
import { CustomSizesButton } from './size-table-dialogs';
import { StandardSizes } from './standard-sizes';

const AUDIENCES: { value: PatternAudience; label: string }[] = [
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'girls', label: 'Girls' },
  { value: 'boys', label: 'Boys' },
];
const KEY_MEASUREMENTS: BodyMeasurementKey[] = ['height', 'bust', 'waist', 'hip'];
const STANDARDS: Exclude<SizeSystem, 'custom'>[] = ['intl', 'uk', 'us', 'eu', 'in'];

interface Draft {
  id: string | null;
  name: string;
  audience: PatternAudience;
  /** A size chart, or a dress form (one dummy, one size, ADR-080). */
  kind: 'chart' | 'dress_form';
  notes: string;
  columns: BodyMeasurementKey[];
  sizes: { label: string; body: Partial<Record<BodyMeasurementKey, number>> }[];
}

const columnsOf = (sizes: Draft['sizes']): BodyMeasurementKey[] => {
  const used = new Set(sizes.flatMap((s) => Object.keys(s.body) as BodyMeasurementKey[]));
  return [...KEY_MEASUREMENTS, ...[...used].filter((k) => !KEY_MEASUREMENTS.includes(k))];
};

const fromStandard = (
  audience: PatternAudience,
  system: Exclude<SizeSystem, 'custom'>,
  columns: BodyMeasurementKey[],
): Draft['sizes'] =>
  sizesFor(audience, system).map((label) => {
    const m = measurementsFor(audience, label, system);
    return {
      label,
      body: Object.fromEntries(columns.map((k) => [k, m[k]])) as Draft['sizes'][number]['body'],
    };
  });

const ALL_MEASUREMENTS = Object.keys(BODY_LABELS) as BodyMeasurementKey[];

const blank = (): Draft => ({
  id: null,
  name: '',
  audience: 'women',
  kind: 'chart',
  notes: '',
  columns: KEY_MEASUREMENTS,
  sizes: fromStandard('women', 'intl', KEY_MEASUREMENTS),
});

/** A new dress form: every body measurement, started from the middle standard size. */
const blankForm = (audience: PatternAudience = 'women'): Draft => {
  const sizes = sizesFor(audience, 'intl');
  const label = sizes[Math.floor(sizes.length / 2)] ?? sizes[0]!;
  const m = measurementsFor(audience, label, 'intl');
  return {
    id: null,
    name: '',
    audience,
    kind: 'dress_form',
    notes: '',
    columns: ALL_MEASUREMENTS,
    sizes: [
      {
        label,
        body: Object.fromEntries(
          ALL_MEASUREMENTS.map((k) => [k, m[k]]),
        ) as Draft['sizes'][number]['body'],
      },
    ],
  };
};

/**
 * Body measurements (ADR-067, in the main navigation since ADR-125): the built-in standards to look
 * at and copy, and the organization's own size charts — named sizes with the body
 * measurements that define them. Designs and tech packs pick them like UK, US or EU sizes; a design
 * keeps a copy, so changing a chart later never changes existing designs.
 */
export function SizeChartsPage() {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const key = queryKeys.org(active.id).sizeCharts();
  const charts = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => sizeChartsApi.list(active.id, signal),
  });
  const [draft, setDraftRaw] = useState<Draft | null>(null);
  const [standard, setStandard] = useState<Exclude<SizeSystem, 'custom'> | null>('intl');
  const [audience, setAudience] = useState<PatternAudience>('women');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<SizeChart | null>(null);
  const setDraft = (d: Draft | null) => {
    setDraftRaw(d);
    setStandard(null);
  };
  const canEdit = can('artifact.create');

  const open = (c: SizeChart) =>
    setDraft({
      id: c.id,
      name: c.name,
      audience: c.audience,
      kind: c.kind === 'dress_form' ? 'dress_form' : 'chart',
      notes: c.notes ?? '',
      columns: c.kind === 'dress_form' ? ALL_MEASUREMENTS : columnsOf(c.sizes as Draft['sizes']),
      sizes: c.sizes as Draft['sizes'],
    });

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body: SizeChartInput = {
        name: d.name.trim(),
        audience: d.audience,
        kind: d.kind,
        notes: d.notes.trim() || null,
        sizes: d.sizes.map((s) => ({
          label: s.label.trim(),
          body: Object.fromEntries(
            Object.entries(s.body).filter(
              ([k, v]) => d.columns.includes(k as BodyMeasurementKey) && v && v > 0,
            ),
          ),
        })),
      };
      return d.id
        ? sizeChartsApi.update(active.id, d.id, body)
        : sizeChartsApi.create(active.id, body);
    },
    onSuccess: async (c) => {
      toast.success(`Saved ${c.name}`);
      await queryClient.invalidateQueries({ queryKey: key });
      open(c);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => sizeChartsApi.remove(active.id, id),
    onSuccess: async () => {
      toast.success('Deleted');
      setDeleting(null);
      setDraft(null);
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const inputOf = (c: SizeChart, name: string): SizeChartInput => ({
    name,
    audience: c.audience,
    kind: c.kind,
    notes: c.notes,
    sizes: c.sizes,
  });
  const rename = useMutation({
    mutationFn: ({ chart, name }: { chart: SizeChart; name: string }) =>
      sizeChartsApi.update(active.id, chart.id, inputOf(chart, name)),
    onSuccess: async (c) => {
      setRenaming(null);
      if (draft?.id === c.id) open(c);
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  const duplicate = useMutation({
    mutationFn: (c: SizeChart) => {
      const taken = new Set((charts.data?.items ?? []).map((x) => x.name));
      let name = `${c.name.slice(0, 110)} copy`;
      for (let i = 2; taken.has(name); i++) name = `${c.name.slice(0, 110)} copy ${i}`;
      return sizeChartsApi.create(active.id, inputOf(c, name));
    },
    onSuccess: async (c) => {
      toast.success(`Created ${c.name}`);
      await queryClient.invalidateQueries({ queryKey: key });
      open(c);
    },
  });

  if (charts.isPending) return <LoadingState />;
  if (charts.isError)
    return <ErrorState error={charts.error} onRetry={() => void charts.refetch()} />;
  const items = charts.data.items;

  return (
    <div className="flex flex-col">
      <PageHeader
        title="Body measurements"
        description="All the sizes you can design for: the built-in standards, your own size charts and your dress forms. A design keeps a copy of its sizes, so changes here never alter existing designs."
        actions={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              {/* U4 (ADR-117): a new chart from a standard, every value and size name editable. */}
              <CustomSizesButton className="w-auto" />
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDraft(blankForm())}
                data-testid="new-dress-form"
              >
                <PlusIcon /> New dress form
              </Button>
              <Button size="sm" onClick={() => setDraft(blank())} data-testid="new-size-chart">
                <PlusIcon /> New size chart
              </Button>
            </div>
          ) : null
        }
      />
      <div className="mx-auto grid w-full max-w-6xl gap-6 p-6 lg:grid-cols-[260px_1fr]">
        <nav aria-label="Size charts" className="flex flex-col gap-1" data-testid="size-chart-list">
          {items.length ? (
            items.map((c, i) => (
              <Fragment key={c.id}>
                {i === 0 || items[i - 1]!.kind !== c.kind ? (
                  <h2 className="mt-2 px-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase first:mt-0">
                    {c.kind === 'dress_form' ? 'Dress forms' : 'Your sizes'}
                  </h2>
                ) : null}
                {renaming?.id === c.id ? (
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = renaming.name.trim();
                      if (name && name !== c.name) rename.mutate({ chart: c, name });
                      else setRenaming(null);
                    }}
                  >
                    <Input
                      autoFocus
                      aria-label="New name"
                      value={renaming.name}
                      maxLength={120}
                      onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                      onKeyDown={(e) => (e.key === 'Escape' ? setRenaming(null) : undefined)}
                    />
                    <Button size="sm" type="submit" disabled={rename.isPending}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <div className="group relative">
                    <button
                      type="button"
                      onClick={() => open(c)}
                      className={cn(
                        'flex w-full flex-col rounded-md border py-2 pr-9 pl-3 text-left text-[13px]',
                        draft?.id === c.id ? 'border-primary bg-primary/5' : 'hover:bg-accent',
                      )}
                    >
                      <span className="font-medium">{c.name}</span>
                      <span className="text-[12px] text-muted-foreground">
                        {AUDIENCES.find((a) => a.value === c.audience)?.label} ·{' '}
                        {c.kind === 'dress_form'
                          ? `size ${c.sizes[0]?.label ?? ''}${c.notes ? ` · ${c.notes}` : ''}`
                          : c.sizes.map((s) => s.label).join(', ')}
                      </span>
                    </button>
                    {canEdit ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            className="absolute top-1.5 right-1.5"
                            aria-label={`Actions for ${c.name}`}
                          >
                            <EllipsisVerticalIcon />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => setRenaming({ id: c.id, name: c.name })}
                          >
                            <PencilIcon aria-hidden /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => duplicate.mutate(c)}>
                            <CopyIcon aria-hidden /> Duplicate
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setDeleting(c)}>
                            <Trash2Icon aria-hidden /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                )}
              </Fragment>
            ))
          ) : (
            <p className="text-[13px] text-muted-foreground">
              No sizes of your own yet. Copy a standard below, or create a new chart.
            </p>
          )}
          <h2 className="mt-4 px-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Standards
          </h2>
          {STANDARDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={standard === s}
              onClick={() => {
                setDraftRaw(null);
                setStandard(s);
              }}
              className={cn(
                'rounded-md border px-3 py-2 text-left text-[13px] font-medium',
                standard === s ? 'border-primary bg-primary/5' : 'hover:bg-accent',
              )}
              data-testid={`standard-${s}`}
            >
              {SIZE_SYSTEM_LABELS[s]}
            </button>
          ))}
        </nav>
        {draft ? (
          <ChartEditor
            draft={draft}
            onChange={setDraft}
            canEdit={canEdit}
            saving={save.isPending}
            error={save.error ? toApiError(save.error).message : null}
            onSave={() => save.mutate(draft)}
            onDelete={
              draft.id ? () => setDeleting(items.find((c) => c.id === draft.id) ?? null) : null
            }
          />
        ) : standard ? (
          <StandardSizes
            system={standard}
            audience={audience}
            audiences={AUDIENCES}
            onAudience={setAudience}
            onCopy={
              canEdit
                ? () =>
                    setDraft({
                      ...blank(),
                      name: `${SIZE_SYSTEM_LABELS[standard]} ${audience} copy`,
                      audience,
                      columns: ALL_MEASUREMENTS,
                      sizes: fromStandard(audience, standard, ALL_MEASUREMENTS),
                    })
                : undefined
            }
          />
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-10 text-center text-[13px] text-muted-foreground">
            <RulerIcon className="size-6" aria-hidden />
            Choose a size chart or dress form, or create one — start from a standard and adjust the
            measurements.
          </div>
        )}
      </div>
      {deleting ? (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          confirmLabel="Delete"
          busy={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          It disappears from the size lists. Designs that already use it keep their copy.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function ChartEditor({
  draft,
  onChange,
  canEdit,
  saving,
  error,
  onSave,
  onDelete,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  onSave: () => void;
  onDelete: (() => void) | null;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const setCell = (row: number, k: BodyMeasurementKey, cm: string) => {
    const v = parseFloat(cm.replace(',', '.'));
    set({
      sizes: draft.sizes.map((s, i) =>
        i === row
          ? { ...s, body: { ...s.body, [k]: Number.isFinite(v) ? Math.round(v * 10) : undefined } }
          : s,
      ),
    });
  };
  const extra = (Object.keys(BODY_LABELS) as BodyMeasurementKey[]).filter(
    (k) => !draft.columns.includes(k),
  );
  const form = draft.kind === 'dress_form';
  const only = draft.sizes[0];
  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label={form ? 'Dress form' : 'Size chart'}
      data-testid="size-chart-editor"
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_160px_200px]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="chart-name">Name</Label>
          <Input
            id="chart-name"
            value={draft.name}
            maxLength={120}
            disabled={!canEdit}
            placeholder={form ? 'e.g. Studio form — women 12' : 'e.g. Brand boys 2027'}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="chart-for">For</Label>
          <SimpleSelect
            id="chart-for"
            value={draft.audience}
            disabled={!canEdit}
            onValueChange={(v) => set({ audience: v as PatternAudience })}
            options={AUDIENCES}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="chart-start">Start from</Label>
          {form ? (
            <SimpleSelect
              id="chart-start"
              value=""
              disabled={!canEdit}
              placeholder="A standard size…"
              onValueChange={(v) => {
                const m = measurementsFor(draft.audience, v, 'intl');
                set({
                  sizes: [
                    {
                      label: draft.sizes[0]?.label || v,
                      body: Object.fromEntries(
                        ALL_MEASUREMENTS.map((k) => [k, m[k]]),
                      ) as Draft['sizes'][number]['body'],
                    },
                  ],
                });
              }}
              options={sizesFor(draft.audience, 'intl').map((x) => ({
                value: x,
                label: `${SIZE_SYSTEM_LABELS.intl} ${x}`,
              }))}
            />
          ) : (
            <SimpleSelect
              id="chart-start"
              value=""
              disabled={!canEdit}
              placeholder="A standard…"
              onValueChange={(v) =>
                set({
                  sizes: fromStandard(
                    draft.audience,
                    v as Exclude<SizeSystem, 'custom'>,
                    draft.columns,
                  ),
                })
              }
              options={STANDARDS.map((x) => ({
                value: x,
                label: `${SIZE_SYSTEM_LABELS[x]} ${draft.audience} sizes`,
              }))}
            />
          )}
        </div>
      </div>
      <p className="text-[12px] text-muted-foreground">
        Body measurements in cm. The pattern engine adds ease for the fit. Measurements left empty
        follow the standard body chart, matched on{' '}
        {draft.audience === 'girls' || draft.audience === 'boys' ? 'height' : 'bust / chest'}.
      </p>
      {form && only ? (
        <div className="flex flex-col gap-3" data-testid="dress-form-editor">
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="form-size">Size label</Label>
              <Input
                id="form-size"
                value={only.label}
                maxLength={20}
                disabled={!canEdit}
                onChange={(e) => set({ sizes: [{ ...only, label: e.target.value }] })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="form-notes">Notes</Label>
              <Input
                id="form-notes"
                value={draft.notes}
                maxLength={500}
                disabled={!canEdit}
                placeholder="Make and model, where it is, padding…"
                onChange={(e) => set({ notes: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {ALL_MEASUREMENTS.map((k) => (
              <label key={k} className="flex items-center justify-between gap-2 text-[13px]">
                <span className="min-w-0 truncate text-muted-foreground">{BODY_LABELS[k]}</span>
                <Input
                  aria-label={`${BODY_LABELS[k]} (cm)`}
                  inputMode="decimal"
                  disabled={!canEdit}
                  className="h-7 w-20 shrink-0 tabular-nums"
                  defaultValue={only.body[k] ? (only.body[k]! / 10).toFixed(1) : ''}
                  key={`form-${k}-${only.body[k] ?? ''}-${draft.id ?? 'new'}`}
                  onBlur={(e) => setCell(0, k, e.target.value)}
                />
              </label>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-[13px]" data-testid="size-chart-table">
            <thead className="bg-muted/50 text-[12px] text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">Size</th>
                {draft.columns.map((k) => (
                  <th key={k} className="px-2 py-1.5 text-left font-medium">
                    <span className="flex items-center gap-1">
                      {BODY_LABELS[k]}
                      {canEdit && !KEY_MEASUREMENTS.includes(k) ? (
                        <button
                          type="button"
                          aria-label={`Remove ${BODY_LABELS[k]}`}
                          onClick={() => set({ columns: draft.columns.filter((c) => c !== k) })}
                        >
                          <XIcon className="size-3" />
                        </button>
                      ) : null}
                    </span>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.sizes.map((s, row) => (
                <tr key={row} className="border-t">
                  <td className="px-2 py-1">
                    <Input
                      aria-label={`Size ${row + 1} label`}
                      value={s.label}
                      maxLength={20}
                      disabled={!canEdit}
                      className="h-7 w-20"
                      onChange={(e) =>
                        set({
                          sizes: draft.sizes.map((x, i) =>
                            i === row ? { ...x, label: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </td>
                  {draft.columns.map((k) => (
                    <td key={k} className="px-2 py-1">
                      <Input
                        aria-label={`${s.label} ${BODY_LABELS[k]} (cm)`}
                        inputMode="decimal"
                        disabled={!canEdit}
                        className="h-7 w-20 tabular-nums"
                        defaultValue={s.body[k] ? (s.body[k]! / 10).toFixed(1) : ''}
                        key={`${row}-${k}-${s.body[k] ?? ''}-${draft.id ?? 'new'}`}
                        onBlur={(e) => setCell(row, k, e.target.value)}
                      />
                    </td>
                  ))}
                  <td className="px-2 py-1">
                    {canEdit && draft.sizes.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label={`Remove size ${s.label}`}
                        onClick={() => set({ sizes: draft.sizes.filter((_, i) => i !== row) })}
                      >
                        <Trash2Icon />
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          {form ? null : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => set({ sizes: [...draft.sizes, { label: '', body: {} }] })}
              data-testid="add-size"
            >
              <PlusIcon /> Add size
            </Button>
          )}
          {extra.length && !form ? (
            <div className="w-56">
              <SimpleSelect
                value=""
                placeholder="Add a measurement…"
                onValueChange={(v) => set({ columns: [...draft.columns, v as BodyMeasurementKey] })}
                options={extra.map((k) => ({ value: k, label: BODY_LABELS[k] }))}
              />
            </div>
          ) : null}
          <span className="flex-1" />
          {onDelete ? (
            <Button variant="ghost" size="sm" onClick={onDelete} data-testid="delete-size-chart">
              <Trash2Icon /> Delete
            </Button>
          ) : null}
          <Button
            size="sm"
            onClick={onSave}
            disabled={saving || !draft.name.trim() || draft.sizes.some((s) => !s.label.trim())}
            data-testid="save-size-chart"
          >
            {saving ? 'Saving…' : form ? 'Save dress form' : 'Save chart'}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
