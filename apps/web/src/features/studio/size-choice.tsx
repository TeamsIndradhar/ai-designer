'use client';

import type { SizeChart } from '@ai-designer/contracts';
import type {
  CustomSizeChart,
  PatternAudience,
  PatternSpec,
  SizeSystem,
} from '@ai-designer/garment-model';
import { SIZE_SYSTEM_LABELS, sizesFor } from '@ai-designer/pattern-model';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { sizeChartsApi } from '@/features/sizes/api';
import { CustomSizesButton, SizeTableButton } from '@/features/sizes/size-table-dialogs';
import { queryKeys } from '@/lib/query/keys';
import { choice as choiceClass } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

/**
 * Size first (owner request V7, ADR-120): a new design starts by choosing who it is for and the
 * size — a standard (International, UK, US, EU, Indian) or one of the organisation's custom charts
 * (reuse, or create one). The choice is remembered for the next design and applied when the new
 * design first opens, whichever way it was started (sketch, blocks, library, wizard).
 */
export interface SizeChoice {
  audience: PatternAudience;
  sizeSystem: SizeSystem;
  size: string;
  customChart: CustomSizeChart | null;
}

const DEFAULT: SizeChoice = { audience: 'women', sizeSystem: 'intl', size: 'M', customChart: null };

/** The last choice (reused for the next design). */
export const useSizeChoice = create<{ choice: SizeChoice; set: (c: SizeChoice) => void }>()(
  persist((set) => ({ choice: DEFAULT, set: (choice) => set({ choice }) }), {
    name: 'aid.size-choice',
    storage: createJSONStorage(() => localStorage),
  }),
);

/**
 * Whether the wearer was chosen in step 1 of the design being started, or is only what the step shows
 * from last time (ADR-132): a prompt that names nobody follows a choice, not a leftover.
 */
export const useStepWearer = create<{ chosen: boolean; setChosen: (v: boolean) => void }>()(
  (set) => ({ chosen: false, setChosen: (chosen) => set({ chosen }) }),
);

/** "UK 12" / "My house sizes M". */
export function sizeChoiceLabel(c: SizeChoice): string {
  const std =
    c.sizeSystem === 'custom'
      ? (c.customChart?.name ?? 'Custom')
      : SIZE_SYSTEM_LABELS[c.sizeSystem];
  return `${std} ${c.size}`;
}

/** The spec with the chosen size (only for the same wearer: a child's chart never fits a man). */
export function withSizeChoice<T extends Pick<PatternSpec, 'audience'>>(spec: T, c: SizeChoice): T {
  if (spec.audience !== c.audience) return spec;
  return {
    ...spec,
    sizeSystem: c.sizeSystem,
    size: c.size,
    body: {},
    ...(c.sizeSystem === 'custom' && c.customChart ? { customChart: c.customChart } : {}),
  };
}

/** Pending choice for a project's next new design (session only), applied once in the editor. */
const PENDING = (projectId: string) => `aid.pending-size.${projectId}`;

export function rememberPendingSize(projectId: string, c: SizeChoice) {
  try {
    sessionStorage.setItem(PENDING(projectId), JSON.stringify({ at: Date.now(), choice: c }));
  } catch {
    // Storage unavailable: the design keeps the size of its start.
  }
}

/** The pending choice when the design was created after it was made (then it is used up). */
export function takePendingSize(projectId: string, designCreatedAt: string): SizeChoice | null {
  try {
    const raw = sessionStorage.getItem(PENDING(projectId));
    if (!raw) return null;
    const { at, choice } = JSON.parse(raw) as { at: number; choice: SizeChoice };
    if (new Date(designCreatedAt).getTime() < at - 5_000) return null;
    sessionStorage.removeItem(PENDING(projectId));
    return choice;
  } catch {
    return null;
  }
}

const AUDIENCES: { value: PatternAudience; label: string }[] = [
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'girls', label: 'Girls' },
  { value: 'boys', label: 'Boys' },
];
const STANDARDS: Exclude<SizeSystem, 'custom'>[] = ['intl', 'uk', 'us', 'eu', 'in'];

const asCustom = (c: SizeChart): CustomSizeChart => ({
  id: c.id,
  name: c.name,
  audience: c.audience,
  sizes: c.sizes.map((s) => ({ label: s.label, body: s.body })),
});

