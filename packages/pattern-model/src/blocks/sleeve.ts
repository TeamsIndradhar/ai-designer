import type { RaglanWedge } from './bodice.js';
import {
  type Shape,
  clamp,
  clipBelow,
  shapeFromSegments,
  cubicPts,
  type DraftPiece,
  edgeLength,
  mark,
  Outline,
  P,
  piece,
  polyLength,
  solve,
} from './geom.js';
import { type Ctx, sleeveLengthFor } from './resolve.js';

/**
 * Sleeve block drafted to the bodice armhole (ADR-058): the cap height comes from the fit, the
 * sleeve width is solved so the cap seam equals the armhole plus the right amount of cap ease;
 * length, hem width and style (puff, bishop, flared) follow the style options.
 */

export interface SleeveResult {
  pieces: DraftPiece[];
  capLength: number;
  hemLength: number;
}

const CAP_RATIO = {
  fitted: 0.3,
  straight: 0.26,
  puff: 0.32,
  bishop: 0.26,
  flared: 0.24,
  // G7: a tailored sleeve has a high cap.
  two_piece: 0.31,
  // G3: flutter and cape sleeves have a low cap (they stand away from the arm); bell is set in.
  flutter: 0.18,
  bell: 0.28,
  cape: 0.16,
} as const;

export function capEaseRange(ctx: Ctx): [number, number] {
  const { style } = ctx;
  if (style.sleeveStyle === 'puff') return [20, 2000];
  // G3 part 2: a raglan sleeve's seams are the bodice's raglan lines (only the small cap part
  // under the arm carries ease).
  if (style.sleeveCut === 'raglan') return [-4, 40];
  if (ctx.knit) return [-12, 15];
  if (style.fit === 'oversized') return [-8, 20];
  if (style.fit === 'relaxed') return [0, 28];
  return style.sleeveStyle === 'fitted' || style.sleeveStyle === 'two_piece' ? [12, 45] : [5, 38];
}

