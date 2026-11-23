'use client';

import { type JobSummary, jobSummarySchema } from '@ai-designer/contracts';
import { useEffect, useRef, useState } from 'react';

/**
 * Live job changes over Server-Sent Events (ADR-089): `/v1/orgs/{org}/jobs/{id}/events`,
 * `/designs/{id}/job-events` or `/job-events`. Each `job` event carries the job summary. Returns
 * whether the stream is connected, so callers can poll less often while it is.
 */
export function useJobEvents(path: string | null, onJob: (job: JobSummary) => void): boolean {
  const [live, setLive] = useState(false);
  const handler = useRef(onJob);
  handler.current = onJob;
  useEffect(() => {
    if (!path || typeof EventSource === 'undefined') return;
    const source = new EventSource(path, { withCredentials: true });
    source.onopen = () => setLive(true);
    source.onerror = () => setLive(false);
    source.addEventListener('job', (e) => {
      try {
        const job = jobSummarySchema.safeParse(JSON.parse((e as MessageEvent<string>).data));
        if (job.success) handler.current(job.data);
      } catch {
        // Ignore a malformed event; the next one or polling catches up.
      }
    });
    return () => {
      source.close();
      setLive(false);
    };
  }, [path]);
  return live;
}

export const jobEventsPath = (orgId: string, jobId: string) =>
  `/v1/orgs/${encodeURIComponent(orgId)}/jobs/${encodeURIComponent(jobId)}/events`;
export const orgJobEventsPath = (orgId: string) =>
  `/v1/orgs/${encodeURIComponent(orgId)}/job-events`;