/** Step 1 of a new design: who it is for and the size. */
export function SizeStep({ projectId }: { projectId: string }) {
  const { active } = useOrganization();
  const { choice, set } = useSizeChoice();
  const setWearerChosen = useStepWearer((s) => s.setChosen);
  useEffect(() => setWearerChosen(false), [projectId, setWearerChosen]);
  const charts = useQuery({
    queryKey: queryKeys.org(active.id).sizeCharts(),
    queryFn: ({ signal }) => sizeChartsApi.list(active.id, signal),
  });
  const mine = (charts.data?.items ?? []).filter(
    (c) => c.audience === choice.audience && c.kind !== 'dress_form' && c.sizes.length,
  );
  const sizes = sizesFor(choice.audience, choice.sizeSystem, choice.customChart);
  // Keep the pending choice in step with what is on screen.
  useEffect(() => rememberPendingSize(projectId, choice), [projectId, choice]);
  const pick = (patch: Partial<SizeChoice>) => {
    const next = { ...choice, ...patch };
    const list = sizesFor(next.audience, next.sizeSystem, next.customChart);
    if (!list.includes(next.size)) next.size = list[Math.floor((list.length - 1) / 2)] ?? list[0]!;
    set(next);
  };
  const specLike = {
    audience: choice.audience,
    sizeSystem: choice.sizeSystem,
    size: choice.size,
    customChart: choice.customChart,
  } as PatternSpec;
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border p-4"
      aria-label="Body measurement"
      data-testid="size-step"
    >
      <div>
        <h2 className="text-sm font-semibold">Step 1 — Body measurement</h2>
        <p className="text-[12px] text-muted-foreground">
          Who the garment is for and the size the patterns are drafted in. See and organize all your
          sizes in{' '}
          <Link href="/body-measurements" className="underline underline-offset-2">
            Body measurements
          </Link>
          .
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="For">
        <span className="w-20 text-[12px] font-medium">For</span>
        {AUDIENCES.map((a) => (
          <button
            key={a.value}
            type="button"
            aria-pressed={choice.audience === a.value}
            onClick={() => {
              setWearerChosen(true);
              pick({
                audience: a.value,
                ...(choice.sizeSystem === 'custom'
                  ? { sizeSystem: 'intl', customChart: null }
                  : {}),
              });
            }}
            className={cn(
              'h-8 rounded-md px-3 text-[12px]',
              choiceClass(choice.audience === a.value),
            )}
            data-testid={`size-step-for-${a.value}`}
          >
            {a.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Standard">
        <span className="w-20 text-[12px] font-medium">Standard</span>
        {STANDARDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={choice.sizeSystem === s}
            onClick={() => pick({ sizeSystem: s, customChart: null })}
            className={cn('h-8 rounded-md px-3 text-[12px]', choiceClass(choice.sizeSystem === s))}
            data-testid={`size-step-std-${s}`}
          >
            {SIZE_SYSTEM_LABELS[s]}
          </button>
        ))}
        {mine.map((c) => {
          const on = choice.sizeSystem === 'custom' && choice.customChart?.id === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => pick({ sizeSystem: 'custom', customChart: asCustom(c) })}
              className={cn('h-8 rounded-md px-3 text-[12px]', choiceClass(on))}
              title="Your organisation's size chart"
              data-testid={`size-step-chart-${c.id}`}
            >
              {c.name}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-20 text-[12px] font-medium">Size</span>
        <div className="w-36">
          <SimpleSelect
            aria-label="Size"
            value={choice.size}
            onValueChange={(v) => pick({ size: v })}
            options={sizes.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <div className="w-40">
          <SizeTableButton spec={specLike} />
        </div>
        <div className="w-48">
          <CustomSizesButton
            onSaved={(chart) =>
              chart.audience === choice.audience
                ? pick({ sizeSystem: 'custom', customChart: asCustom(chart) })
                : undefined
            }
          />
        </div>
      </div>
      <p className="text-[12px]" data-testid="size-step-summary">
        Patterns will be drafted for{' '}
        <strong>
          {AUDIENCES.find((a) => a.value === choice.audience)?.label.toLowerCase()},{' '}
          {sizeChoiceLabel(choice)}
        </strong>
        .
      </p>
    </section>
  );
}
