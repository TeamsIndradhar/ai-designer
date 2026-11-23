'use client';

import { type AiActivity, type AiCallView, aiActivitySchema } from '@ai-designer/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleSlashIcon,
  CopyIcon,
  HelpCircleIcon,
  Loader2Icon,
  SquareIcon,
  XCircleIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { jobEventsPath, useJobEvents } from './job-events';

/**
 * One AI run (ADR-088): how far it is ("step 3 of 4", time spent, the call in flight and its time
 * limit), Stop, and every call the run made — the system text, the prompt exactly as sent, the
 * pictures and the answer or error. Used by every AI feature (sketch changes, analyses, looks,
 * tech packs).
 */

export type AiRunKind = 'pattern-edits' | 'analyses' | 'looks' | 'techpacks';

const path = (orgId: string, kind: AiRunKind, id: string) =>
  `/v1/orgs/${encodeURIComponent(orgId)}/${kind}/${encodeURIComponent(id)}`;

export const aiRunsApi = {
  activity: (orgId: string, kind: AiRunKind, id: string, signal?: AbortSignal) =>
    apiRequest(`${path(orgId, kind, id)}/activity`, {
      schema: aiActivitySchema,
      ...(signal ? { signal } : {}),
    }),
  stop: (orgId: string, kind: AiRunKind, id: string) =>
    apiRequest(`${path(orgId, kind, id)}/stop`, { method: 'POST', body: {} }),
};

const secs = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
};

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function useAiActivity(
  orgId: string,
  kind: AiRunKind,
  id: string,
  active: boolean,
  /** Live events are connected: poll only as a slow fallback (ADR-089). */
  live?: { current: boolean },
) {
  return useQuery({
    queryKey: queryKeys.org(orgId).aiActivity(kind, id),
    queryFn: ({ signal }) => aiRunsApi.activity(orgId, kind, id, signal),
    refetchInterval: active ? () => (live?.current ? 10_000 : 1500) : false,
    // The last poll of a run may predate its end: read the finished calls again.
    refetchOnMount: 'always',
  });
}

