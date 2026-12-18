'use client';

import type { SizeChart } from '@ai-designer/contracts';
import type { PatternAudience, PatternSpec, SizeSystem } from '@ai-designer/garment-model';
import { BodyMeasurementKeys } from '@ai-designer/garment-model';
import { BODY_LABELS, SIZE_SYSTEM_LABELS } from '@ai-designer/pattern-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, TableIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { sizeChartsApi } from './api';
import {
  addSize,
  cmToMm,
  mmToCm,
  rowsOf,
  type SizeColumn,
  standardTable,
  tableProblems,
} from './size-table';

/**
 * Owner request U4 (ADR-117): "See all sizes" — a table of every size of the design's standard to
 * compare; "Create custom sizes" — a new chart started from a standard, every value and size name
 * editable, saved with its own id (the standard is never changed).
 */

const AUDIENCES: { value: PatternAudience; label: string }[] = [
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'girls', label: 'Girls' },
  { value: 'boys', label: 'Boys' },
];
const STANDARDS: Exclude<SizeSystem, 'custom'>[] = ['intl', 'uk', 'us', 'eu', 'in'];

const standardName = (spec: PatternSpec) =>
  spec.sizeSystem === 'custom'
    ? (spec.customChart?.name ?? 'Custom sizes')
    : SIZE_SYSTEM_LABELS[spec.sizeSystem ?? 'intl'];

