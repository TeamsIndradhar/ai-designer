import type { GarmentDesignState, PatternPiece } from '@ai-designer/garment-model';
import { pieceDimensions, sewingOrder } from '@ai-designer/pattern-model';

import { fabricRules, type LookFabric } from './fabric.js';
import { patternSection } from './techpack-pattern.js';
import { surfaceLines, trimLines } from './techpack-surface.js';

/**
 * Look preview (ADR-064): how the garment would look when it is actually cut and sewn from the
 * pattern pieces on screen. **The patterns are the only input** — the pattern sheet image and a
 * description built from the patterns and the pattern settings (pieces with sizes and seam lengths,
 * which pieces were edited, finished measurements, how they are sewn together). The original sketch,
 * reference photos and the AI's reading of them are never sent: the designer edits the patterns, and
 * the look must show the edited patterns, even when that differs from where the design started.
 *
 * - **model** — the outfit worn by a real model, from the views the user chose
 *   (front, back, left, right), in the design's colours, prints and fabrics (ADR-079: the coloured
 *   flat and fabric pictures are passed too), else a plain neutral fabric;
 * - **sketch** — a flat technical line drawing of one garment on its own: black lines only, no
 *   colour, no person, dummy or hanger; front or back. A set gets one drawing per garment.
 *
 * Within one look, the first drawing made is passed back (it was itself drawn from the patterns) so
 * the other views show the same garment.
 */

export type LookView = 'front' | 'back' | 'left' | 'right';
/** `mannequin`: on a dress form (tech pack look page, ADR-085). */
export type LookStyle = 'model' | 'sketch' | 'mannequin';

export const LOOK_VIEW_TITLES: Record<LookView, string> = {
  front: 'Front view',
  back: 'Back view',
  left: 'Left side view',
  right: 'Right side view',
};

const FACING: Record<LookView, string> = {
  front: 'FRONT view — facing the viewer',
  back: 'BACK view — seen from behind',
  left: 'LEFT SIDE view — profile showing the left side',
  right: 'RIGHT SIDE view — profile showing the right side',
};

const WEARER: Record<string, string> = {
  women: 'an adult woman fashion model',
  men: 'an adult man fashion model',
  girls: 'a girl model',
  boys: 'a boy model',
};

const cm = (mm: number) => (mm / 10).toFixed(1);

/** The model chosen for the look (R5) → the audience it stands for. */
const MODEL_AUDIENCE: Record<string, string> = {
  female: 'women',
  male: 'men',
  girl: 'girls',
  boy: 'boys',
};

export function wearer(state: GarmentDesignState): string {
  const spec = state.patternSpec as { audience?: string; size?: string } | undefined;
  const chosen = state.materialChoice?.model ? MODEL_AUDIENCE[state.materialChoice.model] : null;
  const who = WEARER[chosen ?? spec?.audience ?? ''] ?? 'a fashion model';
  const age =
    spec?.size && /^\d+y$/.test(spec.size) ? ` aged about ${parseInt(spec.size, 10)}` : '';
  return `${who}${age}`;
}

/**
 * Each piece with its size, cut, seam lengths and whether the designer edited it — the shapes the
 * garment is sewn from, in words (the pattern sheet shows them as a picture).
 */
export function lookPieceList(
  state: GarmentDesignState,
  pieces: readonly PatternPiece[] = state.patternPieces ?? [],
): string {
  return pieces
    .map((p) => {
      const d = pieceDimensions(p);
      const seams = d.edges.length
        ? `; seams: ${d.edges.map((e) => `${e.label} ${cm(e.length)}`).join(', ')} cm`
        : '';
      return `- ${p.name}: ${cm(d.width)} × ${cm(d.height)} cm, cut ${p.cutQuantity}${p.foldLine ? ' on the fold' : ''}${p.mirrored ? ' (mirrored pair)' : ''}${seams}${p.source === 'user' ? ' — EDITED by the designer' : ''}`;
    })
    .join('\n');
}