/** Progress + Stop + calls, for a run that is queued or running. */
export function AiRunProgress({
  orgId,
  kind,
  id,
  canStop = true,
  onStopped,
  onUpdate,
  className,
  showStage = true,
}: {
  orgId: string;
  kind: AiRunKind;
  id: string;
  canStop?: boolean;
  /** Called after Stop so the owner refreshes its own row. */
  onStopped?: () => unknown;
  /** Called on each live change of the job, so the owner refreshes its own row. */
  onUpdate?: () => unknown;
  className?: string;
  /** False when the page already shows the stage in large type. */
  showStage?: boolean;
}) {
  const queryClient = useQueryClient();
  const liveRef = useRef(false);
  const activity = useAiActivity(orgId, kind, id, true, liveRef);
  const a = activity.data;
  // Live job events (SSE): refresh at once on every change instead of waiting for the next poll.
  liveRef.current = useJobEvents(a?.jobId ? jobEventsPath(orgId, a.jobId) : null, () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId).aiActivity(kind, id) });
    void onUpdate?.();
  });
  const active = !a || a.status === 'queued' || a.status === 'running';
  const now = useNow(active);
  const stop = useMutation({
    mutationFn: () => aiRunsApi.stop(orgId, kind, id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId).aiActivity(kind, id) });
      await onStopped?.();
    },
    onError: (e) => toast.error(`Could not stop: ${toApiError(e).message}`),
  });

  const running = a?.calls.findLast((c) => c.status === 'running') ?? null;
  const callMs = running ? now - Date.parse(running.startedAt) : 0;
  const callShare =
    running?.timeoutMs && running.timeoutMs > 0 ? Math.min(callMs / running.timeoutMs, 0.95) : 0;
  const pct = a?.progress
    ? Math.round(((a.progress.step - 1 + callShare) / Math.max(a.progress.steps, 1)) * 100)
    : null;
  const elapsed = a?.startedAt ? now - Date.parse(a.startedAt) : null;
  const stopping = a?.cancelRequested || stop.isPending;

  return (
    <div
      className={cn('flex flex-col gap-1.5', className)}
      data-testid="ai-run"
      data-kind={kind}
      data-live={liveRef.current ? 'true' : 'false'}
    >
      <div className="flex items-center gap-1.5">
        {showStage ? (
          <>
            <Loader2Icon className="size-3.5 shrink-0 animate-spin text-violet-600" aria-hidden />
            <span className="min-w-0 flex-1 truncate" data-testid="ai-run-stage">
              {stopping
                ? 'Stopping…'
                : a?.status === 'queued' || !a?.startedAt
                  ? 'Waiting for the AI worker…'
                  : (a.progress?.label ?? a.stage ?? 'Working…')}
            </span>
          </>
        ) : (
          <span className="flex-1 text-muted-foreground">{stopping ? 'Stopping…' : ''}</span>
        )}
        {canStop ? (
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[11px]"
            disabled={stopping}
            onClick={() => stop.mutate()}
            data-testid="ai-run-stop"
          >
            <SquareIcon className="size-3" /> Stop
          </Button>
        ) : null}
      </div>
      {a?.progress ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <div
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct ?? 0}
            aria-label="AI progress"
          >
            <div
              className="h-full rounded-full bg-violet-500 transition-[width] duration-700"
              style={{ width: `${Math.max(pct ?? 0, 3)}%` }}
            />
          </div>
          <span className="shrink-0 tabular-nums" data-testid="ai-run-step">
            step {a.progress.step} of {a.progress.steps}
          </span>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
        {elapsed !== null ? <span className="tabular-nums">{secs(elapsed)} so far</span> : null}
        {running ? (
          <span className="tabular-nums" data-testid="ai-run-call">
            {running.provider} · {running.model}
            {running.attempt > 1 ? ` · try ${running.attempt}` : ''} · {secs(callMs)}
            {running.timeoutMs ? ` of max ${secs(running.timeoutMs)}` : ''}
          </span>
        ) : null}
      </div>
      {a?.status === 'queued' && a.calls.length === 0 && elapsed === null ? (
        <QueuedHint orgId={orgId} kind={kind} id={id} />
      ) : null}
      {a ? <AiCallList calls={a.calls} now={now} /> : null}
    </div>
  );
}

/** After a while in the queue, say why nothing happens. */
function QueuedHint({ orgId, kind, id }: { orgId: string; kind: AiRunKind; id: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 20_000);
    return () => clearTimeout(t);
  }, [orgId, kind, id]);
  return late ? (
    <p className="text-[11px] text-amber-700 dark:text-amber-400">
      No worker has picked this up yet — is the worker running?
    </p>
  ) : null;
}

/** The calls of a finished run (collapsed). */
export function AiRunCalls({ orgId, kind, id }: { orgId: string; kind: AiRunKind; id: string }) {
  const activity = useAiActivity(orgId, kind, id, false);
  if (!activity.data?.calls.length) return null;
  return <AiCallList calls={activity.data.calls} now={Date.now()} />;
}

const STATUS_ICON: Record<AiCallView['status'], React.ReactNode> = {
  running: <Loader2Icon className="size-3 animate-spin text-violet-600" aria-hidden />,
  succeeded: <CheckCircle2Icon className="size-3 text-emerald-600" aria-hidden />,
  failed: <XCircleIcon className="size-3 text-destructive" aria-hidden />,
  cancelled: <CircleSlashIcon className="size-3 text-muted-foreground" aria-hidden />,
  // No answer in time: it may still have run (and been charged) — ADR-090.
  unknown: <HelpCircleIcon className="size-3 text-amber-600" aria-hidden />,
};

export function AiCallList({ calls, now }: { calls: AiActivity['calls']; now: number }) {
  if (!calls.length) return null;
  return (
    <details className="group/calls rounded border bg-background/60" data-testid="ai-calls">
      <summary className="flex cursor-pointer list-none items-center gap-1 px-1.5 py-1 text-[11px] text-muted-foreground select-none hover:text-foreground">
        <ChevronRightIcon className="size-3 transition-transform group-open/calls:rotate-90" />
        AI calls ({calls.length}) — what was sent
      </summary>
      <ol className="flex flex-col gap-1 border-t p-1">
        {calls.map((c) => (
          <AiCallItem key={c.id} call={c} now={now} />
        ))}
      </ol>
    </details>
  );
}

