import {
  clamp,
  clipBelow,
  segmentNames,
  shapeFromSegments,
  unfoldShape,
  edgePoints,
  lineThrough,
  cubicPts,
  dart,
  type DraftPiece,
  dist,
  edgeLength,
  lerp,
  mark,
  Outline,
  P,
  piece,
  quadPts,
} from './geom.js';
import { boningMarks, marksOn, splitPrincess } from './princess.js';
import { sleeveLengthFor } from './resolve.js';
import type { Ctx } from './resolve.js';

/**
 * Bodice / top block (ADR-058): half front and half back, centre front/back on x = 0, y down from
 * the high point of the shoulder (HPS) line. Neckline, shoulder slope, armhole, bust and waist
 * shaping follow standard flat-pattern drafting; the result is measured, not guessed: armhole,
 * neckline and side seam lengths are read from the drawn outlines so sleeves, collars and skirts
 * are drafted to fit them.
 */

export interface BodiceEnd {
  /** `waist`: ends at the waistline (dress with waist seam). `length`: to a hem `lengthMm` from HPS. */
  kind: 'waist' | 'length';
  lengthMm?: number;
  /** Extra half-width at the hem beyond the hip line (one-piece dresses, A-line tops). */
  flare?: number;
  /** Shirt-tail hem: the side seam is this much shorter than centre front/back. */
  hemCurve?: number;
  /** Waistcoat points (G7): the front hem drops this much from the side seam to centre front. */
  point?: number;
}

export interface BodiceResult {
  front: DraftPiece;
  back: DraftPiece;
  /** Upper back cut off as a yoke (shirts). */
  yoke: DraftPiece | null;
  frontArmhole: number;
  backArmhole: number;
  /** Half neckline lengths (CF/CB to the neck point). */
  frontNeck: number;
  backNeck: number;
  /** Finished half waist (seam length minus darts) for joining a skirt. */
  frontWaist: number;
  backWaist: number;
  /** Front neckline points (CF → HPS) for facings and collars. */
  frontNeckPts: P[];
  backNeckPts: P[];
  /** Button extension beyond CF (0 = none). */
  extension: number;
  /** Lapel geometry (gorge → lapel point → break), for the facing and top collar. `shape`: the
   * lapel edge from the break to the gorge as drawn (peak / shawl, G7); absent = straight. */
  lapel: {
    gorge: P;
    point: P;
    breakY: number;
    kind: 'notched' | 'peak' | 'shawl';
    edge: P[];
  } | null;
  /** Front hem / waist y at CF and the facing width a separate facing needs. */
  frontHemY: number;
  shoulder: number;
  underarmY: number;
  /** G3: the top lines a strapless / sweetheart / off-shoulder / halter bodice was cut along. */
  topLines: { front: (x: number) => number; back: (x: number) => number } | null;
  /** G3: full armhole (front + back) before the top line cut it (off-shoulder sleeves). */
  armholeBeforeTop: number;
  /** G3 part 2: side panels of a princess / corset bodice (front and back are then the centre panels). */
  frontSide: DraftPiece | null;
  backSide: DraftPiece | null;
  /** G3 part 2: kimono sleeves are part of the front and back (no armhole, no sleeve piece). */
  kimono: boolean;
  /** G4: a neck slit or half placket at centre front (kurtas), and how long it is. */
  neckOpening: { kind: 'slit' | 'placket'; length: number } | null;
  /** G4: an open tie back (cholis): the back is cut in two and tied with dori. */
  tieBack: boolean;
  /** G3 part 2: raglan — the shoulder wedges cut from the front and back, for the sleeve. */
  raglan: { front: RaglanWedge; back: RaglanWedge } | null;
}

/** A shoulder wedge cut off along the raglan line (bodice coordinates). */
export interface RaglanWedge {
  /** Raglan line, neck point → armhole point. */
  raglan: P[];
  /** Neckline from the raglan line to the neck point (HPS). */
  neck: P[];
  /** HPS → shoulder point. */
  shoulder: P[];
  /** Shoulder point → the raglan line's armhole point. */
  armhole: P[];
  /** Length of the armhole left on the bodice below the raglan point. */
  rest: number;
}

