'use client';

import {
  type AccessoryClass,
  type MarkupIntent,
  type PathNode,
  TRIM_CATALOG,
  type TrimKind,
} from '@ai-designer/garment-model';
import { create } from 'zustand';

/**
 * Sketch & AI (ADR-082): the pencil settings and what the Sketch panel shows on the canvas (the
 * selected mark, the AI's proposed outlines). UI state only — the marks themselves are in the
 * design (`set_markups`).
 */

export const INKS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#111827'] as const;

export type AreaIntent = Extract<MarkupIntent, 'change' | 'remove' | 'add' | 'fill'>;

export interface SketchPreview {
  pieceId: string;
  path: PathNode[];
}

/** What a trim takes from a library entry (ADR-084). */
export interface TrimLibraryPick {
  artifactId: string;
  artifactRevisionId: string;
  name: string;
  supplier: string;
  article: string;
  pricePerMetre: number | null;
  currency: string;
}

/** What a mark can be made of: a trim, a button, or anything else that is counted. */
export type MarkMaterialKind = 'trim' | 'button' | 'hole' | 'label' | 'motif';

interface SketchState {
  /** Pencil tip (mm on the pattern). */
  widthMm: number;
  color: string;
  /** What a new area is for. */
  areaIntent: AreaIntent;
  /** Fill colour of a "fill" area. */
  fill: string;
  /** Snap to corners and seams while placing points. */
  snap: boolean;
  /** Mark highlighted on the canvas (picked in the Sketch panel). */
  selected: string | null;
  /** The AI's proposed outlines, drawn over the pieces while previewing. */
  preview: SketchPreview[] | null;
  /** The trim the Trim tool attaches (ADR-083), its width (mm) and colour. */
  trimKind: TrimKind;
  trimWidthMm: number;
  trimColor: string;
  /** The library entry new trims come from (ADR-084), or null. */
  trimLibrary: TrimLibraryPick | null;
  /** The design's material new marks and trims are made of, per kind of mark (ADR-133). */
  markMaterial: Partial<Record<MarkMaterialKind, string | null>>;
  /** What the masking pencil puts down (its material is in `markMaterial`), or null. */
  maskClass: AccessoryClass | null;
  /** What is picked in the Masking list (`MarkGroup.key`), lit on the canvas. */
  selectedMark: string | null;
  /** Trim highlighted on the canvas (picked in the Sketch panel). */
  selectedTrim: string | null;
  /** Choose a trim kind (its usual width and colour come with it). */
  pickTrim: (kind: TrimKind) => void;
  set: (patch: Partial<Omit<SketchState, 'set' | 'pickTrim'>>) => void;
}

export const useSketch = create<SketchState>((set) => ({
  widthMm: 1.5,
  color: INKS[0],
  areaIntent: 'change',
  fill: '#93c5fd',
  snap: true,
  selected: null,
  preview: null,
  trimKind: 'lace_edging',
  trimWidthMm: TRIM_CATALOG.lace_edging.widthMm,
  trimColor: TRIM_CATALOG.lace_edging.color,
  selectedTrim: null,
  maskClass: null,
  selectedMark: null,
  markMaterial: {},
  trimLibrary: null,
  pickTrim: (kind) =>
    set({
      trimKind: kind,
      trimWidthMm: TRIM_CATALOG[kind].widthMm,
      trimColor: TRIM_CATALOG[kind].color,
      trimLibrary: null,
    }),
  set: (patch) => set(patch),
}));
