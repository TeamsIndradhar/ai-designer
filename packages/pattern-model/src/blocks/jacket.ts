import type { BodiceResult } from './bodice.js';
import {
  type DraftPiece,
  edgeLength,
  mark,
  Outline,
  P,
  piece,
  polyLength,
  quadPts,
  rect,
  solve,
} from './geom.js';
import type { Ctx } from './resolve.js';

/**
 * Jacket and top details (ADR-061): hood, separate front facing (notched lapel, zip fronts), knit
 * rib bands, kangaroo pocket, linings, shirt button placket and sleeve plackets.
 */

const len = (p: DraftPiece, edge: string) => {
  const e = p.edges.find((x) => x.name === edge);
  return e ? edgeLength(p.outline, e) : 0;
};

/** Two-piece hood (side pieces, seam over the crown) drafted to the half neckline. */
export function draftHood(ctx: Ctx, b: BodiceResult): DraftPiece[] {
  const half = b.frontNeck + b.backNeck;
  const H = ctx.kids ? 290 : 350;
  const neckCurve = (D: number) => quadPts(P(0, H), P(D * 0.55, H + 10), P(D, H - 25), 10);
  const D = solve((d) => polyLength([P(0, H), ...neckCurve(d)]), half, 60, 600);
  const o = new Outline(P(0, H));
  o.poly('neck', neckCurve(D));
  o.quad('back', P(D + 35, H * 0.45), P(D * 0.8, 30), 12);
  o.quad('back', P(D * 0.45, -12), P(25, 0), 8);
  o.line('front', P(0, 30));
  const shape = o.close('front');
  const pieces = [
    piece('hood', 'Hood', shape, {
      cutQuantity: 2,
      mirrored: true,
      grainline: { from: P(D * 0.4, 60), to: P(D * 0.4, H - 40) },
      notches: [P(D * 0.5, H + 4)],
      notes: ['Cut 2 (pair); centre seam over the crown; front edge hemmed or with a casing'],
      inputs: { neckline: half, height: H, depth: D },
    }),
  ];
  if (ctx.style.lining)
    pieces.push({
      ...pieces[0]!,
      template: 'hood_lining',
      name: 'Hood lining',
      fabricRole: 'lining',
      notes: ['Cut 2 (pair) in lining'],
    });
  return pieces;
}

/** Separate front facing: follows the lapel for notched collars, a strip for zip fronts. */
export function draftFrontFacing(ctx: Ctx, b: BodiceResult, front: DraftPiece): DraftPiece {
  const ext = b.extension;
  // The facing reaches past the buttons (a double-breasted front overlaps far past CF, G7).
  const fw = Math.max(ctx.kids ? 55 : 75, ext + (ctx.kids ? 35 : 50));
  const hemY = b.frontHemY;
  if (b.lapel) {
    const neck = b.frontNeckPts; // gorge → HPS
    const hps = neck[neck.length - 1]!;
    const o = new Outline(hps);
    o.line('shoulder', P(hps.x + (ctx.kids ? 25 : 35), hps.y + 12));
    o.line('inner', P(-ext + fw, b.lapel.breakY + 60));
    o.line('inner', P(-ext + fw, hemY));
    o.line('hem', P(-ext, hemY));
    o.line('front_edge', P(-ext, b.lapel.breakY));
    o.poly('lapel', b.lapel.edge.slice(1));
    o.line('gorge', b.lapel.gorge);
    o.poly('neck', neck.slice(1, -1));
    return piece('front_facing', 'Front facing', o.close('neck'), {
      cutQuantity: 2,
      mirrored: true,
      grainline: { from: P(-ext + fw * 0.4, b.lapel.breakY), to: P(-ext + fw * 0.4, hemY - 40) },
      notes: ['Cut 2 (pair) in fabric + interfacing; the lapel is the facing side'],
    });
  }
  const top = front.outline.reduce((m, p) => (Math.abs(p.x) < 1 ? Math.min(m, p.y) : m), Infinity);
  const y0 = Number.isFinite(top) ? top : 0;
  return piece(
    'front_facing',
    'Front facing',
    rect(fw, hemY - y0, ['top', 'inner', 'hem', 'front_edge']),
    {
      cutQuantity: 2,
      mirrored: true,
      grainline: { from: P(fw / 2, 20), to: P(fw / 2, hemY - y0 - 20) },
      notes: ['Cut 2 (pair) + interfacing; covers the zip tape'],
    },
  );
}