export function draftBodice(ctx: Ctx, end: BodiceEnd): BodiceResult {
  const { m, style, ease } = ctx;
  const B = m.bust + ease.bust;
  const W = m.waist + ease.waist;
  const H = m.hip + ease.hip;
  const N = m.neck;
  const AD = m.armhole_depth;
  // G3: a high neck is drafted as a close round neck with a stand-up band (collar.ts).
  const highNeck = style.neckline === 'high_neck' && style.collar === 'none';
  const collared = style.collar === 'shirt' || style.collar === 'mandarin' || highNeck;
  // G3 (ADR-105): top lines (strapless, sweetheart, off-shoulder, halter) are drafted on a round
  // neck and then cut along their top line; a plunge is a deep V; a keyhole a round neck + slit.
  const TOP_LINES = ['sweetheart', 'strapless', 'off_shoulder', 'halter', 'one_shoulder'] as const;
  const topLine =
    (TOP_LINES as readonly string[]).includes(style.neckline) && !collared
      ? (style.neckline as (typeof TOP_LINES)[number])
      : null;
  // One-shoulder: whole pieces (not on the fold), covered shoulder left unless said otherwise.
  const whole = topLine === 'one_shoulder' && style.closure !== 'front_buttons';
  const oneLeft = (style.shoulderSide ?? 'left') === 'left';
  type BaseNeck = 'round' | 'crew' | 'v_neck' | 'scoop' | 'square' | 'boat';
  const neckline: BaseNeck = collared
    ? 'round'
    : style.neckline === 'plunge' || style.neckline === 'v_placket'
      ? 'v_neck'
      : style.neckline === 'round_slit'
        ? 'round'
        : topLine || style.neckline === 'keyhole' || style.neckline === 'high_neck'
          ? 'round'
          : style.neckline === 'cowl'
            ? 'scoop'
            : (style.neckline as BaseNeck);
  const loose = style.fit === 'relaxed' || style.fit === 'oversized';
  // G3 part 2: princess seams and corsets (no yoke: a shirt yoke and princess seams do not mix).
  const princess = !!style.bodiceSeams && style.bodiceSeams !== 'darts' && !style.yoke && !ctx.knit;
  // G4: cholis keep their waist darts, as darts from the hem (they end above the waist).
  const choliDarts =
    ctx.spec.family === 'top' && style.topType === 'choli' && !princess && !ctx.knit;
  const choliIntake = { front: 0, back: 0 };

  // Neck.
  const baseNw = N / 5 - 2 + (collared ? 3 : 0);
  const widen = { round: 0, crew: 0, v_neck: 5, scoop: 30, square: 25, boat: 55 }[neckline];
  const nw = style.neckWidthMm ?? baseNw + widen;
  const fndDefault = {
    round: N / 5 + 8,
    crew: N / 5,
    v_neck: AD * 0.9,
    scoop: AD * 0.7,
    square: AD * 0.55,
    boat: 30,
  }[neckline];
  // G7: a waistcoat's V opens to just above the waist (the first button).
  const waistcoat = ctx.spec.family === 'jacket' && style.jacketType === 'waistcoat';
  const fnd =
    style.neckDepthMm ??
    (collared
      ? N / 5 + 5
      : waistcoat && neckline === 'v_neck'
        ? Math.round(AD + (ctx.kids ? 50 : 90))
        : style.neckline === 'plunge'
          ? Math.round(m.back_length - (ctx.kids ? 50 : 80))
          : style.neckline === 'cowl'
            ? Math.round(AD * 0.85)
            : style.neckline === 'v_placket'
              ? Math.round(N / 5 + (ctx.kids ? 25 : 45))
              : fndDefault);
  // G4: a deep U back (cholis, dresses) or an open tie back; not with a collar, yoke or top line.
  // (A tie back also works with a top line — strapless, sweetheart — the U back does not.)
  const backStyleAsked =
    collared || style.yoke || ctx.knit || topLine === 'one_shoulder'
      ? 'standard'
      : (style.backStyle ?? 'standard');
  const backStyle = topLine ? 'standard' : backStyleAsked;
  const crop = end.kind === 'length' && (end.lengthMm ?? 0) < 20 + m.back_length;
  const bnd =
    backStyle !== 'standard'
      ? Math.round(
          crop
            ? Math.min((end.lengthMm ?? 0) - (ctx.kids ? 60 : 90), AD + (ctx.kids ? 20 : 40))
            : AD + (ctx.kids ? 20 : 40),
        )
      : neckline === 'boat'
        ? 12
        : neckline === 'scoop'
          ? 30
          : 20;

  // Shoulder (dropped for relaxed / oversized fits).
  const shBase = m.shoulder;
  const drop = style.fit === 'oversized' ? 45 : style.fit === 'relaxed' ? 15 : 0;
  const SH = shBase + drop;
  const slope = style.fit === 'oversized' ? 0.7 : 1;
  const dropB = shBase * 0.3 * slope;
  const dropF = shBase * 0.42 * slope;
  const spB = P(nw + Math.sqrt(Math.max(1, SH * SH - dropB * dropB)), dropB);
  const spF = P(nw + Math.sqrt(Math.max(1, SH * SH - dropF * dropF)), dropF);

  // Armhole and bust line.
  const yU = 20 + AD + ease.bust / 10;
  const hbB = Math.max(B / 4 - 5, spB.x + 5);
  const hbF = Math.max(B / 4 + 5, spF.x + 5);
  const abX = Math.min(m.across_back / 2 + ease.bust / 16, spB.x - 4);
  const afX = Math.min(abX - (ctx.women ? 12 : 8), spF.x - 6);
  const abY = dropB + (yU - dropB) * 0.5;
  const afY = dropF + (yU - dropF) * 0.55;
  const armholeB = [
    ...quadPts(spB, P(abX, spB.y + (abY - spB.y) * 0.55), P(abX, abY), 8),
    ...quadPts(P(abX, abY), P(abX + 6, yU), P(hbB, yU), 10),
  ];
  const armholeF = [
    ...quadPts(spF, P(afX, spF.y + (afY - spF.y) * 0.55), P(afX, afY), 8),
    ...quadPts(P(afX, afY), P(afX + 3, yU), P(hbF, yU), 10),
  ];

  // Waist and bust dart.
  const yWB = 20 + m.back_length;
  const bustDart =
    ctx.women && (style.darts || princess) && !ctx.knit && style.fit !== 'oversized'
      ? clamp(m.front_length - yWB, 0, 45)
      : 0;
  const yWF = yWB + bustDart;
  const cfExtra = ctx.women && !bustDart ? clamp((m.front_length - yWB) * 0.5, 0, 20) : 0;
  const qwB = W / 4 - 5;
  const qwF = W / 4 + 5;
  const shaped = (style.darts || princess) && !loose && !ctx.knit;
  const exF = hbF - qwF;
  const exB = hbB - qwB;
  let dF = shaped ? clamp(exF * 0.55, 0, 40) : 0;
  let dB = shaped ? clamp(exB * 0.55, 0, 35) : 0;
  const sideShare = shaped ? 1 : loose ? 0.15 : ctx.knit ? 0.25 : 0.35;
  let sF = clamp((exF - dF) * (shaped ? 1 : sideShare), -60, 45);
  let sB = clamp((exB - dB) * (shaped ? 1 : sideShare), -60, 45);
  if (style.fit === 'oversized') sF = sB = dF = dB = 0;
  const bp = P(m.bust_span / 2, m.bust_depth);

  // Below the waist.
  const qhF = H / 4 + 5;
  const qhB = H / 4 - 5;
  const yH = yWB + m.waist_to_hip;
  const lengthB = end.kind === 'length' ? (end.lengthMm ?? yH) : yWB;
  const flare = end.flare ?? 0;
  const hemCurve = end.hemCurve ?? 0;

  const sidePts = (front: boolean): { pts: P[]; hemX: number; hemY: number } => {
    const hb = front ? hbF : hbB;
    const s = front ? sF : sB;
    const yW = front ? yWF : yWB;
    const offset = front ? bustDart : 0;
    const under = P(hb, yU);
    const waist = P(hb - s, yW);
    if (end.kind === 'waist') return { pts: [waist], hemX: waist.x, hemY: yW };
    const L = lengthB + offset - hemCurve;
    if (L <= yW) {
      const t = clamp((L - yU) / (yW - yU), 0, 1);
      const q = lerp(under, waist, t);
      return { pts: [q], hemX: q.x, hemY: L };
    }
    const qh = front ? qhF : qhB;
    const hipX = Math.max(qh, waist.x, loose ? hb : 0);
    const hip = P(hipX, yH + offset);
    if (L <= hip.y) {
      const t = (L - yW) / (hip.y - yW);
      const q = P(waist.x + (hipX - waist.x) * Math.sqrt(t), L);
      return { pts: [waist, q], hemX: q.x, hemY: L };
    }
    const hem = P(hipX + flare * ((L - hip.y) / Math.max(1, L - yU)) * 2, L);
    // Waist → hip as a gentle curve, then straight (or flared) to the hem.
    const curve = quadPts(waist, P(hipX, waist.y + (hip.y - waist.y) * 0.5), hip, 6);
    return { pts: [waist, ...curve, hem], hemX: hem.x, hemY: L };
  };

  // Front opening: button extension + grown-on facing (a separate placket replaces the facing; a
  // hidden placket doubles it). Front zips and notched lapels have separate facings.
  const buttons = style.closure === 'front_buttons';
  const zip = style.closure === 'front_zip';
  // G4: choli hooks — an edge-to-edge front opening (faced), hooks and eyes.
  const hooks = style.closure === 'front_hooks';
  const notched = buttons && style.collar === 'notched';
  const lapelKind = style.lapel ?? 'notched';
  const jacket = ctx.spec.family === 'jacket';
  // G7: double-breasted fronts overlap far past CF; the buttons sit in two columns.
  const double = buttons && style.breasted === 'double';
  const ext = buttons
    ? double
      ? ctx.kids
        ? 50
        : 75
      : notched
        ? ctx.kids
          ? 18
          : 22
        : (style.topType === 'shirt' && ctx.spec.family === 'top') || jacket
          ? 18
          : 15
    : 0;
  const baseFacing = ctx.kids ? 45 : 60;
  const facing =
    !buttons || notched
      ? 0
      : style.placket === 'separate'
        ? 0
        : style.placket === 'hidden'
          ? baseFacing * 2
          : baseFacing;
  const opened = buttons || zip || hooks;

  const neckF = neckCurve(neckline, nw, fnd);
  const neckB =
    backStyle !== 'standard'
      ? cubicPts(P(0, bnd), P(nw * 0.85, bnd), P(nw * 1.05, bnd * 0.45), P(nw, 0), 14)
      : cubicPts(P(0, bnd), P(nw * 0.6, bnd), P(nw, bnd * 0.35), P(nw, 0), 10);
  const neckBack = [P(0, bnd), ...neckB];

  // ── front ──
  const fSide = sidePts(true);
  const gorgeAt = Math.max(1, Math.floor(neckF.length * 0.35));
  const gorge = neckF[gorgeAt]!;
  const fo = notched
    ? new Outline(gorge)
    : buttons
      ? new Outline(P(-ext - facing, fnd))
      : new Outline(P(0, fnd));
  if (buttons && !notched) {
    if (facing) fo.line('facing', P(-ext, fnd));
    fo.line('neck_ext', P(0, fnd));
  }
  fo.poly('neck', notched ? neckF.slice(gorgeAt + 1) : neckF.slice(1))
    .line('shoulder', spF)
    .poly('armhole', armholeF)
    .poly('side', fSide.pts, bustDart);
  const point = end.kind === 'length' ? (end.point ?? 0) : 0;
  const hemF = fSide.hemY + (hemCurve ? hemCurve : 0) + cfExtra + point;
  const isWaist = end.kind === 'waist';
  if (point) fo.line('hem', P(0, hemF));
  else if (hemCurve || cfExtra)
    fo.cubic(
      isWaist ? 'waist' : 'hem',
      P(fSide.hemX * 0.6, fSide.hemY + (hemF - fSide.hemY) * 0.9),
      P(fSide.hemX * 0.25, hemF),
      P(0, hemF),
      12,
    );
  else fo.line(isWaist ? 'waist' : 'hem', P(0, fSide.hemY));
  if (isWaist && dF) fo.intake('waist', dF);
  // Double-breasted jackets button higher (the lapel breaks just below the bust line).
  const yBreak = yU + (ctx.kids ? 10 : 25) - (double ? (ctx.kids ? 20 : 40) : 0);
  const lapelW = ctx.kids ? 45 : 65;
  // Lapel width is measured square to the roll line (G7): the classic notched lapel sets it; a
  // double-breasted or peak lapel is a little wider, whatever the overlap.
  const rollTo = P(nw * 0.85, 0);
  const perp = (a: P, b: P, q: P) => {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    return ((q.x - a.x) * uy - (q.y - a.y) * ux) / Math.hypot(ux, uy);
  };
  const extSingle = ctx.kids ? 18 : 22;
  const breakSingle = yU + (ctx.kids ? 10 : 25);
  const refWidth = perp(P(-extSingle, breakSingle), rollTo, P(-extSingle - lapelW, gorge.y + 10));
  const width =
    refWidth + (double ? (ctx.kids ? 6 : 12) : 0) + (lapelKind === 'peak' ? (ctx.kids ? 4 : 8) : 0);
  // Lapel point: notched sits just under the gorge; peak points up past it (G7).
  // The lapel point keeps the single-breasted geometry relative to the gorge, measured in the roll
  // line's own frame (along it, square to it): a double-breasted front turns the roll line, and
  // the lapel turns with it instead of being stretched. A peak lapel is the notch point carried up
  // along the roll line; double-breasted and peak lapels are a little wider.
  const frame = (from: P) => {
    const ux = rollTo.x - from.x;
    const uy = rollTo.y - from.y;
    const L = Math.hypot(ux, uy);
    const u = P(ux / L, uy / L);
    return { u, n: P(u.y, -u.x) };
  };
  const ref = frame(P(-extSingle, breakSingle));
  const own = frame(P(-ext, yBreak));
  const peakRise = lapelKind === 'peak' ? (ctx.kids ? 24 : 40) : 0;
  const refTip = P(-extSingle - lapelW + ref.u.x * peakRise, gorge.y + 10 + ref.u.y * peakRise);
  const dx = refTip.x - gorge.x;
  const dy = refTip.y - gorge.y;
  const along = dx * ref.u.x + dy * ref.u.y;
  const across = dx * ref.n.x + dy * ref.n.y + (width - refWidth);
  const lapelPoint = P(
    gorge.x + own.u.x * along + own.n.x * across,
    gorge.y + own.u.y * along + own.n.y * across,
  );
  // Shawl (G7): one smooth curve from the break round to the gorge, no notch (a short gorge seam
  // is kept, hidden under the roll). Widest a little above the middle.
  const shawlEdge = (() => {
    if (lapelKind !== 'shawl') return null;
    const a = P(-ext, yBreak);
    const g = P(gorge.x - (ctx.kids ? 8 : 12), gorge.y);
    const ux = g.x - a.x;
    const uy = g.y - a.y;
    const L = Math.hypot(ux, uy);
    const n = P(uy / L, -ux / L); // outer side (up and away from the body)
    const pts: P[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const w = width * 0.8 * Math.sin(Math.PI * t ** 0.85);
      pts.push(P(a.x + ux * t + n.x * w, a.y + uy * t + n.y * w));
    }
    return pts;
  })();
  const lapelEdge = shawlEdge ?? [P(-ext, yBreak), lapelPoint];
  if (buttons) {
    const yEnd = isWaist ? fSide.hemY : hemF;
    fo.line(isWaist ? 'waist_ext' : 'hem_ext', P(-ext, yEnd));
    if (facing) fo.line('facing', P(-ext - facing, yEnd));
    if (notched) fo.line('front_edge', P(-ext, yBreak)).poly('lapel', lapelEdge.slice(1));
  }
  let front = fo.close(notched ? 'gorge' : buttons ? 'front_edge' : 'cf');
  const frontMarks: DraftPiece['markings'] = [];
  if (bustDart) {
    const top = P(hbF, yU);
    const dirTo = fSide.pts[0]!;
    const yd = yU + 45;
    const t1 = (yd - top.y) / Math.max(1, dirTo.y - top.y);
    const t2 = (yd + bustDart - top.y) / Math.max(1, dirTo.y - top.y);
    frontMarks.push(
      dart(lerp(top, dirTo, t1), P(bp.x + 25, bp.y), lerp(top, dirTo, t2), 'bust dart'),
    );
  }
  if (dF) {
    const cx = bp.x;
    if (isWaist)
      frontMarks.push(
        dart(P(cx - dF / 2, yWF), P(cx, bp.y + 25), P(cx + dF / 2, yWF), 'waist dart'),
      );
    else if (fSide.hemY > yWF + 140)
      frontMarks.push(
        mark(
          'dart',
          [P(cx, bp.y + 25), P(cx - dF / 2, yWF), P(cx, yWF + 120), P(cx + dF / 2, yWF)],
          'fisheye dart',
        ),
      );
  }
  if (zip)
    frontMarks.push(mark('zip', [P(0, fnd + 5), P(0, (isWaist ? yWF : hemF) - 10)], 'front zip'));
  if (hooks) {
    const yEnd = (isWaist ? yWF : hemF) - 8;
    const n = Math.max(3, Math.round((yEnd - fnd) / 25));
    frontMarks.push(
      mark('line', [P(0, fnd + 8), P(0, yEnd)], `${n} hooks and eyes (edge to edge)`),
    );
  }
  // G4: a choli (ends above the waist) is shaped by a dart from the hem to the bust point.
  if (choliDarts && dF && fSide.hemY < yWF - 10) {
    const t = clamp((fSide.hemY - bp.y) / Math.max(1, yWF - bp.y), 0.3, 1);
    const amt = Math.round(dF * t);
    frontMarks.push(
      dart(
        P(bp.x - amt / 2, fSide.hemY),
        P(bp.x, bp.y + 25),
        P(bp.x + amt / 2, fSide.hemY),
        'under-bust dart',
      ),
    );
    choliIntake.front = amt;
    const he = front.edges.find((e) => e.name === 'hem');
    if (he) he.intakeMm += amt;
  }
  // Double-breasted buttons: pairs either side of CF (the outer column is the one that fastens).
  const buttonAt = (y: number, label: string | null) =>
    double
      ? [mark('button', [P(-ext * 0.75, y)], label), mark('button', [P(ext * 0.75, y)], null)]
      : [mark('button', [P(0, y)], label)];
  if (buttons && notched) {
    const n = style.buttons ?? (double ? 6 : 2);
    const rows = double ? Math.max(1, Math.ceil(n / 2)) : n;
    for (let i = 0; i < rows; i++)
      frontMarks.push(
        ...buttonAt(
          yBreak + 10 + i * (ctx.kids ? 70 : double ? 110 : 100),
          i === 0 ? (double ? `${n} buttons (double-breasted)` : `${n} buttons`) : null,
        ),
      );
    frontMarks.push(
      mark('fold', [P(-ext, yBreak), P(nw * 0.85, 0)], 'roll line (lapel folds back)'),
    );
  } else if (buttons) {
    const yStart = fnd + 15;
    const yEnd = isWaist
      ? yWF - 25
      : Math.min(hemF - 120, ctx.spec.family === 'dress' ? hemF - 150 : hemF - 90);
    const count = style.buttons ?? Math.max(3, Math.round((yEnd - yStart) / 95) + 1);
    const rows = double ? Math.max(1, Math.ceil(count / 2)) : count;
    for (let i = 0; i < rows; i++) {
      const y = yStart + ((yEnd - yStart) * i) / Math.max(1, rows - 1);
      frontMarks.push(
        ...buttonAt(
          y,
          i === 0 ? (double ? `${count} buttons (double-breasted)` : `${count} buttons`) : null,
        ),
      );
    }
    if (facing)
      frontMarks.push(
        mark('fold', [P(-ext, fnd), P(-ext, isWaist ? yWF : hemF)], 'fold back facing'),
      );
  }

  // ── back ──
  const bSide = sidePts(false);
  // A lace-up back opens at centre back like a zip (G3 part 2). A one-shoulder back is whole
  // (its zip goes in the side seam).
  // G4: back hooks open like a zip; a tie back is open at centre back (ties, no fastening).
  const tieBack = backStyleAsked === 'tie_back';
  const backHooks = style.closure === 'back_hooks' && !tieBack;
  const backZip =
    (style.closure === 'back_zip' || style.closure === 'lacing' || backHooks || tieBack) &&
    style.neckline !== 'one_shoulder';
  const yokeDepth = style.yoke ? (ctx.kids ? 50 : 75) : 0;
  const bo = new Outline(P(0, bnd));
  bo.poly('neck', neckB).line('shoulder', spB).poly('armhole', armholeB).poly('side', bSide.pts);
  const hemB = bSide.hemY + hemCurve;
  if (hemCurve)
    bo.cubic(
      'hem',
      P(bSide.hemX * 0.6, hemB - hemCurve * 0.1),
      P(bSide.hemX * 0.25, hemB),
      P(0, hemB),
      12,
    );
  else bo.line(isWaist ? 'waist' : 'hem', P(0, bSide.hemY));
  if (isWaist && dB) bo.intake('waist', dB);
  let backFull = bo.close('cb');
  const backMarks: DraftPiece['markings'] = [];
  if (dB) {
    const cx = Math.min(abX * 0.62, hbB * 0.5);
    if (isWaist)
      backMarks.push(dart(P(cx - dB / 2, yWB), P(cx, yU + 10), P(cx + dB / 2, yWB), 'waist dart'));
    else if (bSide.hemY > yWB + 140)
      backMarks.push(
        mark(
          'dart',
          [P(cx, yU + 10), P(cx - dB / 2, yWB), P(cx, yWB + 130), P(cx + dB / 2, yWB)],
          'fisheye dart',
        ),
      );
  }
  if (choliDarts && dB && bSide.hemY < yWB - 10) {
    const cx = Math.min(abX * 0.62, hbB * 0.5);
    const t = clamp((bSide.hemY - (yU + 10)) / Math.max(1, yWB - yU - 10), 0.3, 1);
    const amt = Math.round(dB * t);
    backMarks.push(
      dart(P(cx - amt / 2, bSide.hemY), P(cx, yU + 10), P(cx + amt / 2, bSide.hemY), 'back dart'),
    );
    choliIntake.back = amt;
    const he = backFull.edges.find((e) => e.name === 'hem');
    if (he) he.intakeMm += amt;
  }
  if (backHooks) {
    const yEnd = (isWaist ? yWB : bSide.hemY) - 8;
    const n = Math.max(3, Math.round((yEnd - bnd) / 25));
    backMarks.push(mark('line', [P(0, bnd + 8), P(0, yEnd)], `${n} hooks and eyes (edge to edge)`));
  } else if (backZip)
    backMarks.push(
      mark(
        'zip',
        [P(0, bnd + 10), P(0, isWaist ? yWB : Math.min(yWB + 180, bSide.hemY - 80))],
        'invisible zip',
      ),
    );

  // ── G3 part 2: kimono sleeves cut in one with the front and back ──
  const kimono = style.sleeveCut === 'kimono' && style.sleeve !== 'none' && !yokeDepth && !topLine;
  if (kimono) {
    // Front and back blocks differ: share the sleeve hem so both underarm seams are equal.
    const ul = (sh: { outline: P[]; edges: { name: string; from: number; to: number }[] }) => {
      const e = sh.edges.find((x) => x.name === 'underarm');
      return e ? edgeLength(sh.outline, e) : 0;
    };
    // Scan for the share that balances them (not monotonic for short sleeves), then refine.
    const gap = (v: number) =>
      Math.abs(
        ul(kimonoSleeve(ctx, front, spF, P(hbF, yU), -v)) -
          ul(kimonoSleeve(ctx, backFull, spB, P(hbB, yU), v)),
      );
    let best = 0;
    for (let v = -80; v <= 80; v += 2) if (gap(v) < gap(best)) best = v;
    let lo = best - 2;
    let hi = best + 2;
    for (let k = 0; k < 20; k++) {
      const a = lo + (hi - lo) / 3;
      const b = hi - (hi - lo) / 3;
      if (gap(a) < gap(b)) hi = b;
      else lo = a;
    }
    const share = (lo + hi) / 2;
    front = kimonoSleeve(ctx, front, spF, P(hbF, yU), -share);
    backFull = kimonoSleeve(ctx, backFull, spB, P(hbB, yU), share);
  }
  // ── G3 top lines: cut the front and back along the top line, keep what is below ──
  let topLines: { front: (x: number) => number; back: (x: number) => number } | null = null;
  let armholeBeforeTop = 0;
  const elen0 = (
    sh: { outline: P[]; edges: { name: string; from: number; to: number }[] },
    name: string,
  ) => {
    const e = sh.edges.find((x) => x.name === name);
    return e ? edgeLength(sh.outline, e) : 0;
  };
  if (topLine) {
    // Just below the arm, so no armhole is left at the side.
    const sideY = yU + (ctx.kids ? 5 : 12);
    const midF = dropF + (yU - dropF) * 0.45;
    const midB = dropB + (yU - dropB) * 0.45;
    const lines = {
      strapless: {
        front: lineThrough([P(0, Math.min(bp.y - (ctx.kids ? 30 : 55), sideY)), P(hbF, sideY)]),
        back: lineThrough([P(0, yU - 5), P(hbB, sideY)]),
      },
      sweetheart: {
        front: lineThrough([
          P(0, bp.y - (ctx.kids ? 15 : 25)),
          ...quadPts(
            P(0, bp.y - (ctx.kids ? 15 : 25)),
            P(bp.x * 0.15, bp.y - (ctx.kids ? 55 : 80)),
            P(bp.x, bp.y - (ctx.kids ? 60 : 85)),
            8,
          ),
          ...quadPts(
            P(bp.x, bp.y - (ctx.kids ? 60 : 85)),
            P(bp.x + (hbF - bp.x) * 0.5, bp.y - (ctx.kids ? 58 : 80)),
            P(hbF, sideY),
            8,
          ),
        ]),
        back: lineThrough([P(0, yU - 5), P(hbB, sideY)]),
      },
      off_shoulder: {
        // Level across the upper arms, dipping a little at the centre.
        front: lineThrough([P(0, midF + (ctx.kids ? 10 : 20)), P(afX, midF), P(hbF + 60, midF)]),
        back: lineThrough([P(0, midB + (ctx.kids ? 5 : 10)), P(abX, midB), P(hbB + 60, midB)]),
      },
      halter: {
        // Curving in from the neck to below the arm (clear of the armhole).
        front: lineThrough([
          P(0, -20),
          P(nw * 0.8, -20),
          ...quadPts(
            P(nw * 0.8, -20),
            P(nw * 0.9, yU * 0.7),
            P(hbF, yU + (ctx.kids ? 10 : 25)),
            12,
          ),
        ]),
        back: lineThrough([P(0, yU + (ctx.kids ? 30 : 60)), P(hbB, yU + (ctx.kids ? 10 : 25))]),
      },
      // One-shoulder (G3 part 2): whole front and back, cut from under one arm up to the other
      // shoulder's neck point; the covered shoulder and its armhole stay. Front x > 0 is the
      // wearer's left; back x > 0 the wearer's right.
      one_shoulder: (() => {
        const diag = (hb: number, s: 1 | -1) => {
          const pts = [
            P(-hb - 80, sideY),
            ...quadPts(P(-hb - 80, sideY), P(-hb * 0.1, sideY * 0.5), P(nw * 0.85, -20), 14),
            P(hb + 200, -20),
          ];
          const f = lineThrough(pts);
          return (x: number) => f(s * x);
        };
        return { front: diag(hbF, oneLeft ? 1 : -1), back: diag(hbB, oneLeft ? -1 : 1) };
      })(),
    }[topLine];
    // The top line never leaves a sliver of armhole (only off-shoulder cuts across it; a
    // one-shoulder top keeps the covered armhole and clears the other one).
    if (topLine !== 'off_shoulder') {
      const under = (pts: P[]) => {
        const f = lineThrough(pts);
        const lo = Math.min(...pts.map((q) => q.x));
        const hi = Math.max(...pts.map((q) => q.x));
        return (x: number) => (x < lo || x > hi ? -Infinity : f(x) + 2);
      };
      const flip = (pts: P[], s: number) => pts.map((q) => P(s * q.x, q.y));
      const af =
        topLine === 'one_shoulder' ? under(flip(armholeF, oneLeft ? -1 : 1)) : under(armholeF);
      const ab =
        topLine === 'one_shoulder' ? under(flip(armholeB, oneLeft ? 1 : -1)) : under(armholeB);
      const f0 = lines.front;
      const b0 = lines.back;
      lines.front = (x) => Math.max(f0(x), af(x));
      lines.back = (x) => Math.max(b0(x), ab(x));
    }
    topLines = lines;
    armholeBeforeTop = elen0(front, 'armhole') + elen0(backFull, 'armhole');
    if (topLine === 'one_shoulder') {
      front = unfoldShape(front, 'cf', oneLeft ? 'original' : 'mirrored');
      backFull = unfoldShape(backFull, 'cb', oneLeft ? 'mirrored' : 'original');
      const mirror = (list: DraftPiece['markings']) =>
        list.push(...list.map((mk) => ({ ...mk, points: mk.points.map((q: P) => P(-q.x, q.y)) })));
      mirror(frontMarks);
      mirror(backMarks);
    }
    front = clipBelow(front, lines.front, 'top');
    backFull = clipBelow(backFull, lines.back, 'top');
    const below = (f: (x: number) => number) => (mk: { points: P[] }) =>
      mk.points.every((q) => q.y >= f(q.x) - 1);
    const keepF = frontMarks.filter(below(lines.front));
    frontMarks.length = 0;
    frontMarks.push(...keepF);
    const keepB = backMarks.filter(below(lines.back));
    backMarks.length = 0;
    backMarks.push(...keepB);
    if (topLine === 'off_shoulder')
      for (const [shape, list] of [
        [front, frontMarks],
        [backFull, backMarks],
      ] as const) {
        const e = shape.edges.find((x) => x.name === 'top');
        if (e) list.push(mark('line', edgePoints(shape.outline, e), 'elastic (top edge casing)'));
      }
    if (topLine === 'strapless' || topLine === 'sweetheart') {
      const side = front.edges.find((x) => x.name === 'side');
      if (side) {
        const a = front.outline[side.from]!;
        frontMarks.push(
          mark('line', [a, P(a.x - 5, Math.min(yWF, a.y + 160))], 'boning (side seam)'),
        );
      }
    }
  }
  // G3 part 2: drape lines of a cowl in the neckline (drawn on the flat; the cowl is its own piece).
  if (style.neckline === 'cowl' && !collared)
    for (const f of [0.35, 0.62, 0.88])
      frontMarks.push(
        mark(
          'line',
          quadPts(P(nw * 0.92, fnd * 0.08 * f), P(nw * 0.5, fnd * f), P(0, fnd * f), 8).map(
            (q, k) => (k === 0 ? P(nw * 0.92, fnd * 0.08 * f) : q),
          ),
          'cowl drape',
        ),
      );
  if (style.neckline === 'keyhole' && !collared)
    frontMarks.push(
      mark(
        'line',
        [P(0, fnd), P(0, fnd + (ctx.kids ? 50 : 80))],
        'keyhole slit (faced; button and loop at the neck)',
      ),
    );
  // G4: kurta necks — a faced slit, or a buttoned half placket (also under a mandarin collar on a
  // pull-on kurta, which needs an opening to go over the head).
  const kurtaTop = ctx.spec.family === 'top' && style.topType === 'kurta';
  const neckOpening: BodiceResult['neckOpening'] =
    opened || topLine
      ? null
      : style.neckline === 'round_slit' && !collared
        ? { kind: 'slit', length: ctx.kids ? 70 : 120 }
        : style.neckline === 'v_placket' || (kurtaTop && collared && style.closure === 'none')
          ? { kind: 'placket', length: ctx.kids ? 100 : 170 }
          : null;
  if (neckOpening?.kind === 'slit')
    frontMarks.push(
      mark(
        'line',
        [P(0, fnd), P(0, fnd + neckOpening.length)],
        'neck slit (faced; hook or tie at the neck)',
      ),
    );
  if (neckOpening?.kind === 'placket') {
    const n = style.buttons ?? 3;
    frontMarks.push(
      mark('line', [P(0, fnd), P(0, fnd + neckOpening.length)], 'half placket (25 mm wide)'),
    );
    for (let i = 0; i < n; i++)
      frontMarks.push(
        mark(
          'button',
          [P(0, fnd + 15 + ((neckOpening.length - 35) * i) / Math.max(1, n - 1))],
          i === 0 ? `${n} buttons` : null,
        ),
      );
  }

  let yoke: DraftPiece | null = null;
  let back = backFull;
  if (yokeDepth) {
    // Split the back at the yoke line: yoke above, body below (both on the CB fold).
    const found = armholeB.findIndex((p) => p.y >= yokeDepth);
    const ai = found < 0 ? armholeB.length - 1 : found;
    const a0 = ai === 0 ? spB : armholeB[ai - 1]!;
    const a1 = armholeB[ai]!;
    const t = (yokeDepth - a0.y) / Math.max(0.01, a1.y - a0.y);
    const yokeEnd = lerp(a0, a1, t);
    const yo = new Outline(P(0, bnd));
    yo.poly('neck', neckB)
      .line('shoulder', spB)
      .poly('armhole', [...armholeB.slice(0, ai), yokeEnd])
      .line('seam', P(0, yokeDepth));
    yoke = piece('yoke', 'Back yoke', yo.close('cb'), {
      cutQuantity: 2,
      foldLine: { from: P(0, bnd), to: P(0, yokeDepth) },
      grainline: { from: P(nw * 0.6, yokeDepth * 0.5), to: P(spB.x * 0.8, yokeDepth * 0.5) },
      notes: ['Cut 2 (outer and inner yoke)'],
    });
    const bo2 = new Outline(P(0, yokeDepth));
    bo2.line('seam', yokeEnd).poly('armhole', armholeB.slice(ai)).poly('side', bSide.pts);
    if (hemCurve)
      bo2.cubic(
        'hem',
        P(bSide.hemX * 0.6, hemB - hemCurve * 0.1),
        P(bSide.hemX * 0.25, hemB),
        P(0, hemB),
        12,
      );
    else bo2.line('hem', P(0, bSide.hemY));
    back = bo2.close('cb');
    if (style.backPleat) {
      // Box pleat at CB: widen the back body at the fold; the yoke seam takes it in.
      const pl = ctx.kids ? 20 : 30;
      back = {
        outline: back.outline.map((p) => (p.x <= 0.01 ? p : P(p.x + pl, p.y))),
        edges: back.edges.map((e) => (e.name === 'seam' ? { ...e, intakeMm: e.intakeMm + pl } : e)),
      };
      backMarks.push(mark('pleat', [P(0, yokeDepth), P(pl, yokeDepth)], 'box pleat (half)'));
    }
  }

  // Edge lengths (0 when a top line has cut the edge away, G3).
  const elen = (
    sh: { outline: P[]; edges: { name: string; from: number; to: number }[] },
    name: string,
  ) => {
    const e = sh.edges.find((x) => x.name === name);
    return e ? edgeLength(sh.outline, e) : 0;
  };
  const frontArmhole = elen(front, 'armhole');
  const backArmhole = elen(back, 'armhole') + (yoke ? elen(yoke, 'armhole') : 0);
  // (For a notched lapel the front neck runs from the gorge to the neck point. With a top line
  // the "neck" is the top line, G3.)
  const frontNeck = topLine ? elen(front, 'top') : elen(front, 'neck');
  const backNeck = topLine ? elen(backFull, 'top') : elen(backFull, 'neck');
  const frontWaistLen = isWaist
    ? edgeLength(
        front.outline,
        front.edges.find((e) => e.name === 'waist')!,
      )
    : 0;

  const grainF = {
    from: P(Math.max(30, bp.x * 0.7), yU),
    to: P(Math.max(30, bp.x * 0.7), Math.max(yU + 60, fSide.hemY - 40)),
  };
  const grainB = {
    from: P(abX * 0.5, Math.max(yU, yokeDepth + 30)),
    to: P(abX * 0.5, Math.max(yU + 60, bSide.hemY - 40)),
  };
  const bodiceNames =
    isWaist &&
    (ctx.spec.family === 'dress' || ctx.spec.family === 'jumpsuit' || ctx.spec.family === 'top');
  const frontName = bodiceNames ? 'Bodice front' : 'Front';
  const backName = bodiceNames ? 'Bodice back' : 'Back';
  // ── G3 part 2: raglan — the shoulder wedge above the raglan line goes to the sleeve ──
  const raglan =
    style.sleeveCut === 'raglan' && style.sleeve !== 'none' && !yokeDepth && !topLine && !kimono
      ? (() => {
          const wedge = (sh: typeof front, neck: P[], arm: P[], sp: P, nAt: number) => {
            // neck: CF → HPS; arm: shoulder point → underarm.
            const N = neck[Math.round((neck.length - 1) * nAt)]!;
            // The raglan point 80 % down the armhole by length (the sleeve cap uses the same).
            const full = [sp, ...arm];
            const total = full.reduce((a, q, k) => (k ? a + dist(q, full[k - 1]!) : 0), 0);
            let run = 0;
            let iR = arm.length - 1;
            for (let k = 1; k < full.length; k++) {
              run += dist(full[k]!, full[k - 1]!);
              if (run >= total * 0.8) {
                iR = k - 1;
                break;
              }
            }
            const R = arm[iR]!;
            const line = [
              N,
              ...quadPts(N, P(N.x + (R.x - N.x) * 0.4, N.y + (R.y - N.y) * 0.62), R, 12),
            ];
            const f = lineThrough(line);
            const top = (x: number) => (x < N.x || x > R.x ? -Infinity : f(x));
            const body = clipBelow(sh, top, 'armhole');
            const iN = neck.indexOf(N);
            return {
              body,
              tri: {
                raglan: line,
                neck: neck.slice(iN),
                shoulder: [neck[neck.length - 1]!, sp],
                armhole: [sp, ...arm.slice(0, iR + 1)],
                rest: arm.slice(iR).reduce((a, q, k, l) => (k ? a + dist(q, l[k - 1]!) : 0), 0),
              },
            };
          };
          const f = wedge(front, neckF, armholeF, spF, 0.62);
          const b = wedge(backFull, neckBack, armholeB, spB, 0.5);
          front = f.body;
          backFull = b.body;
          back = backFull;
          return { front: f.tri, back: b.tri };
        })()
      : null;
  if (tieBack) {
    // Dori at the top edge (the neckline, or the top line) and at the hem.
    const yTop = (topLines ? topLines.back(0) : bnd) + 8;
    const yHem = isWaist ? yWB : bSide.hemY;
    backMarks.push(
      mark('placement', [P(0, yTop), P(20, yTop)], 'dori tie (top)'),
      mark('placement', [P(0, yHem - 15), P(20, yHem - 15)], 'dori tie (hem)'),
    );
  }
  const frontPiece = piece(isWaist ? 'bodice_front' : 'front', frontName, front, {
    cutQuantity: opened ? 2 : 1,
    mirrored: opened,
    foldLine: opened || whole ? null : { from: P(0, fnd), to: P(0, isWaist ? yWF : hemF) },
    grainline: grainF,
    notches: raglan ? [] : [P(afX, afY)],
    markings: frontMarks,
    inputs: { bust: B, waist: W, armhole: frontArmhole },
    notes: notched
      ? ['Cut 2 (left and right fronts); separate front facing; lapel rolls back on the roll line']
      : buttons && facing
        ? ['Cut 2 (left and right fronts); fold the facing back along the fold line']
        : hooks
          ? ['Cut 2 (left and right fronts); face the front edges; hooks on the right front']
          : opened
            ? ['Cut 2 (left and right fronts)']
            : [],
  });
  const backPiece = piece(isWaist ? 'bodice_back' : 'back', backName, back, {
    cutQuantity: backZip ? 2 : 1,
    mirrored: backZip,
    foldLine:
      backZip || whole ? null : { from: P(0, yokeDepth || bnd), to: P(0, isWaist ? yWB : hemB) },
    grainline: grainB,
    notches: raglan ? [] : [P(abX, abY - 6), P(abX, abY + 6)],
    markings: backMarks,
    inputs: { armhole: backArmhole },
    notes: tieBack
      ? ['Cut 2; open at centre back (faced), tied with dori at the top and hem']
      : backHooks
        ? ['Cut 2; edge-to-edge centre back (faced), hooks and eyes']
        : backZip
          ? ['Cut 2; centre back seam with zip']
          : [],
  });
  // ── G3 part 2: princess seams / corset panels ──
  const panels = princess
    ? princessPanels(ctx, {
        front: frontPiece,
        back: backPiece,
        isWaist,
        from: style.bodiceSeams === 'princess_shoulder' ? 'shoulder' : 'armhole',
        frontStart:
          style.bodiceSeams === 'princess_shoulder' ? lerp(P(nw, 0), spF, 0.5) : P(afX, afY),
        backStart:
          style.bodiceSeams === 'princess_shoulder' ? lerp(P(nw, 0), spB, 0.5) : P(abX, abY),
        bp: P(bp.x, bp.y),
        dF,
        dB,
        yWF,
        yWB,
        backCx: Math.min(abX * 0.62, hbB * 0.5),
        backApexY: yU + 10,
        hemF: isWaist ? yWF : hemF,
        hemB: isWaist ? yWB : hemB,
        bustDart: bustDart
          ? (() => {
              const top = P(hbF, yU);
              const dirTo = fSide.pts[0]!;
              const yd = yU + 45;
              const t1 = (yd - top.y) / Math.max(1, dirTo.y - top.y);
              const t2 = (yd + bustDart - top.y) / Math.max(1, dirTo.y - top.y);
              return { upper: lerp(top, dirTo, t1), lower: lerp(top, dirTo, t2) };
            })()
          : null,
      })
    : null;
  return {
    front: panels ? panels.front : frontPiece,
    back: panels ? panels.back : backPiece,
    frontSide: panels?.frontSide ?? null,
    backSide: panels?.backSide ?? null,
    kimono,
    neckOpening,
    tieBack,
    raglan,
    yoke,
    frontArmhole,
    backArmhole,
    frontNeck,
    backNeck,
    frontWaist: Math.max(0, frontWaistLen - dF),
    backWaist: isWaist
      ? Math.max(
          0,
          edgeLength(
            back.outline,
            back.edges.find((e) => e.name === 'waist')!,
          ) - dB,
        )
      : 0,
    frontNeckPts: notched ? neckF.slice(gorgeAt) : neckF,
    backNeckPts: neckBack,
    extension: ext,
    lapel: notched
      ? {
          gorge,
          point: lapelEdge[lapelEdge.length - 1]!,
          breakY: yBreak,
          kind: lapelKind,
          edge: lapelEdge,
        }
      : null,
    frontHemY: isWaist ? yWF : hemF,
    shoulder: dist(P(nw, 0), spF),
    underarmY: yU,
    topLines,
    armholeBeforeTop,
  };
}