export function draftSleeve(
  ctx: Ctx,
  armhole: { front: number; back: number },
  raglan?: { front: RaglanWedge; back: RaglanWedge } | null,
): SleeveResult {
  const { m, style } = ctx;
  const AH = armhole.front + armhole.back;
  const fitFactor = style.fit === 'oversized' ? 0.55 : style.fit === 'relaxed' ? 0.78 : 1;
  const knitFactor = ctx.knit
    ? 0.8
    : style.topType === 'shirt' && ctx.spec.family === 'top'
      ? 0.8
      : 1;
  let CH = AH * CAP_RATIO[style.sleeveStyle] * fitFactor * knitFactor;
  const [eLo, eHi] = capEaseRange(ctx);
  let capEase =
    style.sleeveStyle === 'puff'
      ? AH * (style.gatherRatio - 1) * 0.35
      : (eLo + Math.min(eHi, 40)) / 2;
  if (ctx.knit) capEase = 0;
  if (style.sleeveStyle === 'puff') CH *= 1.25;

  const cap = (hw: number) => {
    const back = cubicPts(P(0, CH), P(hw * 0.35, CH * 0.88), P(hw * 0.55, 0), P(hw, 0), 12);
    const front = cubicPts(P(hw, 0), P(hw * 1.45, 0), P(hw * 1.7, CH * 0.95), P(2 * hw, CH), 12);
    return {
      back,
      front,
      length: polyLength([P(0, CH), ...back]) + polyLength([P(hw, 0), ...front]),
    };
  };
  let hw = solve((x) => cap(x).length, AH + capEase, 40, 600);
  // Never narrower than the arm.
  const minHalf = (m.upper_arm + (ctx.knit ? 20 : 45)) / 2;
  if (hw < minHalf) hw = minHalf;
  const capPts = cap(hw);

  const L = sleeveLengthFor(ctx, CH);
  const arm = m.arm_length;
  const t = clamp((L - CH) / Math.max(1, arm - CH), 0, 1);
  const wristHalf = (m.wrist + 70) / 2;
  let hemHalf: number;
  switch (style.sleeveStyle) {
    case 'fitted':
      hemHalf = hw + (Math.max(wristHalf, hw * 0.55) - hw) * t;
      break;
    case 'flutter':
      // G3: a short sleeve flaring into a frill (cut on the bias for soft folds).
      hemHalf = hw * 1.9;
      break;
    case 'cape':
      // G3: a panel hanging from the shoulder, open under the arm.
      hemHalf = hw * 2.1;
      break;
    case 'bell':
      // G3: fitted to the elbow, then wide (the elbow point is added to the outline below).
      hemHalf = hw * 1.7;
      break;
    case 'two_piece':
      // Tailored: tapers to a jacket cuff a little wider than a fitted sleeve (over a shirt cuff).
      hemHalf = hw + (Math.max(wristHalf + 25, hw * 0.62) - hw) * t;
      break;
    case 'puff':
      hemHalf = hw * 1.15;
      break;
    case 'bishop':
      hemHalf = hw * 1.25;
      break;
    case 'flared':
      hemHalf = hw * (1.2 + 0.4 * t);
      break;
    default:
      hemHalf = hw - (hw - Math.max(wristHalf, hw * 0.6)) * 0.6 * t;
  }
  if (style.fit === 'oversized' || style.fit === 'relaxed')
    hemHalf = Math.max(hemHalf, hw * 0.85 * (1 - 0.2 * t));

  // G3: a bell sleeve narrows to the elbow first; a cape sleeve's underarm edges stay open.
  const bell = style.sleeveStyle === 'bell' && L > CH + 200;
  const cape = style.sleeveStyle === 'cape';
  const elbowY = CH + (L - CH) * 0.45;
  const elbowHalf = Math.max(wristHalf + 20, hw * 0.8);
  const o = new Outline(P(0, CH));
  o.poly('cap', capPts.back).poly('cap', capPts.front);
  if (bell) o.line('underarm_front', P(hw + elbowHalf, elbowY));
  o.line(cape ? 'open_front' : 'underarm_front', P(hw + hemHalf, L));
  o.line('hem', P(hw - hemHalf, L));
  if (bell) o.line('underarm_back', P(hw - elbowHalf, elbowY));
  const shape = o.close(cape ? 'open_back' : 'underarm_back');

  const capLength = edgeLength(
    shape.outline,
    shape.edges.find((e) => e.name === 'cap')!,
  );
  const hemLength = hemHalf * 2;

  const pieces: DraftPiece[] = [];
  const markings = [];
  const notes: string[] = [];
  if (cape)
    notes.push(
      'Cape sleeve: hem the front and back edges and leave them open under the arm; sew the cap between the notches, bind the rest of the armhole',
    );
  if (style.sleeveStyle === 'flutter')
    notes.push('Flutter sleeve: cut on the bias, narrow rolled hem');
  const gatherCap = style.sleeveStyle === 'puff';
  if (gatherCap) {
    markings.push(mark('gather', [capPts.back[3]!, P(hw, 0), capPts.front[8]!], 'gather the cap'));
    notes.push('Gather the cap between the marks to fit the armhole');
  }
  // Cuff / band.
  const cuffKind =
    style.cuff !== 'none'
      ? style.cuff
      : style.sleeveStyle === 'puff' || style.sleeveStyle === 'bishop'
        ? 'band'
        : 'none';
  if (cuffKind === 'shirt') {
    const cuffLen = m.wrist + 55;
    const overlap = 20;
    const depth = ctx.kids ? 45 : 60;
    const pleats = Math.max(0, hemLength - cuffLen);
    if (pleats > 0) shape.edges.find((e) => e.name === 'hem')!.intakeMm = pleats;
    markings.push(
      mark('line', [P(hw * 0.5, L), P(hw * 0.5, L - (ctx.kids ? 90 : 140))], 'sleeve placket slit'),
    );
    if (pleats > 0)
      markings.push(
        mark('pleat', [P(hw * 0.8, L), P(hw * 0.8 + Math.min(pleats, 30), L)], 'pleat'),
      );
    pieces.push(
      piece(
        'cuff',
        'Cuff',
        new Outline(P(0, 0))
          .line('top', P(cuffLen + overlap, 0))
          .line('end', P(cuffLen + overlap, depth * 2))
          .line('bottom', P(0, depth * 2))
          .close('end_b'),
        {
          cutQuantity: 2,
          foldLine: { from: P(0, depth), to: P(cuffLen + overlap, depth) },
          grainline: { from: P(30, depth), to: P(cuffLen - 10, depth) },
          markings: [
            mark('buttonhole', [P(cuffLen + overlap - 12, depth * 0.5)]),
            mark('button', [P(12, depth * 0.5)]),
          ],
          notes: [
            'Cut 2 + 2 interfacing; fold along the fold line',
            `Includes ${overlap} mm overlap`,
          ],
          inputs: { length: cuffLen, overlap, depth },
        },
      ),
    );
  } else if (cuffKind === 'band') {
    const atLength =
      style.sleeve === 'long'
        ? m.wrist + 40
        : m.upper_arm * (style.sleeve === 'short' || style.sleeve === 'cap' ? 1 : 0.85) + 30;
    const depth = 30;
    const gather = Math.max(0, hemLength - atLength);
    shape.edges.find((e) => e.name === 'hem')!.intakeMm = gather;
    if (gather > 0)
      markings.push(
        mark('gather', [P(hw - hemHalf + 20, L), P(hw + hemHalf - 20, L)], 'gather into the band'),
      );
    pieces.push(
      piece(
        'sleeve_band',
        'Sleeve band',
        new Outline(P(0, 0))
          .line('top', P(atLength, 0))
          .line('end', P(atLength, depth * 2))
          .line('bottom', P(0, depth * 2))
          .close('end_b'),
        {
          cutQuantity: 2,
          foldLine: { from: P(0, depth), to: P(atLength, depth) },
          grainline: { from: P(20, depth), to: P(atLength - 20, depth) },
          notes: ['Cut 2; fold along the fold line'],
          inputs: { length: atLength, depth },
        },
      ),
    );
  }
  if (raglan) {
    const r = raglanOutline({ back: capPts.back, front: capPts.front, hw, CH }, shape, raglan);
    pieces.unshift(
      piece('sleeve', 'Raglan sleeve', r, {
        cutQuantity: 2,
        mirrored: true,
        grainline: { from: P(hw, CH + 20), to: P(hw, L - 30) },
        notches: [],
        markings,
        notes: [
          ...notes,
          'Raglan sleeve: the raglan seams join the front and back from the neck to the underarm',
          'Sew the shoulder dart (the V at the top) — it shapes the sleeve over the shoulder',
        ],
        inputs: { capHeight: CH, bicep: hw * 2, length: L },
      }),
    );
    return { pieces, capLength, hemLength };
  }
  if (style.sleeveStyle === 'two_piece') {
    const two = twoPieceSleeve(ctx, {
      capBack: capPts.back,
      capFront: capPts.front,
      hw,
      hemHalf,
      CH,
      L,
    });
    pieces.unshift(
      piece('sleeve', 'Top sleeve', two.top, {
        cutQuantity: 2,
        mirrored: true,
        grainline: { from: P(hw, CH + 20), to: P(hw, L - 30) },
        notches: [P(hw, 0), capPts.front[6]!, capPts.back[6]!],
        markings: [...markings, mark('line', [two.elbowTop[0], two.elbowTop[1]], 'elbow line')],
        notes: [
          ...notes,
          'Two-piece sleeve: cut 2 (pair) top sleeves; sew to the under sleeve along the front and back seams',
          'Ease the back seam of the top sleeve at the elbow; check the pitch on the toile',
        ],
        inputs: { capHeight: CH, bicep: hw * 2, length: L, capEase: capLength - AH },
      }),
      piece('under_sleeve', 'Under sleeve', two.under, {
        cutQuantity: 2,
        mirrored: true,
        grainline: { from: two.underGrain[0], to: two.underGrain[1] },
        notes: ['Cut 2 (pair) under sleeves'],
        inputs: { length: L },
      }),
    );
    return { pieces, capLength, hemLength };
  }
  pieces.unshift(
    piece('sleeve', 'Sleeve', shape, {
      cutQuantity: 2,
      mirrored: true,
      grainline: { from: P(hw, CH + 20), to: P(hw, L - 30) },
      notches: [P(hw, 0), capPts.front[6]!, capPts.back[5]!, capPts.back[6]!],
      markings,
      notes: [...notes, 'Single notch = front, double notch = back'],
      inputs: { capHeight: CH, bicep: hw * 2, length: L, capEase: capLength - AH },
    }),
  );
  return { pieces, capLength, hemLength };
}

