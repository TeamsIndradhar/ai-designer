'use client';

import {
  aiActivitySchema,
  aiErrorPolicy,
  type JobSummary,
  jobListResponseSchema,
  jobSummarySchema,
} from '@ai-designer/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRightIcon, RadioIcon, SquareIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/shell/page-header';
import { ErrorState, LoadingState } from '@/components/states/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useOrganization } from '@/features/organizations/organization-provider';
import { apiRequest } from '@/lib/api/client';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';
import { cn } from '@/lib/utils';

import { AiCallList } from './ai-run';
import { orgJobEventsPath, useJobEvents } from './job-events';

const org = (orgId: string) => `/v1/orgs/${encodeURIComponent(orgId)}`;
const jobsApi = {
  list: (orgId: string, signal?: AbortSignal) =>
    apiRequest(`${org(orgId)}/jobs?limit=50`, {
      schema: jobListResponseSchema,
      ...(signal ? { signal } : {}),
    }),
  activity: (orgId: string, jobId: string, signal?: AbortSignal) =>
    apiRequest(`${org(orgId)}/jobs/${encodeURIComponent(jobId)}/activity`, {
      schema: aiActivitySchema,
      ...(signal ? { signal } : {}),
    }),
  cancel: (orgId: string, jobId: string) =>
    apiRequest(`${org(orgId)}/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      body: {},
      schema: jobSummarySchema,
    }),
};

const WHAT: Record<string, string> = {
  pattern_edit: 'Sketch changes',
  design_analysis: 'Analysis / start',
  design_look: 'Look preview',
  tech_pack: 'Tech pack',
};

const STATUS: Record<JobSummary['status'], string> = {
  queued: 'waiting',
  running: 'running',
  succeeded: 'done',
  failed: 'failed',
  cancelled: 'stopped',
  outcome_unknown: 'result unknown',
};

const active = (j: JobSummary) => j.status === 'queued' || j.status === 'running';

function duration(j: JobSummary, now: number): string {
  if (!j.startedAt) return '—';
  const ms = (j.completedAt ? Date.parse(j.completedAt) : now) - Date.parse(j.startedAt);
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/**
 * Settings → AI activity (ADR-089): every AI run of the organization, live (Server-Sent Events),
 * with its progress, Stop, and the calls it made (prompt, pictures, answer).
 */
export function AiJobsPage() {
  const { active: orgCtx, can } = useOrganization();
  const queryClient = useQueryClient();
  const key = queryKeys.org(orgCtx.id).jobs();
  const jobs = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => jobsApi.list(orgCtx.id, signal),
    refetchInterval: 30_000,
  });
  const live = useJobEvents(orgJobEventsPath(orgCtx.id), (job) => {
    queryClient.setQueryData<{ items: JobSummary[] }>(key, (old) => {
      if (!old) return old;
      const rest = old.items.filter((j) => j.id !== job.id);
      return { items: [job, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgCtx.id).jobActivity(job.id) });
  });

  if (jobs.isPending) return <LoadingState />;
  if (jobs.isError) return <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />;
  const now = Date.now();
  return (
    <div className="flex flex-col">
      <PageHeader
        title="AI activity"
        description="Every AI run of the organization: what it is doing, how long it takes, what was sent to the AI — and Stop."
      />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-6 text-[13px]">
        <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <RadioIcon className={cn('size-3.5', live ? 'text-emerald-600' : '')} aria-hidden />
          <span data-testid="jobs-live">{live ? 'Live' : 'Refreshing every 30 s'}</span>
        </p>
        {jobs.data.items.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-muted-foreground">
            No AI runs yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid="jobs-list">
            {jobs.data.items.map((j) => (
              <JobRow
                key={j.id}
                orgId={orgCtx.id}
                job={j}
                now={now}
                canCancel={can('job.cancel')}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function JobRow({
  orgId,
  job,
  now,
  canCancel,
}: {
  orgId: string;
  job: JobSummary;
  now: number;
  canCancel: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const activity = useQuery({
    queryKey: queryKeys.org(orgId).jobActivity(job.id),
    queryFn: ({ signal }) => jobsApi.activity(orgId, job.id, signal),
    enabled: open,
  });
  const cancel = useMutation({
    mutationFn: () => jobsApi.cancel(orgId, job.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId).jobs() }),
    onError: (e) => toast.error(`Could not stop: ${toApiError(e).message}`),
  });
  const href =
    job.subjectType === 'tech_pack' && job.subjectId
      ? `/techpacks/${job.subjectId}`
      : job.designId
        ? `/designs/${job.designId}`
        : null;
  return (
    <li
      className="rounded-md border"
      data-testid="job-row"
      data-status={job.status}
      data-job-id={job.id}
    >
      <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          className="flex items-center gap-1 rounded px-1 hover:bg-accent"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          data-testid="job-toggle"
        >
          <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          <span className="font-medium">{job.displayId}</span>
        </button>
        <span>{WHAT[job.subjectType ?? ''] ?? job.kind}</span>
        <Badge
          variant={
            job.status === 'failed' || job.status === 'outcome_unknown'
              ? 'destructive'
              : active(job)
                ? 'default'
                : 'outline'
          }
          title={
            job.status === 'outcome_unknown' ? aiErrorPolicy('outcome_unknown').advice : undefined
          }
          className="h-5 px-1.5 text-[11px]"
        >
          {job.cancelRequested ? 'stopping' : STATUS[job.status]}
        </Badge>
        {active(job) && job.progress ? (
          <span className="text-muted-foreground" data-testid="job-progress">
            step {job.progress.step} of {job.progress.steps} · {job.progress.label}
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-3 text-[12px] text-muted-foreground tabular-nums">
          <span>
            {job.aiCalls} AI call{job.aiCalls === 1 ? '' : 's'}
          </span>
          <span>{duration(job, now)}</span>
          <span>{new Date(job.createdAt).toLocaleString()}</span>
        </span>
        {href ? (
          <Link href={href} className="text-[12px] underline-offset-2 hover:underline">
            Open
          </Link>
        ) : null}
        {active(job) && canCancel && job.subjectType ? (
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-[11px]"
            disabled={cancel.isPending || job.cancelRequested}
            onClick={() => cancel.mutate()}
            data-testid="job-stop"
          >
            <SquareIcon className="size-3" /> Stop
          </Button>
        ) : null}
      </div>
      {job.failure && (job.status === 'failed' || job.status === 'outcome_unknown') ? (
        <p className="px-3 pb-1.5 text-[12px] text-destructive">{job.failure.message}</p>
      ) : null}
      {open ? (
        <div className="border-t p-2 text-[12px]">
          {activity.isPending ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : activity.data?.calls.length ? (
            <AiCallList calls={activity.data.calls} now={now} />
          ) : (
            <p className="text-muted-foreground">No AI calls recorded for this run.</p>
          )}
        </div>
      ) : null}
    </li>
  );
}