/** Front neckline from CF (x = 0) to the neck point (nw, 0). */
function neckCurve(style: string, nw: number, depth: number): P[] {
  const a = P(0, depth);
  const b = P(nw, 0);
  switch (style) {
    case 'v_neck':
      return [a, b];
    case 'square': {
      const r = Math.min(15, nw * 0.2, depth * 0.2);
      return [
        a,
        P(nw - r, depth),
        ...quadPts(P(nw - r, depth), P(nw, depth), P(nw, depth - r), 4),
        b,
      ];
    }
    case 'boat':
      return [a, ...cubicPts(a, P(nw * 0.6, depth), P(nw * 0.9, depth * 0.3), b, 10)];
    default:
      return [a, ...cubicPts(a, P(nw * 0.55, depth), P(nw, depth * 0.45), b, 12)];
  }
}

/** Centre and side panels of a princess / corset bodice (G3 part 2, ADR-106). */
function princessPanels(
  ctx: Ctx,
  i: {
    front: DraftPiece;
    back: DraftPiece;
    isWaist: boolean;
    from: 'shoulder' | 'armhole';
    frontStart: P;
    backStart: P;
    bp: P;
    dF: number;
    dB: number;
    yWF: number;
    yWB: number;
    backCx: number;
    backApexY: number;
    hemF: number;
    hemB: number;
    bustDart: { upper: P; lower: P } | null;
  },
): { front: DraftPiece; back: DraftPiece; frontSide: DraftPiece; backSide: DraftPiece } {
  const corset = ctx.style.bodiceSeams === 'corset';
  const make = (src: DraftPiece, front: boolean): { centre: DraftPiece; side: DraftPiece } => {
    const cx = front ? i.bp.x : i.backCx;
    const apex = front ? i.bp : P(i.backCx, i.backApexY);
    const r = splitPrincess({
      shape: { outline: src.outline, edges: src.edges },
      start: front ? i.frontStart : i.backStart,
      from: i.from,
      apex,
      waist: { x: cx, width: front ? i.dF : i.dB, y: front ? i.yWF : i.yWB },
      ...(i.isWaist
        ? {}
        : { below: { closeY: (front ? i.yWF : i.yWB) + 120, hemY: front ? i.hemF : i.hemB } }),
      ...(front && i.bustDart ? { bustDart: i.bustDart } : {}),
    });
    const waistY = front ? i.yWF : i.yWB;
    const centreEdges = ['princess', front ? 'cf' : 'cb'];
    const base = front
      ? i.isWaist
        ? 'bodice_front'
        : 'front'
      : i.isWaist
        ? 'bodice_back'
        : 'back';
    const sideTpl = front
      ? i.isWaist
        ? 'bodice_side_front'
        : 'front_side'
      : i.isWaist
        ? 'bodice_side_back'
        : 'back_side';
    const xs = (sh: { outline: P[] }) => sh.outline.map((q) => q.x);
    const ys = (sh: { outline: P[] }) => sh.outline.map((q) => q.y);
    const midX = (sh: { outline: P[] }) => (Math.min(...xs(sh)) + Math.max(...xs(sh))) / 2;
    const grain = (sh: { outline: P[] }) => ({
      from: P(midX(sh), Math.min(...ys(sh)) + 40),
      to: P(midX(sh), Math.max(...ys(sh)) - 40),
    });
    const centre: DraftPiece = {
      ...src,
      template: base,
      name: front ? 'Centre front' : 'Centre back',
      outline: r.centre.outline,
      edges: r.centre.edges,
      grainline: grain(r.centre),
      notches: [apex],
      markings: [
        ...marksOn(r.centre, src.markings),
        ...(corset ? boningMarks(r.centre, centreEdges, waistY) : []),
      ],
      notes: [
        ...src.notes,
        `Princess seam from the ${i.from}; notch = ${front ? 'bust point' : 'dart point'}`,
      ],
    };
    const side = piece(sideTpl, front ? 'Side front' : 'Side back', r.side, {
      cutQuantity: 2,
      mirrored: true,
      grainline: grain(r.side),
      notches: [apex],
      markings: corset ? boningMarks(r.side, ['princess', 'side'], waistY) : [],
      notes: ['Cut 2 (pair)'],
    });
    return { centre, side };
  };
  const f = make(i.front, true);
  const b = make(i.back, false);
  if (ctx.style.closure === 'lacing') {
    // Eyelets either side of centre back, 25 mm apart, 12 mm in.
    const top = Math.min(...b.centre.outline.filter((q) => Math.abs(q.x) < 1).map((q) => q.y));
    const bottom = i.isWaist ? i.yWB : i.yWB + 60;
    const n = Math.max(4, Math.floor((bottom - top - 30) / 25) + 1);
    for (let k = 0; k < n; k++)
      b.centre.markings.push(
        mark('drill', [P(12, top + 15 + k * 25)], k === 0 ? `${n} eyelets (lacing)` : null),
      );
    b.centre.notes.push('Lace-up back: face and bone centre back; eyelets as marked');
  }
  return { front: f.centre, back: b.centre, frontSide: f.side, backSide: b.side };
}