/** Knit rib bands: hem band (85 % of the hem) and cuffs (on the sleeve hem). */
export function draftRibBands(
  ctx: Ctx,
  pieces: { front: DraftPiece; back: DraftPiece; sleeve?: DraftPiece },
): DraftPiece[] {
  const h = ctx.kids ? 45 : 65;
  const fold = (L: number, name: string, template: string, n: number, note: string) =>
    piece(template, name, rect(Math.round(L), h * 2, ['long', 'end', 'long_b', 'end_b']), {
      cutQuantity: n,
      fabricRole: 'rib',
      foldLine: { from: P(0, h), to: P(Math.round(L), h) },
      grainline: { from: P(Math.round(L) / 2 - 20, h), to: P(Math.round(L) / 2 + 20, h) },
      notes: [note],
    });
  // Each piece is half the front / back (on the fold or cut as a pair).
  const fHem = 2 * (len(pieces.front, 'hem') + len(pieces.front, 'hem_ext'));
  const bHem = 2 * len(pieces.back, 'hem');
  const out = [
    fold(
      (fHem + bHem) * 0.85,
      'Hem rib',
      'rib_hem',
      1,
      'Rib knit, ribs vertical; 85 % of the hem, stretched evenly',
    ),
  ];
  if (pieces.sleeve) {
    const sHem = len(pieces.sleeve, 'hem');
    out.push(
      fold(
        Math.max(ctx.m.wrist + 20, sHem * 0.75),
        'Cuff rib',
        'rib_cuff',
        2,
        'Rib knit; seam into a loop, fold in half',
      ),
    );
  }
  return out;
}

/** Kangaroo pocket (hoodies): one patch across the front, side openings. */
export function draftKangaroo(ctx: Ctx): DraftPiece {
  const w = ctx.kids ? 120 : 175; // half width (on the fold)
  const h = ctx.kids ? 160 : 220;
  const slope = ctx.kids ? 45 : 65;
  const o = new Outline(P(0, 0));
  o.line('top', P(w - slope, 0))
    .line('opening', P(w, h * 0.7))
    .line('side', P(w, h))
    .line('bottom', P(0, h));
  return piece('kangaroo_pocket', 'Kangaroo pocket', o.close('cf'), {
    cutQuantity: 1,
    foldLine: { from: P(0, 0), to: P(0, h) },
    grainline: { from: P(30, 20), to: P(30, h - 20) },
    notes: ['Cut 1 on the fold; hem the slanted openings, topstitch to the front'],
  });
}

/** Linings: front (less the facing), back with a CB ease pleat, sleeves. */
export function draftLinings(ctx: Ctx, pieces: DraftPiece[]): DraftPiece[] {
  return pieces.map((p) => ({
    ...p,
    template: `lining_${p.template}`,
    name: `${p.name} lining`,
    fabricRole: 'lining',
    markings: [],
    notches: p.notches,
    notes: [
      p.template === 'front' || p.template === 'bodice_front'
        ? 'Cut in lining; trim the facing width off the front edge (+ seam allowance)'
        : p.template.includes('back')
          ? 'Cut in lining with a 20 mm ease pleat at CB'
          : 'Cut in lining',
    ],
  }));
}

