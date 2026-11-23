import { z } from 'zod';

/**
 * Durable job vocabulary (ADR-023). I03 provides the generic lifecycle; I21 extends states for AI
 * jobs (awaiting_provider, outcome_unknown, …) — see docs/plan/03-domain-model.md §1.
 */
/**
 * `outcome_unknown` (ADR-090): the worker stopped while a provider call may have run (and been
 * charged); the job is never re-run by itself — a person decides to try again.
 */
export const JobStatuses = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'outcome_unknown',
] as const;
export const jobStatusSchema = z.enum(JobStatuses);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const JobKinds = {
  /** Test/diagnostic job that does nothing. */
  systemNoop: 'system.noop',
  /** Check, scan and derive variants of an uploaded asset (I09). */
  assetProcess: 'asset.process',
  /** AI design analyzer: decompose uploaded images into a structured garment (ADR-056). */
  designAnalysis: 'design.analysis',
  /** AI tech pack generation from a design revision (ADR-056). */
  techPackGenerate: 'techpack.generate',
  /** Look preview: front/back/left/right views drawn from the pattern pieces (ADR-064). */
  lookGenerate: 'look.generate',
  /** Sketch markups on the pattern → proposed piece changes (ADR-082). */
  patternEdit: 'pattern.edit',
} as const;
export type JobKind = (typeof JobKinds)[keyof typeof JobKinds] | (string & {});

/** BullMQ message for durable jobs: identifiers only (docs/plan/01-architecture.md §4.7). */
export const durableJobMessageSchema = z.object({ jobId: z.uuid() });
export type DurableJobMessage = z.infer<typeof durableJobMessageSchema>;

export const jobViewSchema = z.object({
  id: z.uuid(),
  displayId: z.string(),
  kind: z.string(),
  status: jobStatusSchema,
  attempts: z.number().int(),
  result: z.unknown().nullable(),
  failure: z.unknown().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
});
export type JobView = z.infer<typeof jobViewSchema>;

// ── AI job overview and live events (ADR-089) ────────────────────────────────

/** What a job works for (the feature record it belongs to). */
export const JobSubjectTypes = [
  'pattern_edit',
  'design_analysis',
  'design_look',
  'tech_pack',
] as const;
export type JobSubjectType = (typeof JobSubjectTypes)[number];

export const jobSummarySchema = z.object({
  id: z.uuid(),
  displayId: z.string(),
  kind: z.string(),
  status: jobStatusSchema,
  subjectType: z.string().nullable(),
  subjectId: z.uuid().nullable(),
  designId: z.uuid().nullable(),
  /** { step, steps, label } while it runs. */
  progress: z
    .object({ step: z.number().int(), steps: z.number().int(), label: z.string() })
    .nullable(),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
  /** Stop was pressed and the worker has not stopped yet. */
  cancelRequested: z.boolean(),
  failure: z.object({ message: z.string() }).nullable(),
  /** AI provider calls made so far. */
  aiCalls: z.number().int(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  heartbeatAt: z.string().nullable(),
  completedAt: z.string().nullable(),
});
export type JobSummary = z.infer<typeof jobSummarySchema>;

export const jobListResponseSchema = z.object({ items: z.array(jobSummarySchema) });
export const jobListQuerySchema = z.object({
  /** Only queued and running jobs. */
  active: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const orgJobParamsSchema = z.object({ orgId: z.uuid(), jobId: z.uuid() });

/** Redis pub/sub channel the worker and API publish job changes on (one per organization). */
export const jobEventsChannel = (organizationId: string) => `aid:job-events:${organizationId}`;
export const JOB_EVENTS_PATTERN = 'aid:job-events:*';

/** A job changed (status, progress, an AI call started or ended). Payload of the channel. */
export const jobChangedMessageSchema = z.object({
  organizationId: z.uuid(),
  jobId: z.uuid(),
  designId: z.uuid().nullable(),
  subjectType: z.string().nullable(),
  subjectId: z.uuid().nullable(),
});
export type JobChangedMessage = z.infer<typeof jobChangedMessageSchema>;