/**
 * Kimono sleeve (G3 part 2, ADR-106): the armhole is replaced by a sleeve cut in one with the
 * piece — the overarm line continues from the shoulder point 35° below the horizontal for the
 * sleeve length, the sleeve hem is square to it, and the underarm curves back to the side seam
 * 40 mm (kids 25) below the armpit for movement.
 */
function kimonoSleeve(
  ctx: Ctx,
  sh: { outline: P[]; edges: { name: string; from: number; to: number; intakeMm: number }[] },
  sp: P,
  under: P,
  /** Extra hem width on this piece (the other piece gets the opposite). */
  shift = 0,
): { outline: P[]; edges: { name: string; from: number; to: number; intakeMm: number }[] } {
  const e = sh.edges.find((x) => x.name === 'armhole');
  if (!e) return sh;
  const { m, style } = ctx;
  const a = (35 * Math.PI) / 180;
  const d = P(Math.cos(a), Math.sin(a));
  const n = P(-Math.sin(a), Math.cos(a));
  const L = sleeveLengthFor(ctx, 60);
  const hem =
    style.sleeve === 'long' || style.sleeve === 'three_quarter'
      ? m.wrist + 90 + (style.sleeve === 'three_quarter' ? 40 : 0)
      : style.sleeve === 'elbow'
        ? m.upper_arm * 0.9 + 60
        : m.upper_arm + 80;
  const O = P(sp.x + d.x * L, sp.y + d.y * L);
  const H = P(O.x + n.x * (hem / 2 + shift), O.y + n.y * (hem / 2 + shift));
  const drop = ctx.kids ? 25 : 40;
  const names = segmentNames(sh);
  const N = sh.outline.length;
  const pts: P[] = [];
  const segs: string[] = [];
  // Rebuild: copy the outline, replacing the armhole run by the kimono sleeve, and move the
  // underarm point down the side seam.
  for (let i = 0; i < N; i++) {
    const inArm = e.from <= e.to ? i > e.from && i < e.to : i > e.from || i < e.to;
    if (inArm) continue;
    const q = sh.outline[i]!;
    if (i === e.from) {
      pts.push(q);
      segs.push('overarm');
      pts.push(O);
      segs.push('sleeve_hem');
      pts.push(H);
      segs.push('underarm');
      const low = P(under.x - 4, under.y + drop);
      for (const c of quadPts(H, P(low.x + (H.x - low.x) * 0.25, low.y + 10), low, 10).slice(
        0,
        -1,
      )) {
        pts.push(c);
        segs.push('underarm');
      }
      continue;
    }
    if (i === e.to) {
      // The old underarm point slides down the side seam.
      pts.push(P(under.x - 4, under.y + drop));
      segs.push(names[i] ?? 'side');
      continue;
    }
    pts.push(q);
    segs.push(names[i] ?? 'edge');
  }
  const intake: Record<string, number> = {};
  for (const x of sh.edges) intake[x.name] = (intake[x.name] ?? 0) + x.intakeMm;
  return shapeFromSegments(pts, segs, intake);
}
