'use client';

import { neededMaterials } from '@ai-designer/design-ai';
import { patternSpecSchema } from '@ai-designer/garment-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';

import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { studioApi } from '@/features/studio/api';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';

import { usePatternSideTab } from '../patterns/library-store';
import { useRevisionsApi } from '../revisions/use-revisions';
import { useEditorStore } from '../store-context';

/**
 * One-click Preview look and Tech pack (owner request S5): they use the design's saved
 * configuration (Configuration tab) instead of asking in a dialog. Unsaved or uncommitted work is
 * committed first (the look and the tech pack are always made from a revision); nothing to commit
 * is fine.
 */

/** Saves and commits the working copy when it has changes; true when there is a revision. */
function useCommitFirst() {
  const store = useEditorStore();
  const revisions = useRevisionsApi();
  const queryClient = useQueryClient();
  const { active } = useOrganization();
  return async (summary: string) => {
    await store.getState().flush();
    const s = store.getState();
    if (s.meta.capabilities.canEdit && s.server.hasUncommittedChanges) {
      try {
        await revisions.commit(
          { expectedVersion: s.server.version, summary, allowNoChanges: false },
          globalThis.crypto.randomUUID(),
        );
      } catch (e) {
        if (toApiError(e).code !== 'NO_CHANGES') throw e;
      }
      await store.getState().reloadFromServer();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.org(active.id).revisions(s.meta.design.id),
      });
    }
    return !!store.getState().meta.headRevision;
  };
}

/** Preview look on the model, front and back, with the saved configuration. */
export function useQuickLook() {
  const store = useEditorStore();
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const commitFirst = useCommitFirst();
  const key = useRef(newIdempotencyKey());
  return useMutation({
    mutationFn: async () => {
      if (!(await commitFirst('Patterns for a look preview')))
        throw new Error('Commit the patterns first.');
      const designId = store.getState().meta.design.id;
      const look = await studioApi.createLook(
        active.id,
        designId,
        { style: 'model', views: ['front', 'back'] },
        key.current,
      );
      key.current = newIdempotencyKey();
      return look;
    },
    onSuccess: async () => {
      const designId = store.getState().meta.design.id;
      await queryClient.invalidateQueries({ queryKey: queryKeys.org(active.id).looks(designId) });
      usePatternSideTab.getState().setTab('looks');
    },
  });
}

/**
 * The tech pack with the saved configuration: the sizes with a production quantity besides the
 * base size, cutting layouts, the tech pack's look as the cover (else the flat), and whatever is
 * still missing marked “to be specified”.
 */
export function useQuickTechPack() {
  const store = useEditorStore();
  const { active } = useOrganization();
  const router = useRouter();
  const commitFirst = useCommitFirst();
  const key = useRef(newIdempotencyKey());
  return useMutation({
    mutationFn: async () => {
      if (!(await commitFirst('Patterns for the tech pack')))
        throw new Error('Commit the patterns first.');
      const s = store.getState();
      const designId = s.meta.design.id;
      const spec = s.display.patternSpec ? patternSpecSchema.parse(s.display.patternSpec) : null;
      const production = s.display.materialChoice?.production ?? {};
      const extraSizes = Object.entries(production)
        .filter(([size, n]) => n > 0 && size !== spec?.size)
        .map(([size]) => size);
      const looks = await studioApi.looks(active.id, designId);
      const cover =
        looks.items.find((l) => l.usedInTechPack && l.status === 'succeeded') ??
        looks.items.find((l) => l.status === 'succeeded') ??
        null;
      const missing = neededMaterials(s.display)
        .filter((n) => !n.found)
        .map((n) => n.key);
      const tp = await studioApi.createTechPack(
        active.id,
        designId,
        {
          kind: 'techpack',
          extraSizes,
          cuttingLayout: true,
          toBeSpecified: missing,
          cover: cover ? 'look' : 'flat',
        },
        key.current,
      );
      key.current = newIdempotencyKey();
      return tp;
    },
    onSuccess: (tp) => router.push(`/techpacks/${tp.id}`),
  });
}
