'use client';

import type { TrimKind } from '@ai-designer/garment-model';
import { trimDecor } from '@ai-designer/pattern-model';
import { useMemo } from 'react';

import { cn } from '@/lib/utils';

/** A small picture of a trim (straight, drawn as it is on the pattern). */
export function TrimSwatch({
  kind,
  widthMm,
  color,
  className,
}: {
  kind: TrimKind;
  widthMm: number;
  color: string;
  className?: string;
}) {
  const w = Math.max(4, Math.min(60, widthMm));
  const prims = useMemo(
    () =>
      trimDecor(
        [
          { x: 0, y: 0 },
          { x: w * 4, y: 0 },
        ],
        { kind, widthMm: w, color },
        1,
      ),
    [kind, w, color],
  );
  return (
    <svg
      viewBox={`${-2} ${-w * 1.2} ${w * 4 + 4} ${w * 2.4}`}
      className={cn('h-5 w-16 shrink-0', className)}
      aria-hidden
      data-testid="trim-swatch"
    >
      {prims.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.fill ?? 'none'}
          stroke={p.stroke ?? 'none'}
          strokeWidth={p.w}
          strokeDasharray={p.dash}
          opacity={p.opacity}
        />
      ))}
    </svg>
  );
}
