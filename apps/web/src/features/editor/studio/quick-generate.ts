'use client';

import { LOOK_STYLE_VIEWS, type LookView } from '@ai-designer/contracts';
import { neededMaterials } from '@ai-designer/design-ai';
import { patternSpecSchema } from '@ai-designer/garment-model';
import { sizesFor } from '@ai-designer/pattern-model';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useRef } from 'react';

import { newIdempotencyKey } from '@/features/designs/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { aiSettingsApi, studioApi } from '@/features/studio/api';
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

type Provider = 'gemini' | 'openai' | 'fake';
const PROVIDERS: Record<Provider, string> = { gemini: 'Gemini', openai: 'OpenAI', fake: 'Demo' };

const modelRef = (value: string) => {
  const at = value.indexOf(':');
  return { provider: value.slice(0, at) as Provider, model: value.slice(at + 1) };
};

/** The connected models that can write the tech pack's text, and the one used by default (ADR-128). */
export function useTextModels() {
  const { active } = useOrganization();
  const settings = useQuery({
    queryKey: queryKeys.org(active.id).aiSettings(),
    queryFn: ({ signal }) => aiSettingsApi.get(active.id, signal),
  });
  const op = settings.data?.operations.find((o) => o.operation === 'techpack_documentation');
  const names = new Map(
    (settings.data?.providers ?? []).flatMap((p) =>
      p.models.map((m) => [`${p.provider}:${m.id}`, m.displayName] as const),
    ),
  );
  const label = (r: { provider: Provider; model: string }) =>
    `${PROVIDERS[r.provider]} · ${names.get(`${r.provider}:${r.model}`) ?? r.model}`;
  const first = op?.effective[0];
  return {
    /** Sent with the request, so the model named here is the one that runs. */
    defaultValue: first ? `${first.provider}:${first.model}` : null,
    default: first ? label(first) : settings.data ? 'demo, no AI key yet' : null,
    options: (op?.compatible ?? []).map((r) => ({
      value: `${r.provider}:${r.model}`,
      label: label(r),
    })),
  };
}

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
      const s = store.getState();
      const designId = s.meta.design.id;
      const cfg = s.display.materialChoice;
      const style = cfg?.lookStyle ?? 'model';
      const allowed = LOOK_STYLE_VIEWS[style] as readonly string[];
      const views = (cfg?.lookViews ?? ['front', 'back']).filter((v): v is LookView =>
        allowed.includes(v),
      );
      const look = await studioApi.createLook(
        active.id,
        designId,
        {
          style,
          views: views.length ? views : ['front'],
          ...(cfg?.provider ? { provider: cfg.provider as 'gemini' | 'openai' | 'fake' } : {}),
        },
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
    mutationFn: async (opts: {
      withCost: boolean;
      bodyMeasurements?: boolean;
      /** AI-written sewing instructions (default yes) and the model, `provider:model` (default: the organization's). */
      sewing?: boolean;
      model?: string;
    }) => {
      if (!(await commitFirst('Patterns for the tech pack')))
        throw new Error('Commit the patterns first.');
      const s = store.getState();
      const designId = s.meta.design.id;
      const spec = s.display.patternSpec ? patternSpecSchema.parse(s.display.patternSpec) : null;
      const cfg = s.display.materialChoice;
      const production = cfg?.production ?? {};
      // The sizes chosen for the tech pack and every size on order: the production tables need them.
      const known = spec
        ? sizesFor(
            spec.audience,
            spec.sizeSystem,
            spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
          )
        : [];
      const ordered = Object.entries(production)
        .filter(([, n]) => n > 0)
        .map(([size]) => size);
      const wanted = new Set([...(cfg?.techpackSizes ?? []), ...ordered]);
      const extraSizes = known.filter((size) => wanted.has(size) && size !== spec?.size);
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
          cuttingLayout: cfg?.cuttingLayout !== false,
          costing: opts.withCost,
          bodyMeasurements: opts.bodyMeasurements === true,
          sewingInstructions: opts.sewing !== false,
          ...(opts.sewing !== false && opts.model ? { model: modelRef(opts.model) } : {}),
          toBeSpecified: missing,
          cover: cover && cfg?.cover !== 'flat' ? 'look' : 'flat',
        },
        key.current,
      );
      key.current = newIdempotencyKey();
      return tp;
    },
    onSuccess: (tp) => router.push(`/techpacks/${tp.id}`),
  });
}
