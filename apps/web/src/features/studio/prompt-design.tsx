'use client';

import type { Analysis } from '@ai-designer/contracts';
import {
  type PromptDesign,
  promptChat,
  promptTrail,
  trailNotes,
  type Wearer,
} from '@ai-designer/design-ai';
import { sizesFor } from '@ai-designer/pattern-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, Loader2Icon, SendHorizontalIcon, SparklesIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { assetContentUrl } from '@/features/assets/api';
import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { AiRunProgress } from './ai-run';
import { studioApi } from './api';
import { PromptOutputPicker } from './prompt-start';

/**
 * From a prompt (ADR-129, ADR-132): the pictures on one side and the conversation on the other. Each
 * message is answered in words, with a new picture when it asks for a change, until it is right. Every version stays and can be picked to go on from. "Use this" starts the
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
  const chat = promptChat(result);
  // The newest message is kept in view.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [chat.length, analysis.status]);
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
      const audience = (shown!.audience ?? analysis.audience) as Wearer | null;
      return studioApi.createAnalysis(
        active.id,
        projectId,
        {
          mode: photo ? 'photo' : 'sketch',
          inputs: [{ assetId: shown!.assetId, role: photo ? 'reference' : 'sketch' }],
          notes: trailNotes(promptTrail(versions, at)),
          ...(analysis.garmentHint ? { garmentHint: analysis.garmentHint } : {}),
          ...(audience ? { audience } : {}),
          // The size belongs to the wearer: another one starts from their middle size.
          ...(analysis.size &&
          (!audience ||
            audience === analysis.audience ||
            sizesFor(audience).includes(analysis.size))
            ? { size: analysis.size }
            : {}),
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
  const send = () => {
    if (!busy && allowed && text.trim()) change.mutate();
  };
  const pending = working ? result.pending?.prompt : null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Design with prompts"
        description={`${analysis.displayId}. Talk about it until it is right, then use it.`}
        actions={back}
      />
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 p-6 lg:grid-cols-[1fr_420px]">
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
                className={cn('max-h-[62vh] w-full object-contain', working && 'opacity-40')}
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
            <ol className="flex gap-2 overflow-x-auto p-0.5 pb-1" aria-label="Versions">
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
          {shown ? (
            <div className="flex flex-wrap items-center gap-3 border-t pt-3">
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
              <p className="min-w-0 flex-1 text-[12px] text-muted-foreground">
                {shown.output === 'image'
                  ? 'Continues like a garment photo: AI makes the line sketch, then you check the details.'
                  : 'Continues like an uploaded sketch: AI reads it, then you check the details.'}
              </p>
            </div>
          ) : null}
        </section>
        <aside
          className="flex h-[70vh] min-h-96 flex-col rounded-lg border lg:sticky lg:top-6 lg:h-[calc(100dvh-13rem)]"
          aria-label="Conversation"
          data-testid="prompt-chat"
        >
          <h2 className="flex h-10 shrink-0 items-center gap-2 border-b px-3 text-[13px] font-semibold">
            <SparklesIcon className="size-4 text-primary" aria-hidden /> Conversation
          </h2>
          <div
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 text-[13px]"
            role="log"
            aria-label="Messages"
          >
            {chat.map((t, i) => (
              <article key={i} className="flex flex-col gap-2" data-testid="prompt-message">
                <Said text={t.prompt} />
                <div
                  className="flex max-w-[92%] flex-col items-start gap-1.5"
                  data-testid="prompt-reply"
                >
                  <p className="break-words whitespace-pre-wrap">
                    {t.reply ??
                      (i === 0
                        ? 'Here is a first version. Tell me what to change, or ask me anything about it.'
                        : 'Here is the new version.')}
                  </p>
                  {t.version !== null && versions[t.version] ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={t.version === at}
                      onClick={() => pick(t.version!)}
                      className={cn(
                        'flex items-center gap-2 rounded-md border bg-white p-1 pr-2 text-[11px] text-slate-700',
                        t.version === at && 'border-primary ring-2 ring-primary/30',
                      )}
                      data-testid="prompt-message-version"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- authorized API stream */}
                      <img
                        src={assetContentUrl(active.id, versions[t.version]!.assetId, 'thumb_256')}
                        alt=""
                        className="h-14 w-11 object-contain"
                      />
                      Version {t.version + 1}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
            {pending || (change.isPending && text.trim()) ? <Said text={pending ?? text} /> : null}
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
            {analysis.status === 'failed' || analysis.status === 'cancelled' ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/50 p-2 text-destructive"
              >
                {analysis.status === 'cancelled'
                  ? 'Stopped. Your earlier versions are kept.'
                  : `I could not do that: ${analysis.error?.message ?? 'try again.'}`}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-destructive">
                {error.message}
              </p>
            ) : null}
            <div ref={end} />
          </div>
          <form
            className="flex shrink-0 flex-col gap-2 border-t p-2"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              value={text}
              rows={3}
              disabled={busy || !allowed}
              aria-label="Message to the AI"
              onChange={(e) => {
                setText(e.target.value.slice(0, 1000));
                changeKey.current = newIdempotencyKey();
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                send();
              }}
              placeholder="Ask something, or say what to change, e.g. make the sleeves longer"
              className="w-full resize-none rounded-md border bg-background px-2.5 py-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              data-testid="prompt-message-input"
            />
            <PromptOutputPicker
              value={output}
              disabled={busy}
              onChange={(v) => {
                setOutput(v);
                changeKey.current = newIdempotencyKey();
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-muted-foreground">
                {versions.length > 1 ? `About version ${at + 1}` : ''}
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={busy || !text.trim() || !allowed}
                data-testid="prompt-change-go"
              >
                <SendHorizontalIcon aria-hidden /> {change.isPending ? 'Sending…' : 'Send'}
              </Button>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
}

function Said({ text }: { text: string }) {
  return (
    <p className="max-w-[88%] self-end rounded-lg bg-primary/10 px-2.5 py-1.5 break-words whitespace-pre-wrap">
      {text}
    </p>
  );
}
