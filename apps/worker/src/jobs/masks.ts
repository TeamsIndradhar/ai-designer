import type { AiImageInput } from '@ai-designer/ai';
import { maskMaterials } from '@ai-designer/design-ai';
import { accessoryClass, type GarmentDesignState } from '@ai-designer/garment-model';
import sharp from 'sharp';

import { type AiStudioDeps, loadImage } from './ai-studio.js';

/** Pictures of what is masked on the garment: for the flats, and as references for the looks. */
export interface MaskPictures {
  pictures: { id: string; name: string; kind: string; image: AiImageInput }[];
  /** A small copy for the flat, by material id. */
  url: (materialId: string) => string | null;
}

export const NO_MASKS: MaskPictures = { pictures: [], url: () => null };

export async function loadMaskPictures(
  deps: AiStudioDeps,
  organizationId: string,
  state: GarmentDesignState,
): Promise<MaskPictures> {
  const pictures: MaskPictures['pictures'] = [];
  const small = new Map<string, string>();
  for (const m of maskMaterials(state).slice(0, 12)) {
    const id = m.assetIds[0];
    const pic = id ? await loadImage(deps, organizationId, id).catch(() => null) : null;
    if (!pic) continue;
    const kind = accessoryClass(m)?.label ?? m.type;
    pictures.push({
      id: m.id,
      name: m.name,
      kind,
      image: { ...pic.image, label: `${m.name} (${kind.toLowerCase()})` },
    });
    const png = await sharp(pic.buffer)
      .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
      .catch(() => null);
    if (png) small.set(m.id, `data:image/png;base64,${png.toString('base64')}`);
  }
  return { pictures, url: (materialId) => small.get(materialId) ?? null };
}