/**
 * What the patterns say about the garment: garments, wearer and size, the pattern settings and the
 * finished measurements. For one garment of a set, only that garment's settings.
 */
export function lookPatternFacts(state: GarmentDesignState, garmentName?: string | null): string {
  const section = patternSection(state);
  if (!section) return '';
  const set = section.garments.length > 1;
  const mine = (label: string) =>
    !set || !garmentName ? true : label.startsWith(`${garmentName} · `);
  const strip = (label: string) =>
    set && garmentName ? label.replace(`${garmentName} · `, '') : label;
  const who = `${section.audience}, size ${section.size}`;
  const garments = garmentName
    ? `${garmentName} for ${who}${set ? ` (one garment of a set of ${section.garments.map((g) => g.name.toLowerCase()).join(' and ')})` : ''}.`
    : set
      ? `A set of ${section.garments.map((g) => g.name.toLowerCase()).join(' and ')} for ${who}.`
      : `${section.garments[0]?.name ?? 'Garment'} for ${who}.`;
  const style = section.style
    .filter((s) => mine(s.label))
    .map((s) => `${strip(s.label)}: ${s.value}`);
  const finished = section.finished
    .filter((f) => mine(f.label))
    .map((f) => `${strip(f.label).toLowerCase()} ${cm(f.valueMm)} cm`);
  return [
    garments,
    style.length ? `Pattern settings: ${style.join('; ')}.` : null,
    finished.length ? `Finished measurements: ${finished.join(', ')}.` : null,
    `Seam allowance ${cm(section.seamAllowanceMm)} cm, hem allowance ${cm(section.hemAllowanceMm)} cm (not visible on the finished garment).`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** How the pieces are sewn together (for the whole design; null when it cannot be derived). */
function assembly(state: GarmentDesignState): string | null {
  if (!state.patternSpec || !state.patternPieces?.length) return null;
  try {
    const steps = sewingOrder({
      patternSpec: state.patternSpec,
      components: state.components,
      patternPieces: state.patternPieces,
    });
    return steps.length
      ? steps
          .slice(0, 16)
          .map((s) => `${s.step}. ${s.title}: ${s.detail}`)
          .join('\n')
      : null;
  } catch {
    return null;
  }
}

export interface LookPromptInput {
  state: GarmentDesignState;
  style: LookStyle;
  /** A view of this garment already drawn from the patterns, passed back (the first one drawn). */
  reference: LookView | null;
  /**
   * Line sketch of one garment of a set: its name and its pieces (the pattern sheet then shows only
   * those). Omit for the whole design.
   */
  garment?: { name: string; pieces: readonly PatternPiece[]; ofSet: boolean } | null;
  /**
   * Model looks with colours (ADR-079): whether the coloured flat is passed (after the sheet) and
   * how many fabric pictures follow the other references. `cloth` says what each of those pictures
   * shows and what was read from it (ADR-130); its pictures add up to `fabrics`.
   */
  colours?: { flat: boolean; fabrics: number; cloth?: readonly LookFabric[] } | null;
  /** Photo presets (tech pack, ADR-085): pose and background of a model or mannequin look. */
  presentation?: { pose?: string; background?: string } | null;
  /**
   * Closures chosen from the materials (R5): their names, and whether a picture of each follows the
   * fabric pictures (buttons first, then the zip).
   */
  closures?: {
    buttons?: { name: string; picture: boolean };
    zip?: { name: string; picture: boolean };
  } | null;
}

const POSE: Record<string, string> = {
  standing_front: 'natural relaxed standing pose',
  three_quarter: 'standing, turned three-quarter to the camera',
  walking: 'walking towards the camera',
};
const BACKDROP: Record<string, string> = {
  studio_white: 'plain white studio background',
  light_grey: 'plain light grey background',
  lifestyle: 'soft, out-of-focus lifestyle setting',
};

export function lookPrompt(view: LookView, input: LookPromptInput): string {
  const { state, garment } = input;
  const pieces = garment?.pieces ?? state.patternPieces ?? [];
  const single = garment?.ofSet ? garment.name : null;
  const name = garment?.name.toLowerCase() ?? 'garment';
  const edited = pieces.filter((p) => p.source === 'user').map((p) => p.name);
  const steps = garment?.ofSet ? null : assembly(state);
  const photo = input.style !== 'sketch';
  const colours = photo ? surfaceLines(state) : [];
  const cloth = photo ? (input.colours?.cloth ?? []) : [];
  const pictured = cloth.flatMap((f) => f.pictures.map((kind) => ({ f, kind })));
  const pose = POSE[input.presentation?.pose ?? ''] ?? POSE['standing_front']!;
  const backdrop = BACKDROP[input.presentation?.background ?? ''] ?? 'plain light grey background';
  // Trims (ADR-083) are part of the garment in both styles; only this garment's pieces.
  const own = new Set(pieces.map((p) => p.pieceId));
  const trims = trimLines({
    patternPieces: [...pieces],
    trims: (state.trims ?? []).filter((t) => own.has(t.pieceId)),
  });
  const n = { i: 1 };
  const next = () => n.i++;
  const refs = [
    `Reference image ${next()} is the PATTERN SHEET: the flat pattern pieces ${garment?.ofSet ? `of the ${name}` : 'of the garment'}, with their names, cut quantity and size. These pieces are cut from fabric and sewn together — the garment you draw is exactly what they make: silhouette, lengths, widths, flare, sleeve and leg shape, neckline, collar, pockets and every seam come from these pieces and nothing else.`,
    photo && input.colours?.flat
      ? `Reference image ${next()} is the COLOURED FLAT: the same garment drawn flat from these patterns in its colours and prints${trims.length ? ', with its trims' : ''}. ${pictured.length ? 'Take only WHICH PART is made of which fabric or colour from it. It is a simplified drawing: where it shows a fabric picture, take the cloth itself from the fabric pictures and the FABRIC section, and never copy its repeats.' : 'Take the colour, print and its scale and direction, and which parts have a contrast colour, from it;'}${pictured.length ? ' The' : ' the'} shape still comes from the pattern sheet.`
      : null,
    input.reference
      ? `Reference image ${next()} is the ${input.reference.toUpperCase()} view already drawn from these same patterns: keep the same garment, proportions${photo ? ', fabric and model' : ' and line style'}.`
      : null,
    ...pictured.map(({ f, kind }) =>
      kind === 'swatch'
        ? `Reference image ${next()} is a FABRIC SWATCH of ${f.name ?? 'the fabric'} (${f.where}): a small smooth sample of the cloth, for its colour, print, weave and texture.`
        : `Reference image ${next()} is a PHOTO of ${f.name ?? 'the fabric'} (${f.where})${f.reading && f.reading.photo !== 'flat' ? `, ${f.reading.photo}` : ''}: use it to understand the cloth, not as a print.`,
    ),
    photo && input.colours?.fabrics && !pictured.length
      ? `Reference image${input.colours.fabrics > 1 ? 's' : ''} ${Array.from({ length: input.colours.fabrics }, next).join(', ')} ${input.colours.fabrics > 1 ? 'are the fabric pictures' : 'is the fabric picture'}: make the garment from this fabric (its colour, print, weave and texture) where the colours below say so.`
      : null,
    ...(photo
      ? (['buttons', 'zip'] as const).map((k) => {
          const c = input.closures?.[k];
          if (!c) return null;
          const what = k === 'buttons' ? 'buttons' : 'zip';
          return c.picture
            ? `Reference image ${next()} is the ${what.toUpperCase()} to use (${c.name}): draw exactly ${k === 'buttons' ? 'these buttons' : 'this zip'} where the patterns put ${k === 'buttons' ? 'buttons' : 'the zip'} — their colour, material and size.`
            : null;
        })
      : []),
  ].filter(Boolean);
  const closureText = photo
    ? (['buttons', 'zip'] as const)
        .map((k) =>
          input.closures?.[k]
            ? `${k === 'buttons' ? 'Buttons' : 'Zip'}: ${input.closures[k]!.name}`
            : null,
        )
        .filter(Boolean)
    : [];
  const look =
    input.style === 'sketch'
      ? [
          `View: ${FACING[view]} of the ${name} laid out flat.`,
          `Draw it as a technical flat: the ${name} ON ITS OWN, laid flat and symmetrical, plain black outlines on a white background. Seams and topstitching as fine dashed lines; buttons, pockets, plackets, darts, pleats and gathers drawn exactly where the patterns put them.`,
          'BLACK LINES ONLY: no colour, no fill, no fabric texture or print, no shading. NO person, NO model, NO mannequin or dress form, NO hanger, NO body parts.',
        ]
      : input.style === 'mannequin'
        ? [
            `View: ${FACING[view]}. The garment is dressed on a neutral matte dress form (tailor's mannequin) sized for ${wearer(state).replace(/ fashion model| model/, '')}, no head, no arms, on a stand, whole garment in frame, centred.`,
            `Make it a realistic product photograph: soft even studio light, ${backdrop}. NO person, NO face, NO hands. The garment hangs and drapes on the form exactly as these pieces make it${colours.length ? `, in exactly these colours, prints and fabrics (per part where given; a part not listed is like the whole garment):\n${colours.map((l) => `- ${l}`).join('\n')}` : '. The fabric is a plain, solid, neutral off-white with no print or pattern.'}`,
          ]
        : [
            `View: ${FACING[view]}. The garment is worn by ${wearer(state)}, full body from head to feet in frame, centred, ${pose}.`,
            colours.length
              ? `Make it a realistic fashion photograph: a real person (not a mannequin or dress form), soft even studio light, ${backdrop}. The garment fits and drapes exactly as these pieces make it, in exactly these colours, prints and fabrics (per part where given; a part not listed is like the whole garment):\n${colours.map((l) => `- ${l}`).join('\n')}`
              : `Make it a realistic fashion photograph: a real person (not a mannequin or dress form), soft even studio light, ${backdrop}. The fabric is a plain, solid, neutral off-white with no print or pattern (fabric and colour are not part of the patterns); the garment fits and drapes exactly as these pieces make it.`,
          ];
  return [
    input.style === 'sketch'
      ? `Draw the ${name} made by cutting and sewing these pattern pieces.${single ? ` The design is a set; draw ONLY the ${name} — no other garment.` : ''}`
      : input.style === 'mannequin'
        ? 'Show the garment that is made by cutting and sewing these pattern pieces, dressed on a dress form.'
        : 'Show the garment that is made by cutting and sewing these pattern pieces, as it looks when worn.',
    'The patterns are the only source: there is no sketch or photo. The designer has edited them, so draw what the pieces make — do not fall back on a typical garment of this kind.',
    lookPatternFacts(state, single),
    `Pattern pieces (seam line sizes):\n${lookPieceList(state, pieces)}`,
    edited.length
      ? `Edited by hand — their changed shape must be visible in the garment: ${edited.join(', ')}.`
      : null,
    steps ? `How the pieces are sewn together:\n${steps}` : null,
    refs.join('\n'),
    ...look,
    fabricRules(cloth),
    closureText.length ? `Closures (from the materials): ${closureText.join('; ')}.` : null,
    trims.length
      ? `Trims — draw each one exactly where it is listed, at its width${photo ? ' and in its colour' : ' (lines only)'}; they are sewn on, part of the garment:\n${trims.map((l) => `- ${l}`).join('\n')}`
      : null,
    'Do not add details that are not in the patterns. No text, labels, logos or watermarks.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