/**
 * Two-piece tailored sleeve (G7, ADR-104), split from the one-piece draft: the back seam runs from
 * the back cap (a little below the crown) to the back of the hem, the front seam from the front cap
 * to the front of the hem. The top sleeve keeps the crown; the under sleeve is the two side strips
 * joined along the old underarm line (the front strip turned to meet the back one), so the cap
 * length and the hem width are unchanged. Edge names on the top sleeve stay `cap`, `hem`,
 * `underarm_front` (front seam) and `underarm_back` (back seam) so checks and flats read it like a
 * sleeve; the under sleeve has `cap`, `hem`, `front_seam`, `back_seam`.
 */
export function twoPieceSleeve(
  ctx: Ctx,
  g: { capBack: P[]; capFront: P[]; hw: number; hemHalf: number; CH: number; L: number },
): { top: Shape; under: Shape; elbowTop: [P, P]; underGrain: [P, P] } {
  const { capBack, capFront, hw, hemHalf, CH, L } = g;
  const start = P(0, CH);
  // Cap points: back from the underarm (0, CH) up to the crown; front from the crown down.
  const back = [start, ...capBack];
  const front = [capFront[0] ?? P(hw, 0), ...capFront];
  const bi = Math.max(1, Math.round(back.length * 0.35));
  const fi = Math.min(front.length - 2, Math.round(front.length * 0.7));
  const Bk = back[bi]!;
  const Fr = front[fi]!;
  const hb = P(hw - hemHalf * 0.5, L);
  const hf = P(hw + hemHalf * 0.6, L);
  const hemB = P(hw - hemHalf, L);
  const hemF = P(hw + hemHalf, L);

  const to = new Outline(Bk);
  to.poly('cap', back.slice(bi + 1));
  to.poly('cap', front.slice(1, fi + 1));
  to.line('underarm_front', hf);
  to.line('hem', hb);
  const top = to.close('underarm_back');

  // Front strip turned about the underarm point so its underarm line meets the back one.
  const vB = P(hemB.x - start.x, hemB.y - start.y);
  const corner = P(2 * hw, CH);
  const vF = P(hemF.x - corner.x, hemF.y - corner.y);
  const rot = Math.atan2(vB.y, vB.x) - Math.atan2(vF.y, vF.x);
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  const T = (q: P) => {
    const x = q.x - corner.x;
    const y = q.y - corner.y;
    return P(start.x + x * c - y * sn, start.y + x * sn + y * c);
  };
  const uo = new Outline(Bk);
  uo.line('back_seam', hb);
  uo.line('hem', hemB);
  uo.line('hem', T(hf));
  uo.line('front_seam', T(Fr));
  uo.poly('cap', front.slice(fi + 1).map(T));
  uo.poly('cap', back.slice(1, bi));
  const under = uo.close('cap');
  const elbowY = CH + (L - CH) * 0.5;
  void ctx;
  return {
    top,
    under,
    elbowTop: [P(hb.x + (Bk.x - hb.x) * 0.5, elbowY), P(hf.x + (Fr.x - hf.x) * 0.5, elbowY)],
    underGrain: [P(hemB.x, CH + 40), P(hemB.x, L - 30)],
  };
}

