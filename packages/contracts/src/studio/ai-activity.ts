import { z } from 'zod';

import { isoDateTimeSchema } from '../common.js';

import { studioJobStatusSchema } from './schemas.js';

/**
 * What an AI run is doing and what it sent (ADR-088): progress, the Stop button and every provider
 * call with its system text, prompt, pictures and answer. Shared by every AI feature (sketch
 * changes, analyses, looks, tech packs). Keys and request headers are never stored or returned.
 */

export const aiCallImageSchema = z.object({
  label: z.string(),
  mediaType: z.string(),
  bytes: z.number().int(),
  /** Short-lived link to the copy that was sent (null when it could not be kept). */
  url: z.string().nullable(),
});

export const aiCallSchema = z.object({
  id: z.uuid(),
  task: z.string(),
  kind: z.enum(['structured', 'image']),
  provider: z.string(),
  model: z.string(),
  attempt: z.number().int(),
  /** `unknown`: no answer in time — the provider may still have done (and charged) it. */
  status: z.enum(['running', 'succeeded', 'failed', 'cancelled', 'unknown']),
  system: z.string(),
  prompt: z.string(),
  images: z.array(aiCallImageSchema),
  /** The answer (JSON, shortened when long), or { mediaType, bytes } for an image. */
  response: z.unknown().nullable(),
  error: z.object({ kind: z.string().nullable(), message: z.string() }).nullable(),
  /** The call's time limit. */
  timeoutMs: z.number().int().nullable(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  startedAt: isoDateTimeSchema,
  endedAt: isoDateTimeSchema.nullable(),
});
export type AiCallView = z.infer<typeof aiCallSchema>;

export const aiProgressSchema = z.object({
  step: z.number().int(),
  steps: z.number().int(),
  label: z.string(),
});
export type AiProgress = z.infer<typeof aiProgressSchema>;

export const aiActivitySchema = z.object({
  /** The durable job running it (live events at `/jobs/{jobId}/events`, ADR-089). */
  jobId: z.uuid().nullable(),
  status: studioJobStatusSchema,
  stage: z.string().nullable(),
  progress: aiProgressSchema.nullable(),
  /** When the worker picked the run up (null while waiting). */
  startedAt: isoDateTimeSchema.nullable(),
  completedAt: isoDateTimeSchema.nullable(),
  /** Stop was pressed and the worker has not stopped yet. */
  cancelRequested: z.boolean(),
  calls: z.array(aiCallSchema),
});
export type AiActivity = z.infer<typeof aiActivitySchema>;
