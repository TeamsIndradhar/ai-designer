import { z } from 'zod';

import { designComponentSchema } from './component.js';
import { constraintSchema } from './constraint.js';
import { markupsSchema } from './markup.js';
import { materialChoiceSchema, materialsSchema } from './material.js';
import { patternSpecSchema } from './pattern-spec.js';
import { designSourceSchema, patternPieceSchema } from './pattern.js';
import { designRelationshipSchema } from './relationship.js';
import { trimsSchema } from './trim.js';

export const SCHEMA_VERSION = '1.0.0';

export const semverSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/, { message: 'Use a version like 1.0.0' });

export const StateOrigins = ['template', 'user', 'ai', 'import', 'duplicate'] as const;

export const stateProvenanceSchema = z.object({
  createdFrom: z.enum(StateOrigins),
  templateKey: z.string().max(80).nullable().default(null),
  /** Revision this state was copied from, if any. */
  sourceRevisionId: z.string().max(200).nullable().default(null),
});

/**
 * The root snapshot stored in `WorkingCopy.state` and `DesignRevision.snapshot` (I12).
 * It is the source of truth: images, SVG and 3D are derived from it.
 */
export const garmentDesignStateSchema = z.looseObject({
  schemaVersion: semverSchema,
  /** Family, e.g. `shirt`, `tshirt`. */
  garmentType: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  /** Registered category key, or null while unknown (DSN-003). */
  garmentCategory: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/)
    .nullable()
    .default(null),
  components: z.array(designComponentSchema).default([]),
  relationships: z.array(designRelationshipSchema).default([]),
  constraints: z.array(constraintSchema).default([]),
  annotationsRef: z.string().max(200).nullable().default(null),
  /** Descriptive data; never manufacturing evidence unless explicitly designated (DSN-007). */
  metadata: z.record(z.string(), z.json()).default({}),
  provenance: stateProvenanceSchema,
  /** Flat pattern pieces of the components (ADR-056); absent on designs made before. */
  patternPieces: z.array(patternPieceSchema).optional(),
  /** Pattern-first designs (ADR-058): the drafting input the pieces are generated from. */
  patternSpec: patternSpecSchema.optional(),
  /** Images the design was started from (AI analysis, ADR-056). */
  sources: z.array(designSourceSchema).max(30).optional(),
  /** Sketch markups on the pieces, waiting to be applied (ADR-082). */
  markups: markupsSchema.optional(),
  /** Trims on the pieces: lace, piping, braid, ruffles… (ADR-083). */
  trims: trimsSchema.optional(),
  /** Materials it is made of: fabrics, buttons, zips, labels… (R5, ADR-097). */
  materials: materialsSchema.optional(),
  /** The look's model and the closures chosen from the materials (R5, ADR-097). */
  materialChoice: materialChoiceSchema.optional(),
});
export type GarmentDesignState = z.infer<typeof garmentDesignStateSchema>;
export type GarmentDesignStateInput = z.input<typeof garmentDesignStateSchema>;

export function parseDesignState(input: unknown): GarmentDesignState {
  return garmentDesignStateSchema.parse(input);
}
