import {
  type CreateLibraryItemRequest,
  type LibraryItem,
  type LibraryItemKind,
  libraryItemListResponseSchema,
  libraryItemSchema,
  type UpdateLibraryItemRequest,
} from '@ai-designer/contracts';
import { type Material, materialSchema, newMaterialId } from '@ai-designer/garment-model';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { useOrganization } from '@/features/organizations/organization-provider';
import { apiRequest } from '@/lib/api/client';
import { queryKeys } from '@/lib/query/keys';

/** Photo, fabric and material libraries (ADR-125). */
const base = (orgId: string) => `/v1/orgs/${encodeURIComponent(orgId)}/library-items`;

export const libraryItemsApi = {
  list: (
    orgId: string,
    filters: { kinds: readonly LibraryItemKind[]; q?: string },
    cursor?: string | null,
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams({ limit: '48', kinds: filters.kinds.join(',') });
    if (filters.q) qs.set('q', filters.q);
    if (cursor) qs.set('cursor', cursor);
    return apiRequest(`${base(orgId)}?${qs.toString()}`, {
      schema: libraryItemListResponseSchema,
      ...(signal ? { signal } : {}),
    });
  },
  create: (orgId: string, body: CreateLibraryItemRequest) =>
    apiRequest(base(orgId), {
      method: 'POST',
      body,
      schema: libraryItemSchema,
      idempotencyKey: globalThis.crypto.randomUUID(),
    }),
  update: (orgId: string, id: string, body: UpdateLibraryItemRequest) =>
    apiRequest(`${base(orgId)}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: libraryItemSchema,
    }),
  remove: (orgId: string, id: string) =>
    apiRequest(`${base(orgId)}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** The entries of some kinds, newest first, page by page. */
export function useLibraryItems(kinds: readonly LibraryItemKind[], q = '') {
  const { active } = useOrganization();
  const filters = { kinds, ...(q.trim() ? { q: q.trim() } : {}) };
  const query = useInfiniteQuery({
    queryKey: queryKeys.org(active.id).libraryItems(filters),
    queryFn: ({ pageParam, signal }) => libraryItemsApi.list(active.id, filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  return { ...query, items: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/**
 * Saves to a library and refreshes the lists. An entry with the same picture is kept as it is;
 * `update`: it takes the new details (saving again after a change).
 */
export function useSaveToLibrary({ update = false } = {}) {
  const { active } = useOrganization();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateLibraryItemRequest) => {
      const item = await libraryItemsApi.create(active.id, body);
      const same =
        item.name === body.name &&
        Object.entries(body.data ?? {}).every(
          ([k, v]) => JSON.stringify(item.data[k] ?? null) === JSON.stringify(v ?? null),
        );
      return update && !same
        ? libraryItemsApi.update(active.id, item.id, {
            name: body.name,
            ...(body.data ? { data: body.data } : {}),
          })
        : item;
    },
    onSuccess: () =>
      client.invalidateQueries({ queryKey: queryKeys.org(active.id).libraryItems() }),
  });
}

/** "red-kurta_01.jpg" → "red kurta 01". */
export const nameFromFile = (fileName: string | null, fallback: string): string =>
  (fileName ?? '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 120) || fallback;

/** A library fabric or material as a new material of a design (a copy: later edits do not follow). */
export function materialFromLibrary(item: LibraryItem): Material {
  return materialSchema.parse({
    ...item.data,
    id: newMaterialId(),
    type: item.kind === 'fabric' ? 'fabric' : (item.data.type ?? 'other'),
    name: item.name,
    assetIds: libraryAssets(item),
  });
}

const libraryAssets = (item: LibraryItem): string[] => {
  const own = Array.isArray(item.data.assetIds) ? (item.data.assetIds as string[]) : [];
  return [...new Set([...(item.assetId ? [item.assetId] : []), ...own])].slice(0, 6);
};

/** What a design's material looks like in the library. */
export function libraryBody(m: Material): CreateLibraryItemRequest {
  const { id: _id, parts: _parts, quantity: _q, partQuantities: _pq, name, ...data } = m;
  return {
    kind: m.type === 'fabric' ? 'fabric' : m.accessory ? 'accessory' : 'material',
    name,
    ...(m.assetIds[0] ? { assetId: m.assetIds[0] } : {}),
    data,
  };
}