/**
 * Off-shoulder sleeve (G3, ADR-105): the sleeve drafted to the whole armhole, its cap then cut
 * straight across so the cap left equals the armhole left below the bodice top line (+ a little
 * ease). The cut is the sleeve's part of the top line (elastic casing).
 */
export function cutCapForTopLine(sleeve: DraftPiece, targetCap: number): DraftPiece {
  const capOf = (sh: { outline: P[]; edges: { name: string; from: number; to: number }[] }) =>
    sh.edges.filter((e) => e.name === 'cap').reduce((s, e) => s + edgeLength(sh.outline, e), 0);
  const ys = sleeve.outline.map((q) => q.y);
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const cap = capOf(clipBelow(sleeve, () => mid, 'top'));
    if (cap > targetCap) lo = mid;
    else hi = mid;
  }
  const y = (lo + hi) / 2;
  const shape = clipBelow(sleeve, () => y, 'top');
  const top = shape.edges.find((e) => e.name === 'top');
  return {
    ...sleeve,
    outline: shape.outline,
    edges: shape.edges,
    notches: sleeve.notches.filter((q) => q.y > y),
    markings: [
      ...sleeve.markings.filter((m) => m.points.every((q) => q.y > y)),
      ...(top
        ? [
            mark(
              'line',
              [shape.outline[top.from]!, shape.outline[top.to]!],
              'elastic (top edge casing)',
            ),
          ]
        : []),
    ],
    notes: [
      ...sleeve.notes,
      'Off-shoulder: the top edge continues the bodice top line; one elastic casing all round',
    ],
  };
}

/**
 * Raglan sleeve outline (G3 part 2, ADR-106): the cap above the raglan points is replaced by the
 * shoulder wedges cut from the bodice — the front wedge turned so its shoulder point sits on the
 * crown and its raglan point on the front cap 80 % down, the back wedge (mirrored: it is on the
 * other side of the sleeve) likewise on the back cap. Edge names: `cap` (the two raglan seams, so
 * cap checks and flats read it), `neck_back` / `neck_front`, `shoulder_back` / `shoulder_front`
 * (the shoulder dart), and the sleeve's own underarm and hem edges.
 */
