import { z } from 'zod';

import { pointSchema } from './pattern.js';

/**
 * Sketch markups on the pattern (ADR-082): what the designer draws or writes on the pieces to ask
 * for a change — a new collar shape drawn by hand, a point-to-point line, an area to fill, remove
 * or add, a note in plain words. Markups never change the pieces by themselves: they are a layer
 * on top, saved with the design, that "Apply changes" sends to the AI (or that an area action uses
 * right away). Coordinates are in mm, local to the piece they were drawn on (they move with it);
 * on the canvas background (`pieceId` null) they are canvas mm.
 */

export const MarkupKinds = ['freehand', 'lines', 'curve', 'area', 'text'] as const;
export type MarkupKind = (typeof MarkupKinds)[number];

/** What the designer wants from a mark. */
export const MarkupIntents = ['change', 'remove', 'add', 'fill', 'note'] as const;
export type MarkupIntent = (typeof MarkupIntents)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const markupSchema = z.object({
  id: z.string().regex(/^mk_[a-z0-9]{6,24}$/),
  kind: z.enum(MarkupKinds),
  pieceId: z.string().max(80).nullable().default(null),
  /** The drawn line / shape (≥1 point; a text mark has one, its anchor). */
  points: z.array(pointSchema).min(1).max(1500),
  closed: z.boolean().default(false),
  /** Pencil tip (mm on the pattern). */
  widthMm: z.number().min(0.2).max(30).default(1.5),
  color: hex.default('#e11d48'),
  /** Fill of a closed area (the colour the designer wants there). */
  fill: hex.nullable().default(null),
  intent: z.enum(MarkupIntents).default('change'),
  /** What the designer wants, in their own words ("rounder collar points, 1 cm shorter"). */
  text: z.string().trim().max(1000).default(''),
  createdAt: z.string().max(40).optional(),
  /**
   * The points the designer clicked (Point pencil, Point to point, Curve through points — R6,
   * ADR-095): editable afterwards; `points` is the shape drawn through them.
   */
  anchors: z.array(pointSchema).min(1).max(200).optional(),
  /** Anchors set as corners by hand (indices); absent = read automatically. */
  corners: z.array(z.number().int().min(0).max(199)).max(200).optional(),
  /** How the anchors are read: fitted shape, straight lines, or one smooth curve. */
  fit: z.enum(['fitted', 'lines', 'smooth']).optional(),
});
export type Markup = z.infer<typeof markupSchema>;
export type MarkupInput = z.input<typeof markupSchema>;

export const markupsSchema = z
  .array(markupSchema)
  .max(200)
  .refine((m) => new Set(m.map((x) => x.id)).size === m.length, 'markup ids must be unique');

/** A new markup id (`mk_…`). */
export function newMarkupId(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 12; i++)
    s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)];
  return `mk_${s}`;
}
