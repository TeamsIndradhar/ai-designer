'use client';

import type { Analysis } from '@ai-designer/contracts';
import { FIGURE_LABEL, type SketchSheet } from '@ai-designer/design-ai';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScanSearchIcon } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { assetContentUrl } from '@/features/assets/api';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { studioApi } from './api';

/**
 * G2 (ADR-103): the sketch is a design sheet (several designs in one image). The user picks one;
 * its part of the image is cut out and read like any sketch — the next page is the usual review.
 */
export function SketchSheetReview({
  analysis,
  back,
  failed,
}: {
  analysis: Analysis;
  back: ReactNode;
  /** The last reading of a chosen design failed: show why and let the user pick again. */
  failed?: string | null;
}) {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const result = analysis.result as unknown as SketchSheet & { chosen?: number };
  const [picked, setPicked] = useState<number | null>(result.chosen ?? null);
  const key = useRef(newIdempotencyKey());

  const read = useMutation({
    mutationFn: () =>
      studioApi.chooseSketchDesign(active.id, analysis.id, { design: picked! }, key.current),
    onSuccess: async () => {
      key.current = newIdempotencyKey();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.org(active.id).analysis(analysis.id),
      });
    },
  });

  const sheet = analysis.inputs[0];
  const figure = result.classification?.figure;
  return (
    <div className="flex flex-col">
      <PageHeader
        title={`Design sheet · ${result.designs.length} designs`}
        description={`${analysis.displayId} · read by ${result.provider}. Pick the design to make: its part of the image is cut out and read, then the patterns are drafted from it.`}
        actions={back}
      />
      <div className="mx-auto grid w-full max-w-6xl gap-6 p-6 lg:grid-cols-[1fr_320px]">
        <section aria-label="Your design sheet" className="flex flex-col gap-2">
          {sheet ? (
            <div className="relative self-start" data-testid="sheet-image">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={assetContentUrl(active.id, sheet.assetId, 'preview_1024')}
                alt="Your design sheet"
                className="block max-h-[75vh] w-auto max-w-full rounded-md border bg-white"
              />
              {result.designs.map((d, i) =>
                d.box ? (
                  <button
                    key={`box-${i}`}
                    type="button"
                    aria-label={`Design ${i + 1}: ${d.label}`}
                    onClick={() => setPicked(i)}
                    className={cn(
                      'absolute rounded-sm border-2 transition-colors',
                      picked === i
                        ? 'border-primary bg-primary/10'
                        : 'border-primary/30 hover:border-primary/70',
                    )}
                    style={{
                      left: `${d.box.x * 100}%`,
                      top: `${d.box.y * 100}%`,
                      width: `${d.box.w * 100}%`,
                      height: `${d.box.h * 100}%`,
                    }}
                  >
                    <span className="absolute left-0.5 top-0.5 rounded bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                      {i + 1}
                    </span>
                  </button>
                ) : null,
              )}
            </div>
          ) : null}
          {figure ? (
            <p className="text-[12px] text-muted-foreground">
              Drawn as: {FIGURE_LABEL[figure].toLowerCase()}
            </p>
          ) : null}
        </section>
        <aside className="flex flex-col gap-3" aria-label="Designs">
          {failed ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/50 p-2 text-[13px] text-destructive"
            >
              The design could not be read: {failed} Pick a design to try again.
            </p>
          ) : null}
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Designs">
            {result.designs.map((d, i) => (
              <button
                key={`${d.label}-${i}`}
                type="button"
                role="radio"
                aria-checked={picked === i}
                onClick={() => setPicked(i)}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[13px] transition-colors',
                  picked === i ? 'border-primary bg-primary/5' : 'hover:bg-muted',
                )}
              >
                <span className="w-5 text-right text-[11px] text-muted-foreground">{i + 1}</span>
                <span className="flex-1">{d.label}</span>
                {d.box ? null : (
                  <span className="text-[11px] text-muted-foreground">whole image</span>
                )}
              </button>
            ))}
          </div>
          <p className="text-[12px] text-muted-foreground">
            A design without a box is read from the whole image, told which design to look at. For
            the best reading, upload one design per image.
          </p>
          <Button
            onClick={() => read.mutate()}
            disabled={picked === null || read.isPending || !can('design.generate')}
            data-testid="read-design"
          >
            <ScanSearchIcon aria-hidden />
            {read.isPending ? 'Starting…' : 'Read this design'}
          </Button>
          {read.error ? (
            <p role="alert" className="text-[12px] text-destructive">
              {read.error.message}
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
