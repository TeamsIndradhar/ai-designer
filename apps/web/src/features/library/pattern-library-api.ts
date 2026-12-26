import {
  type PatternLibraryListQuery,
  patternLibraryItemDetailSchema,
  patternLibraryItemSchema,
  patternLibraryPageSchema,
  type SavePatternLibraryItem,
  similarPatternsResponseSchema,
} from '@ai-designer/contracts';

import { apiRequest } from '@/lib/api/client';

/** Pattern library API (ADR-078): saved garments and parts, private or shared. */
const base = (orgId: string) => `/v1/orgs/${encodeURIComponent(orgId)}/pattern-library`;
const one = (orgId: string, id: string) => `${base(orgId)}/${encodeURIComponent(id)}`;

export type PatternLibraryFilters = Omit<PatternLibraryListQuery, 'cursor'>;

export const patternLibraryApi = {
  list: (orgId: string, filters: PatternLibraryFilters, cursor?: string, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ limit: '24' });
    for (const [k, v] of Object.entries(filters))
      if (v !== undefined && v !== '' && v !== null) qs.set(k, String(v));
    if (cursor) qs.set('cursor', cursor);
    return apiRequest(`${base(orgId)}?${qs.toString()}`, {
      schema: patternLibraryPageSchema,
      ...(signal ? { signal } : {}),
    });
  },
  save: (orgId: string, body: SavePatternLibraryItem, idempotencyKey: string) =>
    apiRequest(base(orgId), {
      method: 'POST',
      body,
      schema: patternLibraryItemSchema,
      idempotencyKey,
    }),
  /** One item with its pieces, for looking at it (`use` also counts the use). */
  get: (orgId: string, id: string, signal?: AbortSignal) =>
    apiRequest(one(orgId, id), {
      schema: patternLibraryItemDetailSchema,
      ...(signal ? { signal } : {}),
    }),
  use: (orgId: string, id: string) =>
    apiRequest(`${one(orgId, id)}/use`, {
      method: 'POST',
      body: {},
      schema: patternLibraryItemDetailSchema,
    }),
  rename: (orgId: string, id: string, body: { name?: string; tags?: string[] }) =>
    apiRequest(one(orgId, id), { method: 'PATCH', body, schema: patternLibraryItemSchema }),
  share: (orgId: string, id: string) =>
    apiRequest(`${one(orgId, id)}/share`, {
      method: 'POST',
      body: {},
      schema: patternLibraryItemSchema,
    }),
  remove: (orgId: string, id: string) => apiRequest(one(orgId, id), { method: 'DELETE' }),
  similar: (orgId: string, patternSpec: Record<string, unknown>, garment = 'main') =>
    apiRequest(`${base(orgId)}/similar`, {
      method: 'POST',
      body: { patternSpec, garment },
      schema: similarPatternsResponseSchema,
    }),
};
