'use client';

import type { PartSurface } from '@ai-designer/garment-model';
import { type Paint, paintFill, paintFor } from '@ai-designer/pattern-model';
import { createElement, useId } from 'react';

/**
 * Colours and prints as SVG (ADR-079): the `<pattern>` of a paint as React elements (the same tiles
 * `flatSvg` writes as a string) and a small swatch of a part's surface.
 */

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** `<pattern>` of a paint (nothing for none / solid). */
export function PaintDef({ paint, id }: { paint: Paint; id?: string }) {
  if (paint.kind !== 'pattern') return null;
  return (
    <pattern
      id={id ?? paint.id}
      stroke="none"
      patternUnits="userSpaceOnUse"
      width={paint.size}
      height={paint.height ?? paint.size}
      {...(paint.rotate ? { patternTransform: `rotate(${paint.rotate})` } : {})}
    >
      <rect width={paint.size} height={paint.height ?? paint.size} fill={paint.background} />
      {paint.marks.map((m, i) =>
        createElement(m.tag, {
          key: i,
          ...Object.fromEntries(Object.entries(m.attrs).map(([k, v]) => [camel(k), v])),
        }),
      )}
    </pattern>
  );
}

/** A square of the surface at real scale (`mm` wide), e.g. 60 mm of a striped shirting. */
export function SurfaceSwatch({
  surface,
  fabricUrl,
  mm = 60,
  className,
}: {
  surface: PartSurface | null;
  fabricUrl?: (assetId: string) => string | null;
  mm?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const paint = paintFor(surface, fabricUrl);
  const id = `sw-${uid}`;
  const fill =
    paint.kind === 'pattern' ? `url(#${id})` : paint.kind === 'solid' ? paintFill(paint) : '#fff';
  return (
    <svg viewBox={`0 0 ${mm} ${mm}`} className={className} aria-hidden data-testid="surface-swatch">
      <defs>
        <PaintDef paint={paint} id={id} />
      </defs>
      <rect width={mm} height={mm} fill={fill} stroke="#cbd5e1" strokeWidth={mm / 60} />
      {!surface ? <path d={`M0 ${mm}L${mm} 0`} stroke="#cbd5e1" strokeWidth={mm / 40} /> : null}
    </svg>
  );
}
