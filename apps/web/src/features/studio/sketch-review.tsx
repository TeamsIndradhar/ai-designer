'use client';

import type { Analysis } from '@ai-designer/contracts';
import {
  FIGURE_LABEL,
  type SketchAnalysis,
  UNSUPPORTED_SUGGESTION_LABEL,
} from '@ai-designer/design-ai';
import { type PatternSpec, patternSpecSchema } from '@ai-designer/garment-model';
import {
  draftPattern,
  draftToState,
  GARMENT_TYPE_LABEL,
  garmentTypeOf,
  seamChecks,
} from '@ai-designer/pattern-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScissorsIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { assetContentUrl } from '@/features/assets/api';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { PatternPreview } from '@/features/patterns/cad/pattern-preview';
import { GarmentStyleForms } from '@/features/patterns/garment-forms';
import { type Unit } from '@/features/patterns/options';
import { ChecksList, GarmentBasics, UnitToggle } from '@/features/patterns/pattern-forms';
import { useFlag } from '@/lib/flags';
import { queryKeys } from '@/lib/query/keys';

import { studioApi } from './api';

/**
 * Sketch → pattern review (ADR-058): what the AI read from the sketch, the options it set (changeable
 * here), and a live preview of the drafted pattern with its dimensions and fit checks. Creating the
 * design opens the pattern editor.
 */
/** Per-garment highlights; analyses stored before ADR-061 had plain arrays for the one garment. */
function sketchHighlights(result: { fromSketch?: unknown; unsure?: unknown }) {
  const norm = (v: unknown): Record<string, string[]> =>
    Array.isArray(v)
      ? { main: v as string[] }
      : v && typeof v === 'object'
        ? (v as Record<string, string[]>)
        : {};
  return { fromSketch: norm(result.fromSketch), unsure: norm(result.unsure) };
}

