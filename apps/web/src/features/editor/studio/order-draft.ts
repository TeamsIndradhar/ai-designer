'use client';

import {
  type GarmentDesignState,
  type Material,
  type MaterialChoice,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import { sizesFor } from '@ai-designer/pattern-model';
import { useMemo, useState } from 'react';

import { patchMaterial, useSetMaterials } from '../patterns/pattern-ui';
import { useEditor, useEditorStore } from '../store-context';

import { useCostLayouts } from './cost-lines';
import { orderTotal, type OrderValue } from './production-order';
import { sizesInUse } from './sizes-picker';

export const NO_CHOICE: MaterialChoice = {
  model: null,
  buttons: null,
  zip: null,
  zipLengthCm: null,
  notes: null,
  production: {},
};

/** The design's spec and the sizes of its standard. */
function useSizes() {
  const raw = useEditor((s) => s.display.patternSpec);
  return useMemo(() => {
    const spec = raw ? patternSpecSchema.parse(raw) : null;
    return {
      spec,
      sizes: spec
        ? [
            ...sizesFor(
              spec.audience,
              spec.sizeSystem,
              spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
            ),
          ]
        : [],
    };
  }, [raw]);
}

type Draft = OrderValue & Pick<MaterialChoice, 'techpackSizes' | 'bom' | 'purchase'>;

/** The order, its sizes and the materials as they are typed; saved together, as one undo step. */
export function useOrderDraft() {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const setMaterials = useSetMaterials();
  const { spec, sizes } = useSizes();
  const [value, setValue] = useState<Draft>(() => {
    const cfg = store.getState().display.materialChoice;
    return {
      production: cfg?.production ?? {},
      order: cfg?.order ?? {},
      techpackSizes: cfg?.techpackSizes ?? null,
      ...(cfg?.bom ? { bom: cfg.bom } : {}),
      ...(cfg?.purchase ? { purchase: cfg.purchase } : {}),
    };
  });
  // Quantities and prices typed here are saved with the order (ADR-128).
  const [materials, setList] = useState<Material[]>(() => store.getState().display.materials ?? []);
  const draft = useMemo<GarmentDesignState>(
    () => ({
      ...display,
      materials,
      materialChoice: { ...NO_CHOICE, ...display.materialChoice, ...value },
    }),
    [display, materials, value],
  );
  const layouts = useCostLayouts(draft);
  const used = spec ? sizesInUse({ ...NO_CHOICE, ...value }, sizes, spec.size) : [];
  return {
    spec,
    sizes,
    /** The sizes that count. */
    used,
    value,
    setValue,
    draft,
    layouts,
    total: orderTotal(value.production, used),
    changeMaterial: (id: string, patch: Partial<Material>) =>
      setList((all) => all.map((m) => (m.id === id ? patchMaterial(m, patch) : m))),
    /** A material was added to the design while this is open (ADR-133): it belongs to the draft too. */
    materialAdded: (id: string) => {
      const added = store.getState().display.materials?.find((m) => m.id === id);
      if (added) setList((all) => (all.some((m) => m.id === id) ? all : [...all, added]));
    },
    save: (label: string, latest: Partial<Draft> = {}) =>
      setMaterials(materials, label, {
        ...NO_CHOICE,
        ...store.getState().display.materialChoice,
        ...value,
        ...latest,
      }),
  };
}