function AiCallItem({ call, now }: { call: AiCallView; now: number }) {
  const ms = (call.endedAt ? Date.parse(call.endedAt) : now) - Date.parse(call.startedAt);
  return (
    <li>
      <details className="group/call rounded" data-testid="ai-call" data-status={call.status}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded px-1 py-0.5 text-[11px] hover:bg-accent">
          {STATUS_ICON[call.status]}
          <span className="min-w-0 flex-1 truncate">
            {call.attempt}. {call.provider} · {call.model}
            <span className="text-muted-foreground"> · {call.task.replaceAll('_', ' ')}</span>
          </span>
          <span className="shrink-0 tabular-nums text-muted-foreground">{secs(ms)}</span>
        </summary>
        <div className="flex flex-col gap-1.5 px-1 pt-1 pb-2 text-[11px]">
          {call.status === 'unknown' ? (
            <p className="text-amber-700 dark:text-amber-400" data-testid="ai-call-unknown">
              No answer in time — the AI may still have done it (and charged for it).
            </p>
          ) : null}
          {call.error ? (
            <p className="flex items-start gap-1 text-destructive" data-testid="ai-call-error">
              <AlertTriangleIcon className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span className="break-words">
                {call.error.kind ? `${call.error.kind}: ` : ''}
                {call.error.message}
              </span>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-x-3 text-muted-foreground">
            {call.timeoutMs ? <span>time limit {secs(call.timeoutMs)}</span> : null}
            {call.inputTokens !== null ? <span>{call.inputTokens} tokens in</span> : null}
            {call.outputTokens !== null ? <span>{call.outputTokens} tokens out</span> : null}
          </div>
          {call.system ? <TextBlock title="System" text={call.system} /> : null}
          <TextBlock title="Prompt" text={call.prompt} testId="ai-call-prompt" />
          {call.images.length ? (
            <div className="flex flex-col gap-1">
              <span className="font-medium">Pictures ({call.images.length})</span>
              <ul className="grid grid-cols-3 gap-1" data-testid="ai-call-images">
                {call.images.map((img, i) => (
                  <li key={i} className="flex min-w-0 flex-col gap-0.5">
                    {img.url ? (
                      <a href={img.url} target="_blank" rel="noreferrer" title="Open full size">
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage link */}
                        <img
                          src={img.url}
                          alt={img.label}
                          className="aspect-square w-full rounded border bg-white object-contain"
                        />
                      </a>
                    ) : (
                      <div className="flex aspect-square w-full items-center justify-center rounded border text-muted-foreground">
                        no copy
                      </div>
                    )}
                    <span className="truncate text-[10px] text-muted-foreground" title={img.label}>
                      {img.label} · {Math.round(img.bytes / 1024)} KB
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {call.response !== null && call.response !== undefined ? (
            <TextBlock title="Answer" text={JSON.stringify(call.response, null, 2)} />
          ) : null}
        </div>
      </details>
    </li>
  );
}

function TextBlock({ title, text, testId }: { title: string; text: string; testId?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <span className="font-medium">{title}</span>
        <button
          type="button"
          className="ml-auto flex items-center gap-0.5 rounded px-1 text-muted-foreground hover:bg-accent"
          onClick={() =>
            void navigator.clipboard
              .writeText(text)
              .then(() => toast.success(`${title} copied`))
              .catch(() => toast.error('Could not copy'))
          }
        >
          <CopyIcon className="size-3" /> Copy
        </button>
      </div>
      <pre
        className="max-h-48 overflow-auto rounded border bg-muted/50 p-1.5 font-mono text-[10px] leading-snug break-words whitespace-pre-wrap"
        data-testid={testId}
      >
        {text}
      </pre>
    </div>
  );
}
