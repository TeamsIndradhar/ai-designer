import {
  type CreateSavePointRequest,
  savePointDetailSchema,
  savePointListResponseSchema,
  savePointSchema,
  submitOperationResponseSchema,
} from '@ai-designer/contracts';

import { apiRequest } from '@/lib/api/client';

const base = (orgId: string, designId: string) =>
  `/v1/orgs/${encodeURIComponent(orgId)}/designs/${encodeURIComponent(designId)}/save-points`;

/** Save points of a design (R2, ADR-094). */
export function savePointsApi(orgId: string, designId: string) {
  const path = base(orgId, designId);
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    list: () => apiRequest(path, { schema: savePointListResponseSchema }),
    get: (id: string) => apiRequest(one(id), { schema: savePointDetailSchema }),
    create: (body: CreateSavePointRequest) =>
      apiRequest(path, { method: 'POST', body, schema: savePointSchema }),
    rename: (id: string, name: string) =>
      apiRequest(one(id), { method: 'PATCH', body: { name }, schema: savePointSchema }),
    remove: (id: string) => apiRequest(one(id), { method: 'DELETE' }),
    restore: (id: string, body: { expectedVersion: number; beforeName?: string }) =>
      apiRequest(`${one(id)}/restore`, {
        method: 'POST',
        body,
        schema: submitOperationResponseSchema,
      }),
  };
}
export type SavePointsApi = ReturnType<typeof savePointsApi>;
