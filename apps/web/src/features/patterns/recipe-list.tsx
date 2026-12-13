'use client';

import type { PatternSpec, RecipeAnchor, RecipeStep } from '@ai-designer/garment-model';
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, Trash2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';

const OP_LABEL: Record<RecipeStep['op'], string> = {
  style_line: 'Style line',
  move_dart: 'Move dart',
  add_fullness: 'Add fullness',
  unfold: 'Unfold',
  reshape: 'Reshape',
  extension: 'Extension',
  add_panel: 'Panel',
  join: 'Join',
};

const human = (s: string) => s.replaceAll('_', ' ');
const anchor = (a: RecipeAnchor) =>
  'seam' in a ? `${human(a.seam)} ${Math.round(a.at * 100)} %` : human(a.landmark);

/** One line saying what a step does. */
export function stepSummary(s: RecipeStep): string {
  const on = human(s.piece.slice(s.piece.lastIndexOf('.') + 1));
  switch (s.op) {
    case 'style_line':
      return `${s.name ?? 'Part'} cut from ${on}: ${anchor(s.from)} → ${anchor(s.to)}`;
    case 'move_dart':
      return `${on}: dart ${typeof s.dart === 'number' ? s.dart + 1 : s.dart} to ${anchor(s.to)}`;
    case 'add_fullness':
      return `${on}: ${s.amountMm} mm at the ${human(s.seam)} (${s.slashes} slashes)`;
    case 'unfold':
      return `${on}: cut whole (left and right can differ)`;
    case 'reshape':
      return `${on}: ${human(s.seam)} through ${s.through.map(anchor).join(', ')}`;
    case 'extension':
      return `${on}: ${human(s.kind)} on the ${human(s.seam)}`;
    case 'add_panel':
      return `${s.name ?? human(s.kind)} on ${on}: ${anchor(s.from)} → ${anchor(s.to)}, ${s.depthMm} mm`;
    case 'join':
      return `${human(s.with)} joined to ${on} (${human(s.withSeam)} → ${human(s.seam)})`;
  }
}

/**
 * The garment's style recipe (G5, ADR-109): steps applied to the drafted pieces in order, on every
 * size. AI steps stay "proposed" until accepted.
 */
export function RecipeList({
  spec,
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
}) {
  const steps = spec.style.recipe ?? [];
  if (!steps.length) return null;
  const set = (next: RecipeStep[], label: string) => {
    const style = { ...spec.style };
    if (next.length) style.recipe = next;
    else delete style.recipe;
    onChange({ ...spec, style }, label);
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    next.splice(i + d, 0, s!);
    set(next, `Recipe: move ${OP_LABEL[s!.op].toLowerCase()}`);
  };
  return (
    <section className="flex flex-col gap-1.5" data-testid="recipe-list">
      <h4 className="text-[12px] font-semibold">Recipe</h4>
      <ol className="flex flex-col gap-1">
        {steps.map((s, i) => (
          <li
            key={s.id}
            className="flex items-start gap-1.5 rounded-md border px-2 py-1 text-[12px]"
            data-testid={`recipe-step-${s.id}`}
          >
            <span className="text-muted-foreground">{i + 1}.</span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">
                {OP_LABEL[s.op]}
                {s.status === 'proposed' ? (
                  <span className="ml-1 rounded bg-status-needs-review/15 px-1 text-[10px] text-status-needs-review">
                    {s.source === 'ai' ? 'AI proposed' : 'proposed'}
                  </span>
                ) : null}
              </span>
              <span className="text-muted-foreground">{s.note ?? stepSummary(s)}</span>
            </div>
            {s.status === 'proposed' ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Accept step ${i + 1}`}
                disabled={disabled}
                onClick={() =>
                  set(
                    steps.map((x, j) => (j === i ? { ...x, status: 'accepted' as const } : x)),
                    `Recipe: accept ${OP_LABEL[s.op].toLowerCase()}`,
                  )
                }
              >
                <CheckIcon />
              </Button>
            ) : null}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Move step ${i + 1} up`}
              disabled={disabled || i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Move step ${i + 1} down`}
              disabled={disabled || i === steps.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDownIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Remove step ${i + 1}`}
              disabled={disabled}
              onClick={() =>
                set(
                  steps.filter((_, j) => j !== i),
                  `Recipe: remove ${OP_LABEL[s.op].toLowerCase()}`,
                )
              }
            >
              <Trash2Icon />
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