/** "See all sizes": the design's standard as a table; tick the sizes to compare. */
export function SizeTableButton({ spec }: { spec: PatternSpec }) {
  const [open, setOpen] = useState(false);
  const system = spec.sizeSystem ?? 'intl';
  const table = useMemo(
    () => standardTable(spec.audience, system, spec.customChart ?? null),
    [spec.audience, system, spec.customChart],
  );
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const shown = picked ? table.filter((c) => picked.has(c.label)) : table;
  const rows = rowsOf(table);
  const toggle = (label: string) =>
    setPicked((cur) => {
      const next = new Set(cur ?? table.map((c) => c.label));
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  return (
    <>
      <Button
        size="sm"
        className="w-full"
        onClick={() => setOpen(true)}
        data-testid="see-all-sizes"
      >
        <TableIcon /> See all sizes
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[min(96vw,1100px)]" data-testid="size-table-dialog">
          <DialogHeader>
            <DialogTitle>
              {standardName(spec)} sizes · {AUDIENCES.find((a) => a.value === spec.audience)?.label}
            </DialogTitle>
            <DialogDescription>
              Body measurements in centimetres. Tick the sizes you want to compare; the design’s
              size ({spec.size}) is marked.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sizes to compare">
            <button
              type="button"
              aria-pressed={!picked}
              onClick={() => setPicked(null)}
              className={cn('h-7 rounded-md px-2.5 text-[12px]', choice(!picked))}
              data-testid="size-table-all"
            >
              All sizes
            </button>
            {table.map((c) => {
              const on = !picked || picked.has(c.label);
              return (
                <button
                  key={c.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(c.label)}
                  className={cn('h-7 rounded-md px-2.5 text-[12px]', choice(on))}
                  data-testid={`size-table-pick-${c.label}`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          <div className="max-h-[60vh] min-w-0 overflow-auto rounded-md border">
            <table className="w-full text-[12px]" data-testid="size-table">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="px-2 py-1.5 text-left font-semibold">Measurement</th>
                  {shown.map((c) => (
                    <th
                      key={c.label}
                      className={cn(
                        'px-2 py-1.5 text-right font-semibold',
                        c.label === spec.size && 'bg-primary text-primary-foreground',
                      )}
                    >
                      {c.label}
                      {c.label === spec.size ? ' (design)' : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((k) => (
                  <tr key={k} className="border-t">
                    <td className="px-2 py-1">{BODY_LABELS[k]}</td>
                    {shown.map((c) => (
                      <td
                        key={c.label}
                        className={cn(
                          'px-2 py-1 text-right tabular-nums',
                          c.label === spec.size && 'bg-primary/10 font-medium',
                        )}
                      >
                        {mmToCm(c.body[k]) || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length ? (
              <p className="p-3 text-[12px] text-muted-foreground">Tick at least one size.</p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

type Step = 'start' | 'edit';

/**
 * "Create custom sizes": choose who it is for and the standard to start from, change any value or
 * size name (add or remove sizes), name it and save. With `spec` + `onUse` the design can switch
 * to it at once.
 */
export function CustomSizesButton({
  spec,
  onUse,
  disabled,
  className,
  onSaved,
}: {
  spec?: PatternSpec;
  onUse?: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
  className?: string;
  /** V7: the new chart, e.g. to pick it as the size of a new design. */
  onSaved?: (chart: SizeChart) => void;
}) {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('start');
  const [audience, setAudience] = useState<PatternAudience>(spec?.audience ?? 'women');
  const [base, setBase] = useState<Exclude<SizeSystem, 'custom'>>(
    spec && spec.sizeSystem && spec.sizeSystem !== 'custom' ? spec.sizeSystem : 'intl',
  );
  const [columns, setColumns] = useState<SizeColumn[]>([]);
  const [name, setName] = useState('');
  const [use, setUse] = useState(true);
  const rows = BodyMeasurementKeys.filter(
    (k) => rowsOf(columns).includes(k) || ['bust', 'waist', 'hip', 'height'].includes(k),
  );
  const problems = tableProblems(name, columns);

  const start = () => {
    setColumns(standardTable(audience, base));
    setName(`My ${SIZE_SYSTEM_LABELS[base]} sizes`);
    setStep('edit');
  };
  const setCell = (i: number, k: (typeof rows)[number], text: string) =>
    setColumns((cur) =>
      cur.map((c, j) => {
        if (j !== i) return c;
        const body = { ...c.body };
        const mm = cmToMm(text);
        if (mm === undefined) delete body[k];
        else body[k] = mm;
        return { ...c, body };
      }),
    );

  const save = useMutation({
    mutationFn: (): Promise<SizeChart> =>
      sizeChartsApi.create(active.id, {
        name: name.trim(),
        audience,
        kind: 'chart',
        notes: `Started from ${SIZE_SYSTEM_LABELS[base]}`,
        sizes: columns.map((c) => ({ label: c.label.trim(), body: c.body })),
      }),
    onSuccess: async (chart) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.org(active.id).sizeCharts() });
      toast.success(`Saved “${chart.name}”`);
      onSaved?.(chart);
      if (spec && onUse && use && chart.audience === spec.audience) {
        const labels = chart.sizes.map((s) => s.label);
        const size = labels.includes(spec.size)
          ? spec.size
          : (labels[Math.floor((labels.length - 1) / 2)] ?? labels[0]!);
        onUse(
          {
            ...spec,
            sizeSystem: 'custom',
            size,
            body: {},
            customChart: {
              id: chart.id,
              name: chart.name,
              audience: chart.audience,
              sizes: chart.sizes.map((s) => ({ label: s.label, body: s.body })),
            },
          },
          `Sizes: ${chart.name} ${size}`,
        );
      }
      setOpen(false);
      setStep('start');
    },
  });

  return (
    <>
      <Button
        size="sm"
        className={cn('w-full', className)}
        disabled={disabled || !can('artifact.create')}
        onClick={() => {
          setStep('start');
          setOpen(true);
        }}
        data-testid="create-custom-sizes"
      >
        <PlusIcon /> Create custom sizes
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[min(96vw,1200px)]" data-testid="custom-sizes-dialog">
          <DialogHeader>
            <DialogTitle>Create custom sizes</DialogTitle>
            <DialogDescription>
              {step === 'start'
                ? 'Step 1 of 2 — choose who the sizes are for and the standard to start from. The standard itself is never changed.'
                : 'Step 2 of 2 — change any value (centimetres) or size name, add or remove sizes, then name your chart and save it.'}
            </DialogDescription>
          </DialogHeader>
          {step === 'start' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label>For</Label>
                <SimpleSelect
                  aria-label="Who the sizes are for"
                  value={audience}
                  onValueChange={(v) => setAudience(v as PatternAudience)}
                  options={AUDIENCES}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Start from</Label>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Standard">
                  {STANDARDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={base === s}
                      onClick={() => setBase(s)}
                      className={cn('h-8 rounded-md px-3 text-[12px]', choice(base === s))}
                      data-testid={`custom-start-${s}`}
                    >
                      {SIZE_SYSTEM_LABELS[s]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="custom-name">Name of your size chart</Label>
                  <Input
                    id="custom-name"
                    value={name}
                    maxLength={120}
                    onChange={(e) => setName(e.target.value)}
                    data-testid="custom-name"
                  />
                </div>
                <Button
                  size="sm"
                  onClick={() => setColumns((c) => addSize(c))}
                  disabled={columns.length >= 40}
                  data-testid="custom-add-size"
                >
                  <PlusIcon /> Add a size
                </Button>
              </div>
              <div className="max-h-[55vh] min-w-0 overflow-auto rounded-md border">
                <table className="text-[12px]" data-testid="custom-table">
                  <thead className="sticky top-0 z-10 bg-muted">
                    <tr>
                      <th className="sticky left-0 bg-muted px-2 py-1.5 text-left font-semibold">
                        Size name
                      </th>
                      {columns.map((c, i) => (
                        <th key={i} className="px-1 py-1">
                          <div className="flex items-center gap-1">
                            <Input
                              aria-label={`Name of size ${i + 1}`}
                              value={c.label}
                              maxLength={20}
                              className="h-7 w-20 text-center text-[12px] font-semibold"
                              onChange={(e) =>
                                setColumns((cur) =>
                                  cur.map((x, j) =>
                                    j === i ? { ...x, label: e.target.value } : x,
                                  ),
                                )
                              }
                              data-testid={`custom-label-${i}`}
                            />
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Remove size ${c.label}`}
                              title={`Remove ${c.label}`}
                              disabled={columns.length <= 1}
                              onClick={() => setColumns((cur) => cur.filter((_, j) => j !== i))}
                            >
                              <Trash2Icon />
                            </Button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((k) => (
                      <tr key={k} className="border-t">
                        <td className="sticky left-0 bg-background px-2 py-1 whitespace-nowrap">
                          {BODY_LABELS[k]}
                        </td>
                        {columns.map((c, i) => (
                          <td key={i} className="px-1 py-0.5">
                            <Input
                              aria-label={`${BODY_LABELS[k]}, ${c.label}`}
                              inputMode="decimal"
                              defaultValue={mmToCm(c.body[k])}
                              key={`${i}-${k}-${c.body[k] ?? ''}`}
                              onBlur={(e) => setCell(i, k, e.target.value)}
                              className="h-7 w-[6.5rem] text-right text-[12px] tabular-nums"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {spec && onUse ? (
                <label className="flex items-center gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    checked={use}
                    onChange={(e) => setUse(e.target.checked)}
                    disabled={audience !== spec.audience}
                  />
                  Use it for this design now
                  {audience !== spec.audience ? ' (only for the same wearer)' : ''}
                </label>
              ) : null}
              {problems.length ? (
                <ul className="text-[12px] text-destructive" data-testid="custom-problems">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
              {save.error ? (
                <p className="text-[12px] text-destructive">{toApiError(save.error).message}</p>
              ) : null}
            </div>
          )}
          <DialogFooter>
            {step === 'edit' ? (
              <Button size="sm" onClick={() => setStep('start')}>
                Back
              </Button>
            ) : null}
            {step === 'start' ? (
              <Button size="sm" onClick={start} data-testid="custom-next">
                Next: edit the sizes
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={problems.length > 0 || save.isPending}
                onClick={() => save.mutate()}
                data-testid="custom-save"
              >
                {save.isPending ? 'Saving…' : 'Save my sizes'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
