import {
  conversationListResponseSchema,
  type CreatePatternEditRequest,
  createPatternEditRequestSchema,
  patternEditListResponseSchema,
  patternEditSchema,
} from '@ai-designer/contracts';

import { apiRequest } from '@/lib/api/client';

const org = (orgId: string) => `/v1/orgs/${encodeURIComponent(orgId)}`;
const withSignal = (signal?: AbortSignal) => (signal ? { signal } : {});

/** Sketch → AI pattern changes (ADR-082). */
export const patternEditsApi = {
  create: (orgId: string, designId: string, body: CreatePatternEditRequest, key: string) =>
    apiRequest(`${org(orgId)}/designs/${encodeURIComponent(designId)}/pattern-edits`, {
      method: 'POST',
      body: createPatternEditRequestSchema.parse(body),
      schema: patternEditSchema,
      idempotencyKey: key,
    }),
  list: (orgId: string, designId: string, signal?: AbortSignal) =>
    apiRequest(`${org(orgId)}/designs/${encodeURIComponent(designId)}/pattern-edits`, {
      schema: patternEditListResponseSchema,
      ...withSignal(signal),
    }),
  /** The messages of one conversation, newest first (ADR-131). */
  conversation: (orgId: string, designId: string, id: string, signal?: AbortSignal) =>
    apiRequest(
      `${org(orgId)}/designs/${encodeURIComponent(designId)}/pattern-edits?conversationId=${encodeURIComponent(id)}`,
      { schema: patternEditListResponseSchema, ...withSignal(signal) },
    ),
  conversations: (orgId: string, designId: string, signal?: AbortSignal) =>
    apiRequest(
      `${org(orgId)}/designs/${encodeURIComponent(designId)}/pattern-edits/conversations`,
      { schema: conversationListResponseSchema, ...withSignal(signal) },
    ),
  decide: (orgId: string, editId: string, decision: 'applied' | 'discarded') =>
    apiRequest(`${org(orgId)}/pattern-edits/${encodeURIComponent(editId)}/decision`, {
      method: 'POST',
      body: { decision },
      schema: patternEditSchema,
    }),
};
