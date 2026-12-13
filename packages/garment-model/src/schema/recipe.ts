import { z } from 'zod';

/**
 * Style recipes (G5, ADR-102 / ADR-109): a garment is its family block plus an ordered list of
 * steps that change the drafted pieces — cut a style line, move a dart, add fullness, unfold,
 * reshape a seam, add an extension. Steps are applied by the drafting engine on every redraft and
 * size, so every point is an **anchor** on the drafted piece, never a fixed coordinate.
 */

/** Body landmarks found on the drafted piece (piece coordinates). */
export const RecipeLandmarks = [
  'cf_neck',
  'hps',
  'shoulder_point',
  'underarm',
  'side_waist',
  'cf_waist',
  'side_hip',
  'cf_hem',
  'side_hem',
  'bust_point',
] as const;
export type RecipeLandmark = (typeof RecipeLandmarks)[number];

const offsetSchema = z
  .object({ x: z.number().min(-600).max(600), y: z.number().min(-600).max(600) })
  .optional();

/** A point: a fraction along a named seam of the piece, or a landmark; optionally nudged (mm). */
export const recipeAnchorSchema = z.union([
  z.object({
    /** Seam (edge) name on the step's piece, e.g. `armhole`, `hem`, `side`. */
    seam: z.string().trim().min(1).max(40),
    /**
     * 0–1 along the seam: from the top of a mostly vertical seam (side, centre front, armhole), from
     * the centre-line end of a mostly horizontal one (hem, waist, shoulder: neck end).
     */
    at: z.number().min(0).max(1),
    offset: offsetSchema,
  }),
  z.object({ landmark: z.enum(RecipeLandmarks), offset: offsetSchema }),
]);
export type RecipeAnchor = z.infer<typeof recipeAnchorSchema>;

const base = {
  /** Short id, unique in the recipe: names the new seam / part (`style_<id>`, `<piece>~<id>`). */
  id: z.string().regex(/^[a-z][a-z0-9_]{0,15}$/),
  /** Drafting template of the piece the step works on, e.g. `front`, `skirt_front`. */
  piece: z.string().trim().min(1).max(60),
  /** Who added it; AI steps stay `proposed` until a person accepts them (rule 3). */
  source: z.enum(['user', 'ai']).default('user'),
  status: z.enum(['proposed', 'accepted']).default('accepted'),
  /** What the step is for, in words (shown in the editor and tech pack). */
  note: z.string().trim().max(200).optional(),
};

export const recipeStepSchema = z.discriminatedUnion('op', [
  /** Cut the piece along a line; the part beyond it becomes its own piece (yoke, panel…). */
  z.object({
    ...base,
    op: z.literal('style_line'),
    from: recipeAnchorSchema,
    to: recipeAnchorSchema,
    /** A point the line curves through (else straight). */
    via: recipeAnchorSchema.optional(),
    /** Name of the new piece (default from where it lies: yoke, side panel, lower panel). */
    name: z.string().trim().min(1).max(60).optional(),
  }),
  /** Slash and pivot a dart to a point on a seam (`fraction` < 1 leaves part of it where it was). */
  z.object({
    ...base,
    op: z.literal('move_dart'),
    /** Which dart: its index among the piece's darts (0 = first), or its label. */
    dart: z.union([z.number().int().min(0).max(9), z.string().trim().min(1).max(40)]),
    to: recipeAnchorSchema,
    fraction: z.number().min(0.1).max(1).default(1),
  }),
  /** Slash and spread along a seam (flare / gathers), the amount shared by the slashes. */
  z.object({
    ...base,
    op: z.literal('add_fullness'),
    seam: z.string().trim().min(1).max(40),
    amountMm: z.number().min(5).max(1500),
    slashes: z.number().int().min(1).max(8).default(3),
  }),
  /** Cut the whole piece instead of half on the fold, so its two sides can differ. */
  z.object({ ...base, op: z.literal('unfold') }),
  /** Redraw a seam (hem, neckline) through anchored points, its ends staying where they are. */
  z.object({
    ...base,
    op: z.literal('reshape'),
    seam: z.string().trim().min(1).max(40),
    through: z.array(recipeAnchorSchema).min(1).max(6),
  }),
  /** A button stand, grown-on placket or wrap overlap on a straight edge (centre front). */
  z.object({
    ...base,
    op: z.literal('extension'),
    seam: z.string().trim().min(1).max(40),
    kind: z.enum(['button_stand', 'grown_on_placket', 'wrap']),
    widthMm: z.number().min(5).max(300).optional(),
  }),
  /**
   * G5 part 2: a panel sewn along a line of the piece — a gathered ruffle, a cascade (a circular
   * flounce narrowing towards its end) or a godet (a flared wedge set into a slit up from the hem).
   */
  z.object({
    ...base,
    op: z.literal('add_panel'),
    kind: z.enum(['ruffle', 'cascade', 'godet']),
    /** The line it is sewn along (a godet: from the top of its slit down to the hem). */
    from: recipeAnchorSchema,
    to: recipeAnchorSchema,
    /** Ruffle / cascade: finished width; godet: width added at the hem. */
    depthMm: z.number().min(20).max(1500),
    /** Ruffle: fabric length ÷ line length. */
    gather: z.number().min(1).max(4).default(2),
    name: z.string().trim().min(1).max(60).optional(),
  }),
  /** Join another piece onto this one along a seam (a yoke back onto its body…). */
  z.object({
    ...base,
    op: z.literal('join'),
    with: z.string().trim().min(1).max(60),
    seam: z.string().trim().min(1).max(40),
    withSeam: z.string().trim().min(1).max(40),
  }),
]);
export type RecipeStep = z.infer<typeof recipeStepSchema>;
export type RecipeStepInput = z.input<typeof recipeStepSchema>;

export const recipeSchema = z
  .array(recipeStepSchema)
  .max(30)
  .refine((r) => new Set(r.map((s) => s.id)).size === r.length, 'step ids must be unique');