export function SketchReview({
  projectId,
  analysis,
  back,
}: {
  projectId: string;
  analysis: Analysis;
  back: ReactNode;
}) {
  const { active } = useOrganization();
  const router = useRouter();
  const queryClient = useQueryClient();
  const result = analysis.result as unknown as SketchAnalysis;
  // The piece drawing here is hidden for now (owner request R10): the editor shows the pieces.
  const showPreview = useFlag('studioComponents');
  const [spec, setSpec] = useState<PatternSpec>(() => patternSpecSchema.parse(result.spec));
  const [name, setName] = useState(result.reading.label);
  const [unit, setUnit] = useState<Unit>('cm');
  const key = useRef(newIdempotencyKey());
  const marks = useMemo(() => sketchHighlights(result), [result]);

  const preview = useMemo(() => {
    const draft = draftPattern(spec);
    const pieces = draftToState(null, draft).patternPieces;
    return { pieces, checks: seamChecks(pieces, draft.spec) };
  }, [spec]);

  const create = useMutation({
    mutationFn: () =>
      studioApi.createDesign(
        active.id,
        analysis.id,
        { name: name.trim(), patternSpec: spec as unknown as Record<string, unknown> },
        key.current,
      ),
    onSuccess: async (out) => {
      toast.success(`Created ${out.design.displayId} with ${preview.pieces.length} pattern pieces`);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.org(active.id).project(projectId),
      });
      router.push(`/projects/${projectId}/designs/${out.design.id}`);
    },
  });

  const reading = result.reading;
  // ADR-066: a photo or fabric start shows the line sketch the AI made (what was read) first.
  const made = (result as { generated?: { sketchAssetId?: string; designAssetId?: string } })
    .generated;
  const uploadLabel = (n: number) =>
    analysis.mode === 'photo'
      ? n === 0
        ? 'Your photo'
        : `Your photo ${n + 1}`
      : analysis.mode === 'fabric'
        ? 'Your fabric'
        : n === 0
          ? 'Sketch'
          : `View ${n + 1}`;
  // G2: a design picked from a design sheet shows its crop (what was read) first.
  const cropAssetId = (result as { sheet?: { cropAssetId?: string | null } }).sheet?.cropAssetId;
  const figures = [
    ...(cropAssetId
      ? [
          {
            assetId: cropAssetId,
            label: 'Design cut from your sheet (this was read)',
            testId: 'sheet-crop',
          },
        ]
      : []),
    ...(made?.sketchAssetId
      ? [
          {
            assetId: made.sketchAssetId,
            label: 'Line sketch made by AI (this was read)',
            testId: 'generated-sketch',
          },
        ]
      : []),
    ...(made?.designAssetId
      ? [
          {
            assetId: made.designAssetId,
            label: 'Design in your fabric (reference)',
            testId: 'generated-design',
          },
        ]
      : []),
    ...analysis.inputs.map((i, n) => ({
      assetId: i.assetId,
      label: uploadLabel(n),
      testId: 'upload',
    })),
  ];
  return (
    <div className="flex flex-col">
      <PageHeader
        title={`Review · ${reading.label}`}
        description={`${analysis.displayId} · read by ${result.provider}`}
        actions={back}
      />
      <div className="mx-auto grid w-full max-w-7xl gap-6 p-6 lg:grid-cols-[300px_1fr]">
        <aside className="flex flex-col gap-3" aria-label="Your sketch">
          {figures.map((f) => (
            <figure key={f.assetId} className="flex flex-col gap-1" data-testid={f.testId}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={assetContentUrl(active.id, f.assetId, 'preview_1024')}
                alt={f.label}
                className="w-full rounded-md border bg-white object-contain"
              />
              <figcaption className="text-[11px] text-muted-foreground">{f.label}</figcaption>
            </figure>
          ))}
          <section className="flex flex-col gap-1.5 text-[13px]" data-testid="sketch-reading">
            {result.classification ? (
              <dl
                className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[12px]"
                data-testid="sketch-classification"
              >
                <dt className="text-muted-foreground">For</dt>
                <dd>
                  {result.classification.gender === 'unisex'
                    ? 'Anyone'
                    : result.classification.gender === 'male'
                      ? 'Male'
                      : 'Female'}{' '}
                  ·{' '}
                  {result.classification.ageGroup === 'child'
                    ? `child${result.classification.ageYears ? ` (about ${Math.round(result.classification.ageYears)} years)` : ''}`
                    : 'adult'}
                </dd>
                {reading.figure ? (
                  <>
                    <dt className="text-muted-foreground">Drawn as</dt>
                    <dd data-testid="sketch-figure">{FIGURE_LABEL[reading.figure]}</dd>
                  </>
                ) : null}
                {reading.design ? (
                  <>
                    <dt className="text-muted-foreground">Design</dt>
                    <dd data-testid="sketch-design">{reading.design} (from your design sheet)</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Covers</dt>
                <dd>
                  {(result.classification.sections.length
                    ? result.classification.sections
                    : ['—']
                  ).join(' + ')}
                </dd>
                <dt className="text-muted-foreground">Garments</dt>
                <dd data-testid="sketch-garments">
                  {(result.garments ?? [])
                    .map((g) => `${g.label} (${g.type.replaceAll('_', ' ')})`)
                    .join(', ')}
                </dd>
              </dl>
            ) : null}
            <div className="flex flex-wrap gap-1">
              <Badge variant="outline">
                {spec.garments.length
                  ? `Set of ${spec.garments.length + 1}`
                  : GARMENT_TYPE_LABEL[garmentTypeOf(spec)]}
              </Badge>
              {reading.audience ? <Badge variant="outline">{reading.audience}</Badge> : null}
              <span className="text-[12px] text-muted-foreground">
                confidence {Math.round(reading.confidence * 100)}%
              </span>
            </div>
            {analysis.notes ? (
              <div className="rounded-md bg-muted p-2 text-[12px]" data-testid="custom-prompt">
                <div className="font-medium">Your prompt</div>
                {analysis.notes}
              </div>
            ) : null}
            {reading.description ? <p>{reading.description}</p> : null}
            {reading.unsupported?.length ? (
              <div
                className="rounded-md border border-status-needs-review/60 bg-status-needs-review/5 p-2 text-[12px]"
                data-testid="sketch-unsupported"
              >
                <div className="font-medium">
                  Not in the pattern yet · {reading.unsupported.length}
                </div>
                <p className="text-muted-foreground">
                  The options below cannot draft these. Add them in the pattern editor.
                </p>
                <ul className="mt-1 flex flex-col gap-1">
                  {reading.unsupported.map((u, i) => (
                    <li key={`${u.garment}-${u.feature}-${i}`}>
                      <span className="font-medium">{u.feature}</span>
                      {u.where ? <span className="text-muted-foreground"> · {u.where}</span> : null}
                      {(result.garments?.length ?? 0) > 1 ? (
                        <span className="text-muted-foreground"> · {u.garment}</span>
                      ) : null}
                      <div className="text-muted-foreground">
                        {UNSUPPORTED_SUGGESTION_LABEL[u.suggestion] ?? u.suggestion}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : reading.details.length ? (
              <div className="rounded-md border border-status-needs-review/50 p-2 text-[12px]">
                <div className="font-medium">Not in the pattern (add by hand)</div>
                <ul className="list-disc pl-4">
                  {reading.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {reading.textNotes?.length ? (
              <div className="text-[12px]" data-testid="sketch-text-notes">
                <div className="font-medium">Written on the sketch</div>
                <ul className="list-disc pl-4">
                  {reading.textNotes.map((t) => (
                    <li key={t}>“{t}”</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {reading.uncertain.length ? (
              <div className="text-[12px] text-muted-foreground">
                <div className="font-medium">Not visible in the sketch</div>
                <ul className="list-disc pl-4">
                  {reading.uncertain.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </aside>
        <div className="flex min-w-0 flex-col gap-4">
          <section
            className="flex flex-col gap-4 rounded-lg border p-4"
            aria-label="Garment details"
          >
            <h2 className="text-sm font-semibold">Step 4 — Garment details</h2>
            <p className="text-[12px] text-muted-foreground">
              Options marked <span className="rounded bg-primary/10 px-1 text-primary">sketch</span>{' '}
              were read from your drawing;{' '}
              <span className="rounded bg-status-needs-review/15 px-1 text-status-needs-review">
                check
              </span>{' '}
              marks a guess worth confirming. Sizes come from a standard size chart — you can change
              every measurement in the editor.
            </p>
            <GarmentBasics spec={spec} onChange={(s) => setSpec(patternSpecSchema.parse(s))} />
            <GarmentStyleForms
              spec={spec}
              highlight={marks.fromSketch}
              unsure={marks.unsure}
              onChange={(s) => setSpec(patternSpecSchema.parse(s))}
            />
          </section>
          {showPreview ? (
            <section className="flex flex-col gap-2" aria-label="Pattern preview">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  Pattern preview · {preview.pieces.length} pieces
                </h2>
                <UnitToggle unit={unit} onChange={setUnit} />
              </div>
              <div className="h-[520px] rounded-lg border" data-testid="pattern-preview">
                <PatternPreview pieces={preview.pieces} unit={unit} />
              </div>
              <details
                className="rounded-md border p-2"
                open={preview.checks.some((c) => c.status !== 'ok')}
              >
                <summary className="cursor-pointer text-[13px] font-medium">
                  Fit checks — {preview.checks.filter((c) => c.status === 'ok').length} of{' '}
                  {preview.checks.length} seams match
                </summary>
                <div className="mt-2">
                  <ChecksList checks={preview.checks} unit={unit} />
                </div>
              </details>
            </section>
          ) : (
            <p className="text-[13px] text-muted-foreground" data-testid="pattern-summary">
              {preview.pieces.length} pattern pieces will be drafted ·{' '}
              {preview.checks.filter((c) => c.status === 'ok').length} of {preview.checks.length}{' '}
              seams match. You see and change them in the editor.
            </p>
          )}
          <section className="flex flex-wrap items-end gap-3 rounded-lg border p-4">
            <h2 className="w-full text-sm font-semibold">Step 5 — Name it and open the editor</h2>
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="design-name">Design name</Label>
              <Input
                id="design-name"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 120))}
              />
            </div>
            <Button
              onClick={() => create.mutate()}
              disabled={!name.trim() || create.isPending}
              data-testid="create-patterns-button"
            >
              <ScissorsIcon />{' '}
              {create.isPending ? 'Creating…' : 'Create patterns and open the editor'}
            </Button>
          </section>
          {result.notes?.length ? (
            <ul className="text-[12px] text-muted-foreground">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
          {create.isError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {create.error.message}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
