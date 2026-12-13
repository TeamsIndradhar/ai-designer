import type { PatternAudience, TextileItem } from '@ai-designer/garment-model';

import { type DraftPiece, mark, P, piece, rect } from './geom.js';
import type { Ctx } from './resolve.js';

/**
 * G4 (ADR-107): small pieces of Indian garments — the kurta half placket, the choli back ties
 * (dori) and the bust cups' placement.
 */

/** Half placket strip for a kurta neck: folded in half, one each side of the slit. */
export function draftNeckPlacket(ctx: Ctx, length: number): DraftPiece {
  void ctx;
  const w = 2 * 25 + 20;
  const h = Math.round(length + 20);
  return piece('neck_placket', 'Neck placket', rect(w, h, ['top', 'side', 'bottom', 'side_b']), {
    cutQuantity: 2,
    grainline: { from: P(w / 2, 15), to: P(w / 2, h - 15) },
    markings: [mark('fold', [P(w / 2, 0), P(w / 2, h)], 'fold')],
    notes: [
      'Cut 2 (left and right); interface; finished 25 mm wide',
      'Right placket over left (women) / left over right (men); box-stitch the base',
    ],
    inputs: { length, width: 25 },
  });
}

/** Choli back ties (dori): rouleau tubes, two at the top and two at the hem, latkans at the ends. */
export function draftDori(ctx: Ctx): DraftPiece {
  const w = 30;
  const h = ctx.kids ? 320 : 450;
  return piece('dori', 'Dori (back ties)', rect(w, h, ['top', 'side', 'bottom', 'side_b']), {
    cutQuantity: 4,
    grainline: { from: P(w / 2, 15), to: P(w / 2, h - 15) },
    markings: [
      mark('placement', [P(5, h - 10), P(w - 5, h - 10)], '4 latkans (tassels on the dori ends)'),
    ],
    notes: [
      'Cut 4 on the bias; fold, stitch and turn to a 6 mm rouleau',
      'Sew two into the centre back edges at the top and two at the hem',
    ],
    inputs: { length: h },
  });
}

/** Where sewn-in bust cups sit on the choli front (centred on the bust point). */
export function cupsMark(ctx: Ctx) {
  const bx = ctx.m.bust_span / 2;
  const by = ctx.m.bust_depth;
  const r = ctx.kids ? 40 : 60;
  return mark('placement', [P(bx - r, by), P(bx + r, by)], 'bust cups (pair, sewn to the lining)');
}

/**
 * G4 part 2 (ADR-108): the usual finished size of a dupatta or saree for a wearer, when the spec
 * does not give one — a starting point to edit (dupatta 2.25 × 1 m, saree 5.5 × 1.15 m; children
 * smaller).
 */
export function textileSize(
  t: Pick<TextileItem, 'kind' | 'lengthMm' | 'widthMm'>,
  audience: PatternAudience,
): { lengthMm: number; widthMm: number } {
  const kids = audience === 'girls' || audience === 'boys';
  const usual =
    t.kind === 'saree'
      ? kids
        ? { lengthMm: 4000, widthMm: 1000 }
        : { lengthMm: 5500, widthMm: 1150 }
      : kids
        ? { lengthMm: 1500, widthMm: 700 }
        : { lengthMm: 2250, widthMm: 1000 };
  return { lengthMm: t.lengthMm ?? usual.lengthMm, widthMm: t.widthMm ?? usual.widthMm };
}
