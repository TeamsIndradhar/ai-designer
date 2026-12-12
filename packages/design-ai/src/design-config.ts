import { z } from 'zod';

import type { SketchClassification, SketchGarmentType } from './sketch.js';

/**
 * The designer's configuration at the start (owner request, 2026-12-01): what kind of design it
 * is, before the AI reads it — simple or specialized, one piece or separate garments, which part
 * of the body, stitched or draped, layered — and the designer's own instructions. The answers go
 * into every reading prompt, and the hard ones are applied to the result (a one-piece design is
 * never split into a top and a skirt).
 */
export const DesignComplexities = ['auto', 'simple', 'specialized'] as const;
export const DesignPieces = ['auto', 'one_piece', 'separates'] as const;
export const DesignCoverages = ['auto', 'upper', 'lower', 'full'] as const;
export const DesignConstructions = ['auto', 'stitched', 'draped', 'mixed'] as const;
export const DesignLayers = ['auto', 'single', 'layered'] as const;

export const designConfigSchema = z.object({
  complexity: z.enum(DesignComplexities).catch('auto').default('auto'),
  pieces: z.enum(DesignPieces).catch('auto').default('auto'),
  coverage: z.enum(DesignCoverages).catch('auto').default('auto'),
  construction: z.enum(DesignConstructions).catch('auto').default('auto'),
  layers: z.enum(DesignLayers).catch('auto').default('auto'),
  /** The designer's own instructions: what to take from the reference, how the design should be. */
  prompt: z.string().trim().max(2000).catch('').default(''),
});
export type DesignConfig = z.infer<typeof designConfigSchema>;

/** The configuration as instructions for the reading prompts (null when nothing was set). */
export function configInstructions(config: DesignConfig | null | undefined): string | null {
  if (!config) return null;
  const lines = [
    config.complexity === 'simple' &&
      'The designer says this is a SIMPLE, everyday design: read it as standard garments.',
    config.complexity === 'specialized' &&
      'The designer says this is a SPECIALIZED design (runway, couture, competition, draped or unconventional): read every element faithfully and do not force it into a standard garment.',
    config.pieces === 'one_piece' &&
      'The design is ONE SINGLE PIECE (one garment). Even if it looks like it has a separate upper part and lower part (a bodice and a skirt, a contrast waist, a peplum, an overlay), they are sewn together: it is ONE garment (a dress, gown or jumpsuit), NEVER two garments or a set.',
    config.pieces === 'separates' &&
      'The design is made of SEPARATE garments worn together (a set): read each garment on its own.',
    config.coverage === 'upper' && 'It covers the UPPER body only (shoulders to waist / hip).',
    config.coverage === 'lower' && 'It covers the LOWER body only (waist down).',
    config.coverage === 'full' &&
      'It covers the FULL body (shoulders down — one full-length look).',
    config.construction === 'stitched' &&
      'It is STITCHED: cut and sewn garments (no unstitched draped cloth).',
    config.construction === 'draped' &&
      'It is DRAPED / UNSTITCHED: lengths of cloth wrapped, pleated and draped on the body (like a saree or toga) rather than sewn garments.',
    config.construction === 'mixed' && 'It MIXES stitched garments and draped (unstitched) cloth.',
    config.layers === 'single' && 'It has a SINGLE layer (no overlays).',
    config.layers === 'layered' &&
      'It is LAYERED: several layers or overlays (read each layer and its order).',
  ].filter((x): x is string => !!x);
  const prompt = config.prompt.trim();
  if (!lines.length && !prompt) return null;
  return [
    lines.length ? `Designer's configuration (facts, follow them):\n- ${lines.join('\n- ')}` : null,
    prompt
      ? `Designer's instructions (highest priority — what to take from the reference and how the design should be):\n${prompt}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The user's notes with the configuration added (what every prompt receives as notes). */
export function notesWithConfig(
  notes: string | null | undefined,
  config: DesignConfig | null | undefined,
): string | null {
  const extra = configInstructions(config);
  return [notes?.trim() || null, extra].filter(Boolean).join('\n\n') || null;
}

const BOTTOMS: Partial<Record<SketchGarmentType, SketchGarmentType>> = {
  trousers: 'jumpsuit',
  jeans: 'jumpsuit',
  chinos: 'jumpsuit',
  joggers: 'jumpsuit',
  leggings: 'jumpsuit',
  shorts: 'romper',
};

/**
 * Applies the hard answers to the garments read: a one-piece (or full-body single) design becomes
 * one full garment — a dress, or a jumpsuit / romper when the lower part is trousers / shorts;
 * an upper-only or lower-only design keeps only those garments.
 */
export function applyDesignConfig(
  c: SketchClassification,
  config: DesignConfig | null | undefined,
): SketchClassification {
  if (!config) return c;
  let garments = c.garments;
  if (config.coverage === 'upper' || config.coverage === 'lower') {
    const kept = garments.filter((g) => g.section === config.coverage);
    if (kept.length) garments = kept;
  }
  if (config.pieces === 'one_piece' && garments.length > 1) {
    const full = garments.find((g) => g.section === 'full');
    const lower = garments.find((g) => g.section === 'lower');
    const type: SketchGarmentType =
      full?.type ?? (lower ? (BOTTOMS[lower.type] ?? 'dress') : 'dress');
    garments = [
      {
        type,
        section: 'full',
        label: full?.label ?? c.label,
        confidence: Math.max(...garments.map((g) => g.confidence)),
      },
    ];
  }
  if (garments === c.garments) return c;
  return { ...c, garments, sections: [...new Set(garments.map((g) => g.section))] };
}
