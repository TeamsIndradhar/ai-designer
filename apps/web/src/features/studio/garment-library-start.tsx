'use client';

import { useState } from 'react';

import { LibraryGrid } from '@/features/media-library/library-picker';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { BlockStart } from './block-start';

/**
 * From garment photo library (owner request, ADR-125): start from a saved garment photo, or from a
 * standard garment drafted without AI (the garment blocks, ADR-073).
 */
export function GarmentLibraryStart({
  projectId,
  onPhoto,
}: {
  projectId: string;
  onPhoto: (assetId: string | null) => void;
}) {
  const [from, setFrom] = useState<'photos' | 'standard'>('photos');
  return (
    <section className="flex flex-col gap-3" aria-label="From garment photo library">
      <h2 className="text-sm font-semibold">Step 3 — Pick a garment</h2>
      <div className="flex gap-1.5" role="group" aria-label="Pick from">
        {(
          [
            ['photos', 'Your garment photos'],
            ['standard', 'Standard garments'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={from === v}
            onClick={() => setFrom(v)}
            className={cn('h-8 rounded-md px-3 text-[12px]', choice(from === v))}
            data-testid={`garment-library-${v}`}
          >
            {label}
          </button>
        ))}
      </div>
      {from === 'photos' ? (
        <div className="rounded-lg border p-4">
          <LibraryGrid
            kinds={['garment_photo']}
            empty="No saved garment photos yet. Start once from a garment photo and keep it, or pick a standard garment."
            onPick={(i) => onPhoto(i.assetId)}
          />
        </div>
      ) : (
        <BlockStart projectId={projectId} />
      )}
    </section>
  );
}
