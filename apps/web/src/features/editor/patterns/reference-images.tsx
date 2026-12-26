'use client';

import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { cn } from '@/lib/utils';

export interface ReferenceImage {
  assetId: string;
  label?: string | null | undefined;
  role: string;
}

/**
 * Reference images as small pictures (ADR-128); one opens large, with the arrows (or ← →) going
 * through the others.
 */
export function ReferenceImages({
  images,
  className,
}: {
  images: readonly ReferenceImage[];
  /** The grid's columns. */
  className?: string;
}) {
  const { active } = useOrganization();
  const [at, setAt] = useState<number | null>(null);
  const shown = at === null ? null : (images[at] ?? null);
  const step = (by: number) =>
    setAt((i) => (i === null ? i : (i + by + images.length) % images.length));
  const name = (s: ReferenceImage) => s.label ?? s.role;
  return (
    <>
      <ul className={cn('grid gap-2', className)}>
        {images.map((s, i) => (
          <li key={s.assetId} className="min-w-0">
            <button
              type="button"
              className="flex w-full flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title={name(s)}
              aria-label={`Open ${name(s)}`}
              onClick={() => setAt(i)}
              data-testid="reference-thumb"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={assetContentUrl(active.id, s.assetId, 'thumb_256')}
                alt=""
                loading="lazy"
                className="aspect-square w-full rounded-md border bg-white object-contain hover:border-primary"
              />
              <span className="w-full truncate text-[10px] text-muted-foreground">{name(s)}</span>
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={!!shown} onOpenChange={(o) => (o ? undefined : setAt(null))}>
        {shown ? (
          <DialogContent
            className="flex max-h-[94vh] flex-col sm:max-w-4xl"
            onKeyDown={(e) => {
              if (images.length < 2) return;
              if (e.key === 'ArrowLeft') step(-1);
              else if (e.key === 'ArrowRight') step(1);
            }}
            data-testid="reference-viewer"
          >
            <DialogTitle className="truncate pr-8">{name(shown)}</DialogTitle>
            <DialogDescription data-testid="reference-position">
              {(at ?? 0) + 1} of {images.length} · {shown.role}
            </DialogDescription>
            <div className="flex min-h-0 flex-1 items-center gap-2">
              {images.length > 1 ? (
                <Button
                  size="icon"
                  variant="outline"
                  className="shrink-0"
                  aria-label="Previous image"
                  onClick={() => step(-1)}
                  data-testid="reference-prev"
                >
                  <ChevronLeftIcon aria-hidden />
                </Button>
              ) : null}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={assetContentUrl(active.id, shown.assetId, 'preview_1024')}
                alt={name(shown)}
                className="h-[72vh] min-w-0 flex-1 rounded-md border bg-white object-contain"
                data-testid="reference-large"
              />
              {images.length > 1 ? (
                <Button
                  size="icon"
                  variant="outline"
                  className="shrink-0"
                  aria-label="Next image"
                  onClick={() => step(1)}
                  data-testid="reference-next"
                >
                  <ChevronRightIcon aria-hidden />
                </Button>
              ) : null}
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
