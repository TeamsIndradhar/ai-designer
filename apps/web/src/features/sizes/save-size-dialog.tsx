'use client';

import type { SizeChart, SizeChartInput } from '@ai-designer/contracts';
import type { BodyMeasurementKey, PatternSpec } from '@ai-designer/garment-model';
import { measurementsForSpec, sizeLabel, specMeasurements } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SaveIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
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
import { cn } from '@/lib/utils';

import { sizeChartsApi } from './api';

/**
 * Save the measurements on screen for reuse (ADR-080): as a dress form (the organization's own
 * dummy), as a new size chart, or as a size added to one of its charts. The design can switch to
 * it straight away, so the patterns are drafted on that body from now on.
 */

type Mode = 'dress_form' | 'chart' | 'add';

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'dress_form', label: 'New dress form', hint: 'A dummy you fit on — one size.' },
  { value: 'chart', label: 'New size chart', hint: 'Starts with this size; add more later.' },
  { value: 'add', label: 'Add to a size chart', hint: 'A new size in one of your charts.' },
];

/** The design's body as saved measurements (mm, rounded): the chart plus the designer's changes. */
export function bodyOf(spec: PatternSpec): Partial<Record<BodyMeasurementKey, number>> {
  const chart = specMeasurements(spec);
  return Object.fromEntries(
    measurementsForSpec(spec)
      .map((k) => [k, Math.round(spec.body[k] ?? chart[k] ?? 0)] as const)
      .filter(([, v]) => v > 0),
  );
}

export function SaveSizeButton({
  spec,
  disabled,
  onUse,
}: {
  spec: PatternSpec;
  disabled?: boolean;
  /** Switch the design to the saved size (its chart copied into the spec). */
  onUse: (next: PatternSpec, label: string) => void;
}) {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const key = queryKeys.org(active.id).sizeCharts();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('dress_form');
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [chartId, setChartId] = useState('');
  const [use, setUse] = useState(true);
  const charts = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => sizeChartsApi.list(active.id, signal),
    enabled: open,
  });
  const mine = (charts.data?.items ?? []).filter(
    (c) => c.audience === spec.audience && c.kind !== 'dress_form',
  );
  const target = mine.find((c) => c.id === chartId) ?? null;
  const sizeName = label.trim() || (mode === 'dress_form' ? name.trim() : sizeLabel(spec));

  const save = useMutation({
    mutationFn: async (): Promise<{ chart: SizeChart; size: string }> => {
      const size = { label: sizeName.slice(0, 20), body: bodyOf(spec) };
      if (mode === 'add') {
        if (!target) throw new Error('Choose a size chart');
        const body: SizeChartInput = {
          name: target.name,
          audience: target.audience,
          kind: 'chart',
          notes: target.notes ?? null,
          sizes: [...target.sizes.filter((s) => s.label !== size.label), size],
        };
        return { chart: await sizeChartsApi.update(active.id, target.id, body), size: size.label };
      }
      const chart = await sizeChartsApi.create(active.id, {
        name: name.trim(),
        audience: spec.audience,
        kind: mode,
        notes: notes.trim() || null,
        sizes: [size],
      });
      return { chart, size: size.label };
    },
    onSuccess: async ({ chart, size }) => {
      await queryClient.invalidateQueries({ queryKey: key });
      toast.success(
        mode === 'dress_form'
          ? `Saved dress form “${chart.name}”`
          : `Saved size ${size} in ${chart.name}`,
      );
      if (use) {
        const next: PatternSpec = {
          ...spec,
          sizeSystem: 'custom',
          size,
          body: {},
          customChart: {
            id: chart.id,
            name: chart.name,
            audience: chart.audience,
            ...(chart.kind === 'dress_form' ? { kind: 'dress_form' as const } : {}),
            sizes: chart.sizes.map((s) => ({ label: s.label, body: s.body })),
          },
        };
        onUse(next, `Sizes: ${chart.name} ${size}`);
      }
      setOpen(false);
    },
  });

  const manage = (
    <Link
      href="/body-measurements"
      target="_blank"
      className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
      data-testid="manage-sizes"
    >
      Size charts & dress forms
    </Link>
  );
  if (!can('artifact.create')) return manage;
  const ready = mode === 'add' ? !!target && !!sizeName : !!name.trim();
  return (
    <div className="flex items-center gap-2">
      {manage}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-6 gap-1 px-2 text-[11px]"
        disabled={disabled}
        onClick={() => {
          save.reset();
          setOpen(true);
        }}
        data-testid="save-size-open"
      >
        <SaveIcon className="size-3" /> Save as…
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="save-size">
          <DialogHeader>
            <DialogTitle>Save these measurements</DialogTitle>
            <DialogDescription>
              Keep this body ({spec.audience}, size {sizeLabel(spec)} with your changes) to reuse it
              in other designs — as your own dress form or as a size in your size charts.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2" role="radiogroup" aria-label="Save as">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={mode === m.value}
                onClick={() => setMode(m.value)}
                className={cn(
                  'flex flex-col items-start rounded-md border px-3 py-2 text-left text-[13px]',
                  mode === m.value ? 'border-primary bg-primary/5' : 'hover:bg-accent',
                )}
                data-testid={`save-size-mode-${m.value}`}
              >
                <span className="font-medium">{m.label}</span>
                <span className="text-[12px] text-muted-foreground">{m.hint}</span>
              </button>
            ))}
          </div>
          {mode === 'add' ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="save-size-chart">Size chart</Label>
              <SimpleSelect
                id="save-size-chart"
                value={chartId}
                placeholder={mine.length ? 'Choose…' : `No ${spec.audience} size charts yet`}
                onValueChange={setChartId}
                options={mine.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="save-size-name">Name</Label>
              <Input
                id="save-size-name"
                value={name}
                maxLength={120}
                placeholder={
                  mode === 'dress_form' ? 'e.g. Studio form — women 12' : 'e.g. Brand women 2027'
                }
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="save-size-label">Size label</Label>
              <Input
                id="save-size-label"
                value={label}
                maxLength={20}
                placeholder={mode === 'dress_form' ? 'e.g. 12' : sizeLabel(spec)}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            {mode === 'dress_form' ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="save-size-notes">Notes</Label>
                <Input
                  id="save-size-notes"
                  value={notes}
                  maxLength={500}
                  placeholder="Make, where it is…"
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            ) : null}
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={use}
              onChange={(e) => setUse(e.target.checked)}
              data-testid="save-size-use"
            />
            Use it for this design now
          </label>
          {save.isError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {toApiError(save.error).message}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => save.mutate()}
              disabled={!ready || save.isPending}
              data-testid="save-size-go"
            >
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
