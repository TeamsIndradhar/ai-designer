import { type GarmentDesignState, surfaceAssetIds } from '@ai-designer/garment-model';
import {
  type FabricImage,
  describeSurface,
  designGarments,
  flatPainter,
  describeTrims,
  flatMasks,
  flatMasksSvg,
  flatSvg,
  flatTrims,
  garmentFlats,
  overlapFor,
  piecesOfGarment,
} from '@ai-designer/pattern-model';

import type { TechPackImage } from './techpack.js';

/**
 * Colours, prints and fabrics (ADR-079) in the tech pack and the looks: the words, and the garment
 * flats drawn from the patterns in those colours — the tech pack's flats page and the drawing the
 * AI images follow (shape from the patterns, colour from the surface).
 */

/** The colour lines of a pattern-first design ([] when none are set). */
export function surfaceLines(state: Pick<GarmentDesignState, 'patternSpec'>): string[] {
  if (!state.patternSpec) return [];
  try {
    return describeSurface(state.patternSpec);
  } catch {
    return [];
  }
}

/** The trims of a design (ADR-083), one line each ([] when there are none). */
export function trimLines(state: Pick<GarmentDesignState, 'patternPieces' | 'trims'>): string[] {
  if (!state.trims?.length) return [];
  return describeTrims(state.patternPieces ?? [], state.trims);
}

/** Fabric / print pictures the colours use (load them for the flats and as AI references). */
export const surfaceFabricIds = (state: Pick<GarmentDesignState, 'patternSpec'>): string[] =>
  surfaceAssetIds(state.patternSpec?.surface);

/**
 * Front and back flats of every garment of a pattern-first design, painted with its colours.
 * `fabricUrl` gives a fabric's swatch, or its picture as a URL or data URI (left out: colour and print only).
 */
export function patternFlatViews(
  state: Pick<GarmentDesignState, 'patternSpec' | 'patternPieces' | 'trims' | 'materials'>,
  fabricUrl?: (assetId: string) => FabricImage,
  /** Draws what is masked on the garment, with its picture; left out: not drawn (AI pictures). */
  maskUrl?: (materialId: string) => string | null,
): TechPackImage[] {
  const spec = state.patternSpec;
  const pieces = state.patternPieces ?? [];
  if (!spec || !pieces.length) return [];
  const garments = designGarments(spec);
  const out: TechPackImage[] = [];
  for (const g of garments) {
    const own = garments.length > 1 ? piecesOfGarment(pieces, garments, g.key) : pieces;
    if (!own.length) continue;
    let flats;
    try {
      flats = garmentFlats(own, { overlap: overlapFor(spec.audience) });
    } catch {
      continue;
    }
    const paint = flatPainter(spec.surface?.[g.key], fabricUrl);
    for (const d of [flats.front, flats.back]) {
      if (!d.shapes.length) continue;
      const name = garments.length > 1 ? `${g.name} — ` : '';
      const trims = flatTrims(d, own, state.trims);
      const masks = maskUrl ? flatMasks(d, own) : [];
      const extra = [
        paint ? 'colours' : null,
        trims.length ? 'trims' : null,
        masks.length ? 'accessories' : null,
      ].filter(Boolean);
      out.push({
        key: `flat_${g.key}_${d.view}`,
        title: `Flat — ${name}${d.view}${extra.length ? ` (${extra.join(', ')})` : ''}`,
        kind: 'flat',
        svg: flatSvg(d, {
          paint,
          padding: 30,
          trims,
          masks: flatMasksSvg(masks, (m) => ({
            color: state.materials?.find((x) => x.id === m.materialId)?.color ?? null,
            picture: m.materialId ? (maskUrl?.(m.materialId) ?? null) : null,
          })),
        }),
      });
    }
  }
  return out;
}
