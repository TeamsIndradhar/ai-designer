'use client';

import type { Analysis } from '@ai-designer/contracts';
import { type PromptDesign, promptTrail, trailNotes } from '@ai-designer/design-ai';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, Loader2Icon, SparklesIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { assetContentUrl } from '@/features/assets/api';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { AiRunProgress } from './ai-run';
import { studioApi } from './api';
import { PromptOutputPicker } from './prompt-start';

/**
 * From a prompt (ADR-129): the picture drawn so far, and a box to ask for changes, again and again
 * until it is right. Every version stays and can be picked to go on from. "Use this" starts the
 * garment photo flow for an image and the sketch flow for a sketch.
 */
export function PromptDesignReview({
  projectId,
  analysis,
  back,
  onRefresh,
}: {
  projectId: string;
  analysis: Analysis;
  back: ReactNode;
  onRefresh: () => void;
}) {
  const { active, can } = useOrganization();
  const queryClient = useQueryClient();
  const router = useRouter();
  const result = analysis.result as unknown as PromptDesign;
  const versions = result.versions;
  const working = analysis.status === 'queued' || analysis.status === 'running';
  const [at, setAt] = useState(versions.length - 1);
  const [text, setText] = useState('');
  const [output, setOutput] = useState(result.output);
  const changeKey = useRef(newIdempotencyKey());
  const useKey = useRef(newIdempotencyKey());
  // A new picture shows at once; a change that failed gives the words back to try again.
  useEffect(() => {
    setAt(versions.length - 1);
    setOutput(result.output);
  }, [versions.length, result.output]);
  const failedPrompt =
    analysis.status === 'failed' || analysis.status === 'cancelled'
      ? (result.pending?.prompt ?? '')
      : '';
  useEffect(() => {
    if (failedPrompt) setText((t) => t || failedPrompt);
  }, [failedPrompt]);
  const shown = versions[at];
  const allowed = can('design.generate');

  const change = useMutation({
    mutationFn: () =>
      studioApi.changePromptDesign(
        active.id,
        analysis.id,
        { prompt: text.trim(), output, ...(shown ? { from: at } : {}) },
        changeKey.current,
      ),
    meta: { silent: true },
    onSuccess: (next) => {
      changeKey.current = newIdempotencyKey();
      setText('');
      queryClient.setQueryData(queryKeys.org(active.id).analysis(analysis.id), next);
    },
  });
  const confirm = useMutation({
    mutationFn: () => {
      const photo = shown!.output === 'image';
      return studioApi.createAnalysis(
        active.id,
        projectId,
        {
          mode: photo ? 'photo' : 'sketch',
          inputs: [{ assetId: shown!.assetId, role: photo ? 'reference' : 'sketch' }],
          notes: trailNotes(promptTrail(versions, at)),
          ...(analysis.garmentHint ? { garmentHint: analysis.garmentHint } : {}),
          ...(analysis.audience ? { audience: analysis.audience as 'women' } : {}),
          ...(analysis.size ? { size: analysis.size } : {}),
          provider: analysis.provider,
        },
        useKey.current,
      );
    },
    meta: { silent: true },
    onSuccess: (next) => {
      useKey.current = newIdempotencyKey();
      router.push(`/projects/${projectId}/analyses/${next.id}`);
    },
  });
  const pick = (i: number) => {
    setAt(i);
    useKey.current = newIdempotencyKey();
    changeKey.current = newIdempotencyKey();
  };
  const busy = working || change.isPending || confirm.isPending;
  const error = change.error ?? confirm.error;
  return (
    <div className="flex flex-col">
      <PageHeader
        title="Design with prompts"
        description={`${analysis.displayId}. Ask for changes until it is right, then use it.`}
        actions={back}
      />
      <div className="mx-auto grid w-full max-w-6xl gap-6 p-6 lg:grid-cols-[1fr_360px]">
        <section
          className="flex flex-col gap-3"
          aria-label="Your garment"
          data-testid="prompt-design"
        >
          <div className="relative flex min-h-80 items-center justify-center rounded-lg border bg-white">
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element -- authorized API stream
              <img
                key={shown.assetId}
                src={assetContentUrl(active.id, shown.assetId, 'preview_1024')}
                alt={`Version ${at + 1}: ${shown.prompt}`}
                className={cn('max-h-[65vh] w-full object-contain', working && 'opacity-40')}
                data-testid="prompt-picture"
              />
            ) : null}
            {working ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm">
                <Loader2Icon className="size-7 animate-spin text-primary" aria-hidden />
                <span
                  role="status"
                  className="rounded bg-background/90 px-2 py-1 font-medium"
                  data-testid="analysis-stage"
                >
                  {analysis.stage ?? 'Drawing…'}
                </span>
              </div>
            ) : null}
          </div>
          {versions.length > 1 ? (
            <ol className="flex gap-2 overflow-x-auto pb-1" aria-label="Versions">
              {versions.map((v, i) => (
                <li key={v.assetId} className="w-20 shrink-0">
                  <button
                    type="button"
                    aria-pressed={i === at}
                    title={v.prompt}
                    disabled={busy}
                    onClick={() => pick(i)}
                    className={cn(
                      'flex w-full flex-col gap-0.5 rounded-md border bg-white p-1 text-[11px] text-slate-600',
                      i === at && 'border-primary ring-2 ring-primary/30',
                    )}
                    data-testid="prompt-version"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- authorized API stream */}
                    <img
                      src={assetContentUrl(active.id, v.assetId, 'thumb_256')}
                      alt=""
                      className="aspect-[3/4] w-full object-contain"
                    />
                    Version {i + 1}
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
          {working ? (
            <AiRunProgress
              orgId={active.id}
              kind="analyses"
              id={analysis.id}
              showStage={false}
              className="w-full text-[12px]"
              onStopped={onRefresh}
              onUpdate={onRefresh}
            />
          ) : null}
        </section>
        <aside className="flex flex-col gap-4" aria-label="Prompts">
          {shown ? (
            <ol className="flex flex-col gap-1.5" aria-label="Prompts of this version">
              {promptTrail(versions, at).map((p, i) => (
                <li key={i} className="rounded-md bg-muted px-2.5 py-1.5 text-[13px]">
                  {p}
                </li>
              ))}
            </ol>
          ) : null}
          {analysis.status === 'failed' || analysis.status === 'cancelled' ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/50 p-2 text-[13px] text-destructive"
            >
              {analysis.status === 'cancelled'
                ? 'Stopped. Your earlier versions are kept.'
                : `The change could not be made: ${analysis.error?.message ?? 'try again.'}`}
            </p>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="prompt-change">What should change?</Label>
            <textarea
              id="prompt-change"
              value={text}
              rows={4}
              disabled={busy || !allowed}
              onChange={(e) => {
                setText(e.target.value.slice(0, 1000));
                changeKey.current = newIdempotencyKey();
              }}
              placeholder="e.g. make the sleeves longer and add two front pockets"
              className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
          </div>
          <PromptOutputPicker
            value={output}
            disabled={busy}
            onChange={(v) => {
              setOutput(v);
              changeKey.current = newIdempotencyKey();
            }}
          />
          <Button
            variant="outline"
            disabled={busy || !text.trim() || !allowed}
            onClick={() => change.mutate()}
            data-testid="prompt-change-go"
          >
            <SparklesIcon /> {change.isPending ? 'Starting…' : 'Change it'}
          </Button>
          {shown ? (
            <div className="flex flex-col gap-1.5 border-t pt-4">
              <Button
                disabled={busy || !allowed}
                onClick={() => confirm.mutate()}
                data-testid="prompt-use"
              >
                <CheckIcon />{' '}
                {confirm.isPending
                  ? 'Starting…'
                  : shown.output === 'image'
                    ? 'Use this image'
                    : 'Use this sketch'}
              </Button>
              <p className="text-[12px] text-muted-foreground">
                {shown.output === 'image'
                  ? 'Continues like a garment photo: AI makes the line sketch, then you check the details.'
                  : 'Continues like an uploaded sketch: AI reads it, then you check the details.'}
              </p>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error.message}
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
