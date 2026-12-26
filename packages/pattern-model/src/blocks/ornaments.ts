import type { Ornament } from '@ai-designer/garment-model';

import { type DraftPiece, mark, Outline, P, piece, rect } from './geom.js';
import { resolveAnchor } from './recipe.js';
import type { Ctx } from './resolve.js';

/**
 * Sculptural trims (G6 part 2, ADR-113): bows, rosettes, fabric flowers and loose petals — an
 * approximate set of pieces each, a placement mark (`<kind> [<id>]`) on the piece they are sewn
 * on, always `needs_review` (made and placed on the toile).
 */

interface PartLike {
  pieces: DraftPiece[];
}
export interface OrnamentPart {
  key: string;
  name: string;
  pieces: DraftPiece[];
}

export const ORNAMENT_KINDS = ['bow', 'rosette', 'flower', 'petals'] as const;

const ROLE = { self: 'main', sheer: 'sheer', contrast: 'contrast' } as const;
const NAME = { bow: 'Bow', rosette: 'Rosette', flower: 'Fabric flower', petals: 'Petals' } as const;

/** A petal: a pointed oval (w wide, h long), base at the top. */
function petal(w: number, h: number) {
  const n = 16;
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const t = (Math.PI * i) / n;
    return P((w / 2) * Math.sin(t) * Math.sin(t / 2 + 0.3), -h / 2 + (h / 2) * (1 - Math.cos(t)));
  });
  const o = new Outline(P(0, -h / 2));
  o.poly(
    'edge',
    pts.slice(1).map((q) => P(q.x, q.y)),
  );
  o.poly(
    'edge',
    [...pts]
      .reverse()
      .slice(1, -1)
      .map((q) => P(-q.x, q.y)),
  );
  return o.close('edge');
}

export function draftOrnaments(ctx: Ctx, parts: readonly PartLike[]): OrnamentPart[] {
  const list: Ornament[] = ctx.style.ornaments ?? [];
  const out: OrnamentPart[] = [];
  for (const o of list) {
    const where = parts.find((pt) => pt.pieces.some((p) => p.template === o.piece));
    const base = where?.pieces.find((p) => p.template === o.piece);
    if (!where || !base) {
      ctx.notes.push(`${NAME[o.kind]}: the garment has no piece "${o.piece}" to sew it on`);
      continue;
    }
    const at = resolveAnchor(ctx, base, o.at);
    if (typeof at === 'string') {
      ctx.notes.push(`${NAME[o.kind]}: ${at}`);
      continue;
    }
    // The placement mark on the piece it is sewn on.
    const k = where.pieces.indexOf(base);
    where.pieces[k] = {
      ...base,
      markings: [...base.markings, mark('drill', [at], `${o.kind} [${o.id}]`)],
    };
    const S = o.sizeMm;
    const tpl = (part: string) => `${o.piece}~${o.id}${part ? `_${part}` : ''}`;
    const common = {
      fabricRole: ROLE[o.fabric],
      status: 'needs_review' as const,
      inputs: { ornament: ORNAMENT_KINDS.indexOf(o.kind), size: S, count: o.count },
    };
    const pieces: DraftPiece[] = [];
    const strip = (name: string, part: string, L: number, w: number, cut: number, note: string) =>
      piece(
        tpl(part),
        name,
        rect(Math.round(L), Math.round(w * 2), ['top', 'end', 'bottom', 'end_b']),
        {
          ...common,
          cutQuantity: cut,
          foldLine: { from: P(0, w), to: P(L, w) },
          grainline: { from: P(20, w), to: P(Math.max(30, L - 20), w) },
          notes: [note, 'Approximate: make it on the toile and adjust'],
        },
      );
    if (o.kind === 'bow') {
      pieces.push(
        strip(
          'Bow loops',
          '',
          S * 2.2,
          S * 0.45,
          1,
          `Fold, seam into a loop, pinch at the centre: a ${S} mm bow`,
        ),
        strip(
          'Bow tails',
          'tails',
          S * 1.3,
          S * 0.3,
          2,
          'Cut 2; fold, seam, cut the ends at an angle',
        ),
        strip('Bow knot', 'knot', S * 0.4, S * 0.15, 1, 'Wrap round the centre of the loops'),
      );
    } else if (o.kind === 'rosette') {
      pieces.push(
        strip(
          'Rosette strip',
          '',
          S * 6,
          S * 0.45,
          1,
          `Fold lengthwise, gather the raw edge and roll into a ${S} mm rosette`,
        ),
      );
    } else {
      const pw = o.kind === 'flower' ? S * 0.45 : S * 0.35;
      const ph = o.kind === 'flower' ? S * 0.55 : S * 0.5;
      pieces.push(
        piece(tpl(''), o.kind === 'flower' ? 'Flower petal' : 'Petal', petal(pw, ph), {
          ...common,
          cutQuantity: Math.min(48, o.count * 2),
          grainline: { from: P(0, -ph * 0.3), to: P(0, ph * 0.3) },
          notes: [
            `Cut ${o.count * 2} (${o.count} petals, lined); turn, press, pleat the base`,
            'Approximate: make it on the toile and adjust',
          ],
        }),
      );
      if (o.kind === 'flower')
        pieces.push(
          strip(
            'Flower centre',
            'centre',
            S * 0.9,
            S * 0.12,
            1,
            'Gather and coil into the flower centre',
          ),
        );
    }
    out.push({ key: `ornament_${o.id}`, name: NAME[o.kind], pieces });
  }
  return out;
}

/** The main body pieces of a single garment (what a drape or an ornament can go on). */
export function bodyPieces(draft: {
  parts: readonly { pieces: readonly Pick<DraftPiece, 'template' | 'name'>[] }[];
}): { template: string; name: string }[] {
  const re =
    /^(front|back|bodice_front|bodice_back|skirt_front|skirt_back|trouser_front|trouser_back|sleeve)$/;
  return draft.parts
    .flatMap((p) => p.pieces)
    .filter((p) => re.test(p.template))
    .map((p) => ({ template: p.template, name: p.name }));
}
