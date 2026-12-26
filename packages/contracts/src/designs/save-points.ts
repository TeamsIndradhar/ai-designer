import { z } from 'zod';

import { isoDateTimeSchema } from '../common.js';

/**
 * Save points (owner request R2, ADR-094): named snapshots of a design's working copy, safer than
 * undo and lighter than a commit. Visible to everyone who can edit the design; kept until deleted
 * (automatic ones: the newest 30 per design).
 */

export const SavePointReasons = ['manual', 'ai', 'restore', 'interval', 'leave'] as const;

export const savePointSchema = z.object({
  id: z.uuid(),
  designId: z.uuid(),
  name: z.string(),
  auto: z.boolean(),
  reason: z.enum(SavePointReasons),
  workingCopyVersion: z.number().int(),
  createdBy: z.uuid().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type SavePoint = z.infer<typeof savePointSchema>;

export const savePointListResponseSchema = z.object({ items: z.array(savePointSchema) });

/** A save point with the design state it holds (for compare). */
export const savePointDetailSchema = savePointSchema.extend({
  state: z.record(z.string(), z.unknown()),
});

export const createSavePointRequestSchema = z.object({
  /** Client-made id: a retried request never makes two save points. */
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  auto: z.boolean().default(false),
  reason: z.enum(SavePointReasons).default('manual'),
});
export type CreateSavePointRequest = z.input<typeof createSavePointRequestSchema>;

export const renameSavePointRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export const restoreSavePointRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  /** Name of the save point made of the current state first (so the restore can be undone). */
  beforeName: z.string().trim().min(1).max(120).optional(),
});

export const savePointParamsSchema = z.object({
  orgId: z.uuid(),
  designId: z.uuid(),
  savePointId: z.uuid(),
});
