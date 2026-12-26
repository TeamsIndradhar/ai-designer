import {
  type CreateEditorMessageRequest,
  type EditorMessage,
  editorMessageListResponseSchema,
  editorMessageSchema,
  type UpdateEditorMessageRequest,
} from '@ai-designer/contracts';

import { apiRequest } from '@/lib/api/client';

const base = (orgId: string, designId: string) =>
  `/v1/orgs/${encodeURIComponent(orgId)}/designs/${encodeURIComponent(designId)}/messages`;

/** The design's editor messages (R3, ADR-093). */
export interface MessagesApi {
  list(): Promise<{ items: EditorMessage[] }>;
  create(body: CreateEditorMessageRequest): Promise<unknown>;
  update(id: string, body: UpdateEditorMessageRequest): Promise<unknown>;
  history(direction: 'undo' | 'redo', causes: string[]): Promise<unknown>;
}

export function messagesApi(orgId: string, designId: string): MessagesApi {
  const path = base(orgId, designId);
  return {
    list: () => apiRequest(path, { schema: editorMessageListResponseSchema }),
    create: (body) => apiRequest(path, { method: 'POST', body, schema: editorMessageSchema }),
    update: (id, body) =>
      apiRequest(`${path}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body,
        schema: editorMessageSchema,
      }),
    history: (direction, causes) =>
      apiRequest(`${path}/history`, {
        method: 'POST',
        body: { direction, causes },
        schema: editorMessageListResponseSchema,
      }),
  };
}