/** Separate button placket for shirts (left front). */
export function draftButtonPlacket(ctx: Ctx, b: BodiceResult, front: DraftPiece): DraftPiece {
  const ext = b.extension || 15;
  const L = Math.round(len(front, 'front_edge') || b.frontHemY);
  const w = ext * 4;
  return piece(
    'button_placket',
    'Button placket',
    rect(w, L, ['top', 'side', 'bottom', 'side_b']),
    {
      cutQuantity: 1,
      grainline: { from: P(w / 2, 20), to: P(w / 2, L - 20) },
      markings: [
        mark('fold', [P(ext, 0), P(ext, L)], 'fold'),
        mark('fold', [P(ext * 3, 0), P(ext * 3, L)], 'fold'),
      ],
      notes: ['Cut 1 + interfacing; sewn to the left front, folded to 2 × extension wide'],
    },
  );
}

/** Sleeve plackets for shirt cuffs (tower placket + underlap binding), and the slit. */
export function draftSleevePlackets(ctx: Ctx): DraftPiece[] {
  const slit = ctx.kids ? 90 : 140;
  const w = ctx.kids ? 50 : 60;
  return [
    piece('sleeve_placket', 'Sleeve placket', rect(w, slit + 40), {
      cutQuantity: 2,
      mirrored: true,
      grainline: { from: P(w / 2, 10), to: P(w / 2, slit + 30) },
      notes: ['Tower placket; cut 2 (pair)'],
    }),
    piece('sleeve_underlap', 'Placket underlap', rect(30, slit * 2 + 20), {
      cutQuantity: 2,
      grainline: { from: P(15, 10), to: P(15, slit * 2) },
      notes: ['Binding for the underlap side of the slit'],
    }),
  ];
}

/** Slit length on the sleeve for the placket. */
export function sleeveSlit(ctx: Ctx): number {
  return ctx.kids ? 90 : 140;
}

/**
 * Hip welt (jetted) pockets on tailored fronts (G7, ADR-104): a welt and a pocketing bag per
 * pocket; the placement mark on the front is the welt line.
 */
export function draftJacketWelts(ctx: Ctx): DraftPiece[] {
  const n = ctx.style.pocketCount > 1 ? 2 : 1;
  const L =
    (ctx.kids
      ? 110
      : ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
        ? 115
        : 155) + 20;
  const welt = ctx.kids
    ? 10
    : ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
      ? 12
      : 15;
  const depth = ctx.kids
    ? 120
    : ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
      ? 130
      : 180;
  return [
    piece('jacket_welt', 'Hip welt', rect(L, welt * 4, ['long', 'end', 'long_b', 'end_b']), {
      cutQuantity: n,
      foldLine: { from: P(0, welt * 2), to: P(L, welt * 2) },
      grainline: { from: P(15, welt), to: P(L - 15, welt) },
      notes: [`Cut ${n} + interfacing; finished welt ${welt} mm`],
    }),
    piece(
      'welt_bag',
      'Hip pocket bag',
      rect(L + 20, depth * 2, ['top', 'side', 'bottom', 'side_b']),
      {
        cutQuantity: n,
        fabricRole: 'lining',
        foldLine: { from: P(0, depth), to: P(L + 20, depth) },
        grainline: { from: P(30, 30), to: P(30, depth * 2 - 30) },
        notes: ['Cut in pocketing; fold at the bottom'],
      },
    ),
  ];
}

/** Placement of the hip welts on the front: below the waist, centred between CF and side. */
export function jacketWeltMarks(ctx: Ctx, b: BodiceResult) {
  const L = ctx.kids
    ? 110
    : ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
      ? 115
      : 155;
  const waistY = 20 + ctx.m.back_length;
  const y =
    ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
      ? Math.min(waistY + (ctx.kids ? 10 : 20), b.frontHemY - (ctx.kids ? 45 : 70))
      : waistY + (ctx.kids ? 50 : 80);
  const x = ctx.kids ? 30 : 45;
  // Waistcoat welts slope a little down towards the side.
  const slope =
    ctx.style.jacketType === 'waistcoat' || ctx.style.jacketType === 'nehru'
      ? ctx.kids
        ? 8
        : 14
      : 0;
  return [
    mark(
      'placement',
      [P(x, y), P(x + L, y + slope)],
      ctx.style.pocketCount > 1 ? 'hip welt pocket (both fronts)' : 'hip welt pocket (left front)',
    ),
  ];
}