function raglanOutline(
  cap: { back: P[]; front: P[]; hw: number; CH: number },
  shape: { outline: P[]; edges: { name: string; from: number; to: number; intakeMm: number }[] },
  w: { front: RaglanWedge; back: RaglanWedge },
): { outline: P[]; edges: { name: string; from: number; to: number; intakeMm: number }[] } {
  const { hw, CH } = cap;
  const crown = P(hw, 0);
  const backCap = [P(0, CH), ...cap.back]; // underarm → crown
  const frontCap = [crown, ...cap.front]; // crown → underarm
  // The cap point at the wedge's own shoulder-point → raglan-point distance from the crown, so
  // the wedge lands on the cap with no gap.
  const chordAt = (pts: P[], d: number, fromEnd: boolean) => {
    const list = fromEnd ? [...pts].reverse() : pts;
    // list starts at the crown
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]!;
      const b = list[i]!;
      const da = Math.hypot(a.x - crown.x, a.y - crown.y);
      const db = Math.hypot(b.x - crown.x, b.y - crown.y);
      if (da <= d && db >= d) {
        const t = db > da ? (d - da) / (db - da) : 0;
        const p = lerpP(a, b, t);
        return { p, i: fromEnd ? pts.length - i : i };
      }
    }
    return fromEnd ? { p: pts[0]!, i: 0 } : { p: pts[pts.length - 1]!, i: pts.length - 1 };
  };
  const chord = (wd: RaglanWedge) => {
    const sp = wd.shoulder[1]!;
    const R = wd.armhole[wd.armhole.length - 1]!;
    return Math.hypot(R.x - sp.x, R.y - sp.y);
  };
  const rf = chordAt(frontCap, chord(w.front), false);
  const rb = chordAt(backCap, chord(w.back), true);
  const fit = (wd: RaglanWedge, mirror: boolean, toR: P) => {
    const m = (q: P) => (mirror ? P(-q.x, q.y) : q);
    const sp = m(wd.shoulder[1]!);
    const R = m(wd.armhole[wd.armhole.length - 1]!);
    const ang = Math.atan2(toR.y - crown.y, toR.x - crown.x) - Math.atan2(R.y - sp.y, R.x - sp.x);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return (q: P) => {
      const p = m(q);
      const x = p.x - sp.x;
      const y = p.y - sp.y;
      return P(crown.x + x * c - y * s, crown.y + x * s + y * c);
    };
  };
  // The front wedge is mirrored (it lies on the far side of its raglan line from the cap); the
  // back one is already the right way round on the back of the sleeve.
  const tf = fit(w.front, true, rf.p);
  const tb = fit(w.back, false, rb.p);
  const pts: P[] = [];
  const segs: string[] = [];
  const push = (list: P[], name: string) => {
    for (const q of list) {
      if (
        pts.length &&
        Math.hypot(q.x - pts[pts.length - 1]!.x, q.y - pts[pts.length - 1]!.y) < 0.05
      )
        continue;
      pts.push(q);
      segs.push(name);
    }
  };
  // Back: cap from the underarm to the raglan point, then the raglan line up to the neck.
  push(backCap.slice(0, rb.i), 'cap');
  push([rb.p], 'cap');
  push([...w.back.raglan].reverse().map(tb).slice(1), 'cap');
  push(w.back.neck.map(tb).slice(1), 'neck_back');
  push([tb(w.back.shoulder[1]!)], 'shoulder_back');
  push([tf(w.front.shoulder[0]!)], 'shoulder_front');
  push([...w.front.neck].reverse().map(tf).slice(1), 'neck_front');
  push(w.front.raglan.map(tf).slice(1), 'cap');
  push([rf.p, ...frontCap.slice(rf.i)], 'cap');
  // Then the sleeve's own underarm and hem: from the front underarm point round to the back one.
  const e = shape.edges.find((x) => x.name === 'underarm_front');
  if (e) {
    const n = shape.outline.length;
    for (let i = e.from; (i + 1) % n !== 0; i = (i + 1) % n) {
      const name = shape.edges.find((x) =>
        x.from <= x.to ? i >= x.from && i < x.to : i >= x.from || i < x.to,
      )?.name;
      push([shape.outline[(i + 1) % n]!], name ?? 'edge');
    }
  }
  // Segment names: segment k starts at point k; the last one closes back to the start.
  // push() names each point by the segment arriving at it; segment k runs from point k to k + 1,
  // and the last one closes back to the start (the back underarm).
  const segNames = pts.map((_, k) => segs[k + 1] ?? 'underarm_back');
  return shapeFromSegments(pts, segNames, {});
}

const lerpP = (a: P, b: P, t: number) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
