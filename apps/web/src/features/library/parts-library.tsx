'use client';

import type { PatternAudience, PatternSpec } from '@ai-designer/garment-model';
import {
  draftPattern,
  effectsLabel,
  libraryParts,
  type PartInfo,
  partEffects,
  partPreview,
  partStyles,
  sizesFor,
} from '@ai-designer/pattern-model';
import { CheckIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { Thumb } from '@/features/patterns/cad/part-library';
import { BLOCKS, blockSpec } from '@/features/studio/block-start';
import { cn } from '@/lib/utils';

/**
 * Library (ADR-077): the garment part library — every part of a garment (collar, front, back,
 * sleeve, cuffs, pockets, legs, waistband…) and the styles it comes in, drawn by the drafting
 * engine (no AI, no stored pictures). Each style shows what else it changes in the garment. The
 * same library opens inside the pattern editor (Library tab, and a click on a piece).
 */
export function PartsLibraryPage() {
  const [block, setBlock] = useState('shirt');
  const [audience, setAudience] = useState<PatternAudience>('women');
  const spec = useMemo<PatternSpec | null>(() => {
    const sizes = sizesFor(audience);
    const size = sizes[Math.floor(sizes.length / 2)] ?? sizes[0]!;
    try {
      return draftPattern(blockSpec([block], audience, size)).spec;
    } catch {
      return null;
    }
  }, [block, audience]);
  const parts = useMemo(() => (spec ? libraryParts(spec) : []), [spec]);
  return (
    <div className="flex flex-col">
      <PageHeader
        title="Library"
        description="Garment parts and the styles they come in — collars, sleeves, cuffs, pockets, fronts, legs… Drawn from the pattern engine; pick them in the pattern editor (Library tab, or click a piece)."
      />
      <div className="flex flex-col gap-4 p-6" data-testid="parts-library">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Garment">
            {BLOCKS.map((b) => (
              <button
                key={b.key}
                type="button"
                aria-pressed={b.key === block}
                onClick={() => setBlock(b.key)}
                className={cn(
                  'rounded-full border px-3 py-1 text-sm',
                  b.key === block ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
                data-testid={`library-garment-${b.key}`}
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex w-40 flex-col gap-1">
            <Label htmlFor="library-for">For</Label>
            <SimpleSelect
              id="library-for"
              value={audience}
              onValueChange={(v) => setAudience(v as PatternAudience)}
              options={[
                { value: 'women', label: 'Women' },
                { value: 'men', label: 'Men' },
                { value: 'girls', label: 'Girls' },
                { value: 'boys', label: 'Boys' },
              ]}
            />
          </div>
        </div>
        {spec ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {parts.map((p) => (
              <PartCard key={p.id} spec={spec} part={p} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PartCard({ spec, part }: { spec: PatternSpec; part: PartInfo }) {
  const groups = useMemo(() => partStyles(spec, part), [spec, part]);
  const [g, setG] = useState(0);
  const group = groups[g] ?? groups[0]!;
  return (
    <section
      className="flex flex-col gap-2 rounded-lg border p-3"
      aria-label={part.title}
      data-testid={`catalogue-part-${part.id}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{part.title}</h2>
        {groups.length > 1 ? (
          <div className="flex flex-wrap gap-1" role="tablist">
            {groups.map((x, i) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={x.key === group.key}
                onClick={() => setG(i)}
                className={cn(
                  'rounded px-2 py-0.5 text-xs',
                  x.key === group.key ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
              >
                {x.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {group.options.map((o) => (
          <Style
            key={String(o.value)}
            spec={spec}
            part={part}
            groupKey={group.key}
            value={o.value}
            label={o.label}
            standard={o.value === group.current}
          />
        ))}
      </div>
    </section>
  );
}

function Style({
  spec,
  part,
  groupKey,
  value,
  label,
  standard,
}: {
  spec: PatternSpec;
  part: PartInfo;
  groupKey: string;
  value: string | boolean | number;
  label: string;
  standard: boolean;
}) {
  const outlines = useMemo(
    () => partPreview(spec, part, groupKey, value),
    [spec, part, groupKey, value],
  );
  const effects = useMemo(
    () => (standard ? [] : partEffects(spec, part, groupKey, value)),
    [spec, part, groupKey, value, standard],
  );
  const note = effects === null ? 'Not available for this garment' : effectsLabel(effects);
  return (
    <figure
      className={cn(
        'flex flex-col gap-1 rounded-md border p-1.5',
        standard && 'border-violet-500 bg-violet-50 dark:bg-violet-950/40',
        effects === null && 'opacity-40',
      )}
      title={note || undefined}
      data-testid="catalogue-option"
    >
      <Thumb outlines={outlines} />
      <figcaption className="flex items-center gap-1 text-xs font-medium">
        {standard ? <CheckIcon className="size-3 text-violet-600" aria-hidden /> : null}
        {label}
      </figcaption>
      {note ? (
        <span className="line-clamp-2 text-[10px] leading-tight text-amber-700 dark:text-amber-400">
          {note}
        </span>
      ) : null}
    </figure>
  );
}
