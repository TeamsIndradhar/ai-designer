'use client';

import { chosenSizes } from '@ai-designer/design-ai';
import type { MaterialChoice } from '@ai-designer/garment-model';
import { LockIcon } from 'lucide-react';

import { LOCKED_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

type Choice = Pick<MaterialChoice, 'techpackSizes' | 'production'>;

/** The sizes the order and the costing count: the chosen ones, or all while none are chosen. */
export const sizesInUse = (choice: Choice, all: readonly string[], base: string): string[] =>
  choice.techpackSizes ? chosenSizes(choice, all, base) : [...all];

/**
 * The sizes of the tech pack (ADR-129). The same choice decides what the production order and the
 * product costing show and count, so all three always agree.
 */
export function SizesPicker({
  choice,
  all,
  base,
  onChange,
  disabled,
}: {
  choice: Choice;
  all: readonly string[];
  base: string;
  onChange: (techpackSizes: string[]) => void;
  disabled?: boolean | undefined;
}) {
  const on = chosenSizes(choice, all, base);
  const leftOut = Object.entries(choice.production).filter(([s, n]) => n > 0 && !on.includes(s));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] text-muted-foreground">
        {choice.techpackSizes
          ? `Used in the tech pack, the production order and the costing. The patterns are drawn in ${base}, so it is always included.`
          : `No sizes chosen yet: the tech pack follows the order quantities. ${base} is always included, because the patterns are drawn in it.`}
      </span>
      <div
        className="flex flex-wrap gap-1"
        role="group"
        aria-label="Sizes"
        data-testid="config-tp-sizes"
      >
        {all.map((s) => (
          <label
            key={s}
            className={cn(
              'flex items-center gap-1 rounded border px-1.5 py-0.5',
              s === base && LOCKED_CLASS,
            )}
            title={s === base ? `Always included: the patterns are drawn in ${base}` : undefined}
            data-locked={s === base || undefined}
          >
            {s === base ? <LockIcon className="size-3" aria-hidden /> : null}
            <input
              type="checkbox"
              // The lock stands for the tick of the size that cannot be left out.
              className={s === base ? 'sr-only' : undefined}
              checked={on.includes(s)}
              disabled={!!disabled || s === base}
              onChange={() =>
                onChange(
                  (on.includes(s) ? on.filter((x) => x !== s) : [...on, s]).filter(
                    (x) => x !== base,
                  ),
                )
              }
              data-testid={`config-tp-size-${s}`}
            />
            {s}
          </label>
        ))}
      </div>
      {leftOut.length ? (
        <p className="text-[11px] text-status-needs-review" data-testid="sizes-left-out">
          Ordered but not included: {leftOut.map(([s, n]) => `${s} (${n})`).join(', ')}. Tick the
          size to count it again.
        </p>
      ) : null}
    </div>
  );
}