/** Waistcoat back belt (G7): two straps sewn into the side seams, joined at CB with a buckle. */
export function draftBackBelt(ctx: Ctx, b: BodiceResult): DraftPiece {
  const half = Math.round((ctx.m.waist + ctx.ease.waist) / 4);
  const L = Math.round(half * 0.7);
  const w = ctx.kids ? 20 : 30;
  void b;
  return piece('back_belt', 'Back belt', rect(L, w * 2, ['long', 'end', 'long_b', 'end_b']), {
    cutQuantity: 2,
    foldLine: { from: P(0, w), to: P(L, w) },
    grainline: { from: P(15, w), to: P(L - 15, w) },
    notes: [
      'Cut 2 (one strap each side); sew into the side seams at the waist, join at CB with a buckle',
    ],
  });
}

/** Side adjusters on tailored trousers (G7): a tab and buckle each side of the waistband. */
export function draftSideAdjusters(ctx: Ctx): DraftPiece {
  const L = ctx.kids ? 70 : 100;
  const w = ctx.kids ? 22 : 30;
  return piece(
    'side_adjuster',
    'Side adjuster tab',
    rect(L, w * 2, ['long', 'end', 'long_b', 'end_b']),
    {
      cutQuantity: 2,
      foldLine: { from: P(0, w), to: P(L, w) },
      grainline: { from: P(15, w), to: P(L - 15, w) },
      notes: ['Cut 2; one each side, sewn into the side seam at the waistband with a slide buckle'],
    },
  );
}

/**
 * Straps for strapless / sweetheart tops and ties for a halter (G3, ADR-105). Strap length runs
 * from the front top line over the shoulder to the back top line (+ 40 mm to adjust); spaghetti
 * straps are bias tubes, wide straps folded strips.
 */
export function draftTopLineExtras(ctx: Ctx, b: BodiceResult): DraftPiece[] {
  const t = b.topLines;
  if (!t) return [];
  const st = ctx.style;
  if (st.neckline === 'halter') {
    const L = ctx.kids ? 300 : 450;
    const w = ctx.kids ? 20 : 25;
    return [
      piece('halter_tie', 'Halter tie', rect(L, w * 2 + 10, ['long', 'end', 'long_b', 'end_b']), {
        cutQuantity: 2,
        foldLine: { from: P(0, w + 5), to: P(L, w + 5) },
        grainline: { from: P(20, w), to: P(L - 20, w) },
        notes: ['Cut 2; fold, stitch and turn; sewn into the top corners, tied behind the neck'],
        inputs: { length: L },
      }),
    ];
  }
  if (!st.straps || st.straps === 'none') return [];
  const xf = Math.max(30, (ctx.m.bust_span / 2) * 0.9);
  const xb = Math.max(30, (ctx.m.across_back / 2) * 0.6);
  const L = Math.round(t.front(xf) + t.back(xb) + (ctx.kids ? 20 : 40));
  const spaghetti = st.straps === 'spaghetti';
  const w = spaghetti ? (ctx.kids ? 25 : 30) : ctx.kids ? 50 : 70;
  return [
    piece(
      'dress_strap',
      spaghetti ? 'Spaghetti strap' : 'Strap',
      rect(L, w, ['long', 'end', 'long_b', 'end_b']),
      {
        cutQuantity: 2,
        grainline: spaghetti
          ? { from: P(20, w * 0.2), to: P(20 + w * 0.6, w * 0.8) }
          : { from: P(20, w / 2), to: P(L - 20, w / 2) },
        notes: [
          spaghetti
            ? 'Cut 2 on the bias; sew into a tube and turn (finished about 6 mm)'
            : 'Cut 2; fold in half lengthwise, stitch and turn (finished about 30 mm)',
          'Length includes 40 mm to adjust at the fitting',
        ],
        inputs: { length: L },
      },
    ),
  ];
}
