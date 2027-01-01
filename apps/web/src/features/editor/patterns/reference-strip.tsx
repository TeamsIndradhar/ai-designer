'use client';

import { type OrderReference, type ReferenceKind } from '@ai-designer/garment-model';
import { useMemo } from 'react';

import { useEditor } from '../store-context';

import { ReferenceImages } from './reference-images';

const NONE: OrderReference[] = [];

/** What came with the production order (ADR-133). */
export const useOrderReferences = (): OrderReference[] =>
  useEditor((s) => s.display.materialChoice?.order?.references) ?? NONE;

/** The pictures of some references, each named and with its note. */
export const referencePictures = (references: readonly OrderReference[]) =>
  references.flatMap((r) =>
    r.assetIds.map((assetId) => ({
      assetId,
      label: [r.name, r.note].filter(Boolean).join(' — ') || null,
      role: 'reference from the order',
    })),
  );

/**
 * The references of a kind, shown where a material of that kind is chosen or changed: what the
 * customer asked for, next to what is picked. To look at only.
 */
export function ReferencesFor({ types }: { types: readonly ReferenceKind[] }) {
  const all = useOrderReferences();
  const own = useMemo(() => all.filter((r) => types.includes(r.kind)), [all, types]);
  if (!own.length) return null;
  const pictures = referencePictures(own);
  const words = own.filter((r) => !r.assetIds.length && (r.name || r.note));
  if (!pictures.length && !words.length) return null;
  return (
    <section
      className="flex flex-col gap-1.5 rounded-md border border-dashed border-locked/60 bg-locked/5 p-2"
      aria-label="References from the production order"
      data-testid="references-for"
    >
      <span className="text-[11px] font-medium">
        References from the production order{' '}
        <span className="font-normal text-muted-foreground">(not the actual material)</span>
      </span>
      {pictures.length ? <ReferenceImages images={pictures} className="grid-cols-4" /> : null}
      {words.map((r) => (
        <p key={r.id} className="text-[11px]">
          {[r.name, r.note].filter(Boolean).join(' — ')}
        </p>
      ))}
    </section>
  );
}
