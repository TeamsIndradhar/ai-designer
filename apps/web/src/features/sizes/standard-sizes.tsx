'use client';

import type { PatternAudience, SizeSystem } from '@ai-designer/garment-model';
import { BODY_LABELS, SIZE_SYSTEM_LABELS } from '@ai-designer/pattern-model';
import { CopyIcon } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { mmToCm, rowsOf, standardTable } from './size-table';

/** A built-in standard: every size and its body measurements, to look at or to copy (ADR-125). */
export function StandardSizes({
  system,
  audience,
  audiences,
  onAudience,
  onCopy,
}: {
  system: Exclude<SizeSystem, 'custom'>;
  audience: PatternAudience;
  audiences: readonly { value: PatternAudience; label: string }[];
  onAudience: (a: PatternAudience) => void;
  /** Start a custom chart from this one. */
  onCopy?: (() => void) | undefined;
}) {
  const table = useMemo(() => standardTable(audience, system), [audience, system]);
  const rows = rowsOf(table);
  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label={`${SIZE_SYSTEM_LABELS[system]} sizes`}
      data-testid="standard-sizes"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{SIZE_SYSTEM_LABELS[system]}</h2>
        <div className="flex gap-1.5" role="group" aria-label="For">
          {audiences.map((a) => (
            <button
              key={a.value}
              type="button"
              aria-pressed={audience === a.value}
              onClick={() => onAudience(a.value)}
              className={cn('h-8 rounded-md px-3 text-[12px]', choice(audience === a.value))}
            >
              {a.label}
            </button>
          ))}
        </div>
        {onCopy ? (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={onCopy}
            data-testid="copy-standard"
          >
            <CopyIcon /> Copy to my sizes
          </Button>
        ) : null}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="sticky left-0 bg-muted px-3 py-2 font-medium">Body (cm)</th>
              {table.map((c) => (
                <th key={c.label} className="px-3 py-2 text-right font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k} className="border-t">
                <td className="sticky left-0 bg-background px-3 py-1.5 whitespace-nowrap">
                  {BODY_LABELS[k]}
                </td>
                {table.map((c) => (
                  <td key={c.label} className="px-3 py-1.5 text-right tabular-nums">
                    {mmToCm(c.body[k])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] text-muted-foreground">
        A built-in standard: it cannot be changed. Copy it to make your own sizes from it.
      </p>
    </section>
  );
}
