import {
  clamp,
  cubicPts,
  dart,
  type DraftPiece,
  edgeLength,
  mark,
  Outline,
  P,
  piece,
  quadPts,
  rect,
} from './geom.js';
import { type Ctx, lengthFor } from './resolve.js';

/**
 * Skirt blocks (ADR-058): half front and half back on the fold. Straight/pencil/A-line/flared are
 * drafted from waist, hip and waist-to-hip with darts and side shaping; gathered skirts are
 * rectangles; half and full circles are sectors whose waist arc equals the waist.
 */

export interface SkirtInput {
  /** Finished half waists to match (dress bodice); omitted → from the body + ease. */
  frontWaist?: number;
  backWaist?: number;
  /** Dress skirts never have their own waistband. */
  forDress?: boolean;
  /** Button extension of the bodice (shirt dresses). */
  extension?: number;
}

export interface SkirtResult {
  pieces: DraftPiece[];
  /** Finished full waist of the skirt (for the waistband). */
  waist: number;
}

export function draftSkirt(ctx: Ctx, input: SkirtInput = {}): SkirtResult {
  const { m, style, ease } = ctx;
  const W = m.waist + (input.forDress ? ease.waist : Math.min(ease.waist, 20));
  const H = m.hip + ease.hip;
  const wh = m.waist_to_hip;
  const L = lengthFor(ctx, 'skirt');
  const qwF = input.frontWaist ?? W / 4 + 5;
  const qwB = input.backWaist ?? W / 4 - 5;
  const qhF = H / 4 + 5;
  const qhB = H / 4 - 5;
  const shape = style.skirt;
  const backZip = style.closure === 'back_zip';
  const sideZip = style.closure === 'side_zip' || (!input.forDress && style.closure === 'none');
  const prefix = input.forDress ? 'skirt' : 'skirt';
  const nameF = input.forDress ? 'Skirt front' : 'Front';
  const nameB = input.forDress ? 'Skirt back' : 'Back';
  const pieces: DraftPiece[] = [];
  /** Dress opening all the way down (shirt dress): extension + grown-on facing on the skirt front. */
  const opening =
    input.forDress && style.closure === 'front_buttons'
      ? { ext: input.extension ?? 15, facing: ctx.kids ? 45 : 60 }
      : null;

  if (shape === 'circle' || shape === 'half_circle') {
    const full = 2 * (qwF + qwB); // whole waist
    const fraction = shape === 'circle' ? 1 : 0.5;
    const r = full / (2 * Math.PI * fraction);
    const at = (rad: number, a: number) => P(rad * Math.sin(a), rad * Math.cos(a) - r);
    for (const front of [true, false]) {
      // The drawn half piece (cut on the fold) carries its own half waist.
      const sweep = (front ? qwF : qwB) / r;
      const steps = 16;
      const waist = Array.from({ length: steps + 1 }, (_, i) => at(r, (sweep * i) / steps));
      const hem = Array.from({ length: steps + 1 }, (_, i) => at(r + L, sweep * (1 - i / steps)));
      const o = new Outline(waist[0]!);
      o.poly('waist', waist.slice(1)).line('side', hem[0]!).poly('hem', hem.slice(1));
      const s = o.close(front ? 'cf' : 'cb');
      const split = !front && backZip;
      pieces.push(
        piece(`${prefix}_${front ? 'front' : 'back'}`, front ? nameF : nameB, s, {
          cutQuantity: split ? 2 : 1,
          mirrored: split,
          foldLine: split ? null : { from: waist[0]!, to: hem[steps]! },
          grainline: { from: at(r + 40, sweep * 0.02), to: at(r + L - 40, sweep * 0.02) },
          markings: zipMarks(front, backZip, sideZip, input.forDress, s.outline, 0),
          notes: [
            `${shape === 'circle' ? 'Full' : 'Half'} circle: waist radius ${Math.round(r)} mm`,
            'Let it hang 24 h before hemming',
          ],
          inputs: { radius: r, length: L },
        }),
      );
    }
    return { pieces, waist: full };
  }

  if (shape === 'kali')
    return draftKaliSkirt(ctx, { qwF, qwB, L, backZip, sideZip, forDress: !!input.forDress });

  if (GORED.includes(shape))
    return draftGoredSkirt(ctx, { qwF, qwB, qhF, qhB, L, backZip, forDress: !!input.forDress });

  if (shape === 'gathered') {
    const ratio = style.gatherRatio;
    for (const front of [true, false]) {
      const qw = front ? qwF : qwB;
      const w = Math.max(qw * ratio, front ? qhF + 30 : qhB + 30);
      const o = new Outline(P(0, 0));
      o.line('waist', P(w, 0)).line('side', P(w, L)).line('hem', P(0, L));
      let s = o.close(front ? 'cf' : 'cb');
      s.edges.find((e) => e.name === 'waist')!.intakeMm = w - qw;
      if (front && opening) s = withOpening(s, opening);
      const split = (!front && backZip) || (front && !!opening);
      pieces.push(
        piece(`${prefix}_${front ? 'front' : 'back'}`, front ? nameF : nameB, s, {
          cutQuantity: split ? 2 : 1,
          mirrored: split,
          foldLine: split ? null : { from: P(0, 0), to: P(0, L) },
          grainline: { from: P(w * 0.5, 40), to: P(w * 0.5, L - 40) },
          markings: [
            mark('gather', [P(15, 0), P(w - 15, 0)], `gather to ${Math.round(qw)} mm`),
            ...zipMarks(front, backZip, sideZip, input.forDress, s.outline, w),
            ...(front && opening ? openingMarks(opening, L, style.buttons) : []),
          ],
          inputs: { gatherRatio: ratio, length: L },
        }),
      );
    }
    return { pieces, waist: 2 * (qwF + qwB) };
  }

  for (const front of [true, false]) {
    const qw = front ? qwF : qwB;
    const qh = front ? qhF : qhB;
    const excess = Math.max(0, qh - qw);
    const dartShare = shape === 'flared' ? 0 : shape === 'a_line' ? 0.3 : front ? 0.45 : 0.55;
    const darts =
      style.darts || !input.forDress ? clamp(excess * dartShare, 0, front ? 30 : 50) : 0;
    const side = excess - darts;
    const below = Math.max(0, L - wh);
    const hemX =
      shape === 'pencil'
        ? qh - (ctx.kids ? 10 : 25)
        : shape === 'a_line'
          ? qh + below * 0.16
          : shape === 'flared'
            ? qh + below * 0.38
            : qh;
    const rise = shape === 'flared' ? 18 : 10;
    const waistSide = P(qw + darts, -rise * clamp(side / 40, 0.3, 1));
    const o = new Outline(P(0, 0));
    o.quad('waist', P(waistSide.x * 0.6, 0), waistSide, 8);
    if (darts) o.intake('waist', darts);
    o.poly('side', quadPts(waistSide, P(qh, wh * 0.4), P(qh, wh), 8));
    if (L > wh) o.line('side', P(hemX, L));
    // Flared hems curve so the hem meets the side seam at a right angle.
    if (shape === 'flared' || shape === 'a_line')
      o.quad('hem', P(hemX * 0.5, L + (hemX - qh) * 0.12), P(0, L + (hemX - qh) * 0.06), 10);
    else o.line('hem', P(0, L));
    let s = o.close(front ? 'cf' : 'cb');
    if (front && opening) s = withOpening(s, opening);
    const marks = [];
    if (darts) {
      const n = front ? 1 : darts > 25 ? 2 : 1;
      const each = darts / n;
      for (let i = 0; i < n; i++) {
        const x = front ? Math.min(90, qw * 0.45) : qw * (n === 1 ? 0.45 : 0.33 + i * 0.3);
        const len = front ? 90 : 130 - i * 20;
        marks.push(dart(P(x - each / 2, 0), P(x, len), P(x + each / 2, 0), 'dart'));
      }
    }
    const split = (!front && backZip) || (front && !!opening);
    if (front && opening) marks.push(...openingMarks(opening, L, style.buttons));
    pieces.push(
      piece(`${prefix}_${front ? 'front' : 'back'}`, front ? nameF : nameB, s, {
        cutQuantity: split ? 2 : 1,
        mirrored: split,
        foldLine: split ? null : { from: P(0, 0), to: P(0, L) },
        grainline: { from: P(qw * 0.5, 60), to: P(qw * 0.5, L - 60) },
        markings: [...marks, ...zipMarks(front, backZip, sideZip, input.forDress, s.outline, qh)],
        notches: [P(qh, wh)],
        inputs: { length: L, waist: qw, hip: qh },
      }),
    );
  }
  return { pieces, waist: 2 * (qwF + qwB) };
}

function zipMarks(
  front: boolean,
  backZip: boolean,
  sideZip: boolean,
  dress: boolean | undefined,
  outline: readonly P[],
  sideX: number,
) {
  if (backZip && !front) return [mark('zip', [P(0, 0), P(0, dress ? 150 : 180)], 'invisible zip')];
  if (sideZip && front && !dress)
    return [mark('zip', [P(sideX, 5), P(sideX, 180)], 'zip on the left side seam')];
  void outline;
  return [];
}

/** Straight waistband for skirts and trousers (overlap for the button). */
export function draftWaistband(ctx: Ctx, waist: number): DraftPiece {
  const overlap = 35;
  const h = ctx.kids ? 30 : 38;
  const len = Math.round(waist + overlap);
  return piece(
    'waistband',
    'Waistband',
    new Outline(P(0, 0))
      .line('long', P(len, 0))
      .line('end', P(len, h * 2))
      .line('long_b', P(0, h * 2))
      .close('end_b'),
    {
      cutQuantity: 1,
      foldLine: { from: P(0, h), to: P(len, h) },
      grainline: { from: P(40, h * 0.5), to: P(len - 40, h * 0.5) },
      markings: [mark('buttonhole', [P(len - 15, h * 0.5)]), mark('button', [P(15, h * 0.5)])],
      notes: ['Cut 1 + 1 interfacing', `Includes ${overlap} mm overlap`],
      inputs: { waist, overlap, height: h },
    },
  );
}

export const waistOf = (p: DraftPiece) => {
  const e = p.edges.find((x) => x.name === 'waist');
  return e ? edgeLength(p.outline, e) - e.intakeMm : 0;
};

type Shape = {
  outline: P[];
  edges: { name: string; from: number; to: number; intakeMm: number }[];
};

/**
 * Adds a button extension and grown-on facing on the CF side of a half front whose outline starts
 * at the CF waist (0, 0) and closes along CF: the CF edge becomes extension → facing → front edge.
 */
function withOpening(s: Shape, o: { ext: number; facing: number }): Shape {
  const n = s.outline.length;
  const cf = s.edges.find((e) => e.name === 'cf')!;
  const hemPt = s.outline[cf.from]!;
  const pts = [
    ...s.outline,
    P(-o.ext, hemPt.y),
    P(-o.ext - o.facing, hemPt.y),
    P(-o.ext - o.facing, 0),
    P(-o.ext, 0),
  ];
  const edges = s.edges.filter((e) => e.name !== 'cf').map((e) => ({ ...e }));
  edges.push({ name: 'hem_ext', from: n - 1, to: n, intakeMm: 0 });
  edges.push({ name: 'facing', from: n, to: n + 1, intakeMm: 0 });
  edges.push({ name: 'front_edge', from: n + 1, to: n + 2, intakeMm: 0 });
  edges.push({ name: 'facing', from: n + 2, to: n + 3, intakeMm: 0 });
  edges.push({ name: 'waist_ext', from: n + 3, to: 0, intakeMm: 0 });
  return { outline: pts, edges };
}

function openingMarks(o: { ext: number }, L: number, buttons: number | null) {
  const count = buttons
    ? Math.max(2, Math.round(buttons / 2))
    : Math.max(2, Math.round((L - 160) / 100));
  const out = [mark('fold', [P(-o.ext, 0), P(-o.ext, L)], 'fold back facing')];
  for (let i = 0; i < count; i++)
    out.push(mark('button', [P(0, 60 + ((L - 220) * i) / Math.max(1, count - 1))]));
  return out;
}

/** G3 (ADR-105): skirts drafted as six gores. */
const GORED: readonly string[] = ['gored', 'trumpet', 'mermaid', 'ball_gown'];

/**
 * Six-gore skirt (G3, ADR-105): a centre front and centre back gore (half drawn, on the fold or
 * split at CB for the zip) and a side front and side back gore (cut 2 each). Each gore takes a
 * third of its half waist and hip, follows the hip, then flares: from the hip (gored, ball gown —
 * a ball gown from the waist, very full, with a tulle petticoat), from mid-thigh (trumpet) or from
 * just below the knee, fitted above it (mermaid). The hem curves up at every seam so the seams are
 * no longer than the centre lines.
 */
function draftGoredSkirt(
  ctx: Ctx,
  g: {
    qwF: number;
    qwB: number;
    qhF: number;
    qhB: number;
    L: number;
    backZip: boolean;
    forDress: boolean;
  },
): SkirtResult {
  const { m, style } = ctx;
  const shape = style.skirt;
  const wh = m.waist_to_hip;
  const L = g.L;
  const k = ctx.kids ? 0.55 : 1;
  const knee = m.waist_to_knee;
  // Flare per seam edge and where it starts.
  const spec = {
    gored: { flare: 70 * k, from: wh, taper: 1 },
    trumpet: { flare: 150 * k, from: wh + (knee - wh) * 0.55, taper: 0.97 },
    mermaid: { flare: 200 * k, from: knee + 40 * k, taper: 0.9 },
    ball_gown: { flare: 300 * k, from: 0, taper: 1 },
  }[shape as 'gored' | 'trumpet' | 'mermaid' | 'ball_gown'];
  const from = Math.min(spec.from, L - 80);

  /** Seam edge (right side) of a gore with half widths wa (waist) and hb (hip). */
  const seam = (wa: number, hb: number): P[] => {
    if (shape === 'ball_gown') return [P(wa, 0), P(wa + spec.flare, L)];
    const hip = quadPts(P(wa, 0), P(hb, wh * 0.45), P(hb, wh), 8);
    const pts = [P(wa, 0), ...hip];
    const fitted = hb * spec.taper;
    if (from > wh + 5) pts.push(P(fitted, from));
    // Flare curving out (a little concave like a trumpet bell).
    const start = pts[pts.length - 1]!;
    pts.push(
      ...quadPts(
        start,
        P(start.x + spec.flare * 0.15, start.y + (L - start.y) * 0.6),
        P(start.x + spec.flare, L),
        10,
      ),
    );
    return pts;
  };
  /** Shortens the seam at the hem so it is no longer than the centre line. */
  const level = (pts: P[]) => {
    const extra = polyLen(pts) - L;
    if (extra <= 0.5) return { pts, lift: 0 };
    const last = pts[pts.length - 1]!;
    const lifted = [...pts.slice(0, -1), P(last.x, last.y - extra)];
    return { pts: lifted, lift: extra };
  };
  /**
   * Hem from the seam end (xEnd, L − lift) to the centre (0, L), leaving the seam at a right
   * angle (so neighbouring gores meet in a smooth line) and level at the centre; `half`: the
   * right half only, else mirrored on to the left.
   */
  const hemCurve = (seamPts: P[], lift: number, half: boolean) => {
    const a = seamPts[seamPts.length - 1]!;
    const before = seamPts[seamPts.length - 2] ?? P(a.x, 0);
    const dx = a.x - before.x;
    const dy = a.y - before.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.max(8, a.x * 0.12);
    // Square to the seam, but never turning up more than half way (a strongly flared seam runs
    // almost sideways at the hem).
    const px = -dy / len;
    const py = dx / len;
    const mx = (px - 1) / 2;
    const my = py / 2;
    const ml = Math.hypot(mx, my) || 1;
    // A seam running more sideways than down (strong flare): leave the hem level instead.
    const c1 =
      Math.abs(dx / len) > 0.7 ? P(a.x - k, a.y) : P(a.x + (mx / ml) * k, a.y + (my / ml) * k);
    const right = [a, ...cubicPts(a, c1, P(a.x * 0.5, L), P(0, L), 14)];
    void lift;
    if (half) return right;
    const mirror = (q: P) => P(-q.x, q.y);
    return [...right, ...[...right].reverse().slice(1).map(mirror)];
  };

  const pieces: DraftPiece[] = [];
  const centre = (front: boolean) => {
    const qw = front ? g.qwF : g.qwB;
    const qh = front ? g.qhF : g.qhB;
    const { pts, lift } = level(seam(qw / 3, qh / 3));
    const o = new Outline(P(0, 0));
    o.poly('waist', [pts[0]!]).poly('side', pts.slice(1));
    const hem = hemCurve(pts, lift, true);
    o.poly('hem', hem.slice(1));
    if (o.last.x > 0.01) o.line('hem', P(0, L));
    const s = o.close(front ? 'cf' : 'cb');
    const split = !front && g.backZip;
    return piece(
      front ? 'skirt_front' : 'skirt_back',
      front ? 'Centre front gore' : 'Centre back gore',
      s,
      {
        cutQuantity: split ? 2 : 1,
        mirrored: split,
        foldLine: split ? null : { from: P(0, 0), to: P(0, L) },
        grainline: { from: P(qw / 6, 60), to: P(qw / 6, L - 60) },
        markings: split
          ? [mark('zip', [P(0, 0), P(0, g.forDress ? 150 : 180)], 'invisible zip')]
          : [],
        notes: [split ? 'Cut 2 (pair); centre back seam with zip' : 'Cut 1 on the fold'],
        inputs: { length: L, waist: qw / 3, hip: qh / 3 },
      },
    );
  };
  const side = (front: boolean) => {
    const qw = front ? g.qwF : g.qwB;
    const qh = front ? g.qhF : g.qhB;
    const { pts, lift } = level(seam(qw / 3, qh / 3));
    const mirror = (q: P) => P(-q.x, q.y);
    const o = new Outline(mirror(pts[0]!));
    o.line('waist', pts[0]!).poly('side', pts.slice(1));
    o.poly('hem', hemCurve(pts, lift, false).slice(1));
    o.poly('side_b', [...pts].reverse().slice(1, -1).map(mirror));
    const s = o.close('side_b');
    return piece(
      front ? 'skirt_side_front' : 'skirt_side_back',
      front ? 'Side front gore' : 'Side back gore',
      s,
      {
        cutQuantity: 2,
        mirrored: true,
        grainline: { from: P(0, 60), to: P(0, L - 60) },
        notes: ['Cut 2 (pair); joins the centre gore and, at the side seam, the other side gore'],
        inputs: { length: L, waist: (2 * qw) / 3, hip: (2 * qh) / 3 },
      },
    );
  };
  pieces.push(centre(true), centre(false), side(true), side(false));
  if (shape === 'ball_gown') {
    for (const p of pieces) {
      const e = p.edges.find((x) => x.name === 'hem');
      if (e) p.markings.push(mark('line', edgePointsOf(p, e), 'horsehair braid (hem)'));
    }
    pieces.push(...draftPetticoat(ctx, 2 * (g.qwF + g.qwB), L));
  }
  if (shape === 'mermaid')
    for (const p of pieces)
      p.notes.push('Mermaid: fitted to the knee — check the walking ease on the toile');
  return { pieces, waist: 2 * (g.qwF + g.qwB) };
}

/**
 * Kali skirt (G4, ADR-107): lehengas and anarkalis. `kalis` panels, each a slice of a cone, so the
 * sides are straight, the waist and hem are arcs and every seam has the same length as the centre
 * line. A centre front and a centre back kali are cut on the fold (they take up the 10 mm the
 * bodice front is wider than the back); the other N − 2 kalis are identical. The hem circumference
 * (ghera) is `hemWidthMm`, else 2.2–4 × the hip by length — never less than clears the hip.
 */
function draftKaliSkirt(
  ctx: Ctx,
  g: {
    qwF: number;
    qwB: number;
    L: number;
    backZip: boolean;
    sideZip: boolean;
    forDress: boolean;
  },
): SkirtResult {
  const { m, style, ease } = ctx;
  const N = style.kalis ?? (ctx.kids ? 8 : 12);
  const L = g.L;
  const W = 2 * (g.qwF + g.qwB);
  const kw = W / N;
  // Enough fullness at the hip (measured from the natural waist: conservative for an empire seam).
  const wh = Math.min(m.waist_to_hip, L - 40);
  const needHip = m.hip + Math.max(ease.hip, 40);
  const minG = W + (Math.max(needHip - W, 0) * L) / Math.max(1, wh);
  const auto = Math.round((m.hip * (2.2 + 1.8 * Math.min(1, L / m.waist_to_floor))) / 10) * 10;
  const asked = style.hemWidthMm ?? null;
  const G = Math.round(Math.max(asked ?? auto, minG, W + 40));
  if (asked !== null && asked < minG - 1)
    ctx.notes.push(
      `Kali skirt: the ghera was raised to ${Math.round(G)} mm so the skirt clears the hip`,
    );
  const flare = (G - W) / N; // extra hem width per panel
  const phi = flare / L; // angle every panel's sides open by
  /** Cone slice of waist width w (whole panel); `half`: the right half only (cut on the fold). */
  const panel = (w: number, half: boolean) => {
    const R1 = (L * w) / flare;
    const R2 = R1 + L;
    const at = (R: number, t: number) => P(R * Math.sin(t), R * Math.cos(t) - R1);
    const steps = 12;
    const t0 = half ? 0 : -phi / 2;
    const ts = Array.from({ length: steps + 1 }, (_, i) => t0 + ((phi / 2 - t0) * i) / steps);
    const o = new Outline(at(R1, t0));
    o.poly(
      'waist',
      ts.slice(1).map((t) => at(R1, t)),
    )
      .line('side', at(R2, phi / 2))
      .poly(
        'hem',
        [...ts]
          .reverse()
          .slice(1)
          .map((t) => at(R2, t)),
      );
    if (half) return o.close('cf');
    o.line('side_b', at(R1, t0));
    return o.close('side_b');
  };
  const pieces: DraftPiece[] = [];
  const s = (N - 2) / 4; // side kalis per quarter
  for (const front of [true, false]) {
    const half = (front ? g.qwF : g.qwB) - s * kw;
    const sh = panel(2 * half, true);
    const split = !front && g.backZip;
    pieces.push(
      piece(
        front ? 'skirt_front' : 'skirt_back',
        front ? 'Centre front kali' : 'Centre back kali',
        sh,
        {
          cutQuantity: split ? 2 : 1,
          mirrored: split,
          foldLine: split ? null : { from: P(0, 0), to: P(0, L) },
          grainline: { from: P(half * 0.4, 60), to: P(half * 0.4, L - 60) },
          markings: split
            ? [mark('zip', [P(0, 0), P(0, g.forDress ? 150 : 180)], 'invisible zip')]
            : [],
          notes: [split ? 'Cut 2 (pair); centre back seam with zip' : 'Cut 1 on the fold'],
          inputs: { length: L, waist: half, kalis: N, ghera: G },
        },
      ),
    );
  }
  const k = panel(kw, false);
  const f = (ctx.kids ? 150 : 200) / L;
  const sideOpen = g.sideZip && !g.forDress;
  pieces.push(
    piece('kali', 'Kali', k, {
      cutQuantity: N - 2,
      mirrored: true,
      grainline: { from: P(0, 60), to: P(0, L - 60) },
      markings: sideOpen
        ? [
            mark(
              'zip',
              (([p0, p1]) => [p0!, P(p0!.x + (p1!.x - p0!.x) * f, p0!.y + (p1!.y - p0!.y) * f)])(
                edgePointsOf(
                  k,
                  k.edges.find((e) => e.name === 'side')!,
                ),
              ),
              'side opening (one kali seam at the left side: placket, hooks or zip)',
            ),
          ]
        : [],
      notes: [
        `Cut ${N - 2}: with the centre front and back kalis, ${N} kalis in all`,
        'Lay the kalis head to toe to save fabric (one-way prints and pile: all the same way)',
      ],
      inputs: { length: L, waist: kw, hem: kw + flare, kalis: N, ghera: G },
    }),
  );
  ctx.notes.push(`Kali skirt: ${N} kalis, ghera ${Math.round(G)} mm`);
  if (style.canCan) pieces.push(...draftPetticoat(ctx, W, Math.round(L * 0.92), 'Can-can', 'net'));
  return { pieces, waist: W };
}

/** Two gathered tulle tiers sewn into the waist seam under a ball-gown skirt (G3). */
function draftPetticoat(
  ctx: Ctx,
  waist: number,
  L: number,
  label = 'Petticoat',
  fabric = 'tulle',
): DraftPiece[] {
  const h1 = Math.round(L * 0.45);
  const h2 = Math.round(L * 0.62);
  const w1 = Math.round(waist * 2.5);
  const w2 = Math.round(w1 * 2);
  const tier = (tpl: string, name: string, w: number, h: number, note: string) =>
    piece(tpl, name, rect(w / 2, h, ['top', 'side', 'bottom', 'side_b']), {
      cutQuantity: 2,
      fabricRole: 'tulle',
      grainline: { from: P(30, 20), to: P(30, h - 20) },
      markings: [mark('gather', [P(15, 0), P(w / 2 - 15, 0)], note)],
      notes: [`Cut 2 in ${fabric} (front and back halves); no hem needed`],
      inputs: { width: w, height: h },
    });
  void ctx;
  return [
    tier(
      'petticoat_tier_1',
      `${label} upper tier`,
      w1,
      h1,
      `gather to the waist (${Math.round(waist)} mm)`,
    ),
    tier(
      'petticoat_tier_2',
      `${label} lower tier`,
      w2,
      h2,
      `gather to the upper tier, ${Math.round(h1 * 0.75)} mm down`,
    ),
  ];
}

const polyLen = (pts: readonly P[]) =>
  pts.reduce((s, q, i) => (i ? s + Math.hypot(q.x - pts[i - 1]!.x, q.y - pts[i - 1]!.y) : 0), 0);
const edgePointsOf = (p: Pick<DraftPiece, 'outline'>, e: { from: number; to: number }) => {
  const n = p.outline.length;
  const out = [p.outline[e.from]!];
  for (let i = e.from; i !== e.to; i = (i + 1) % n) out.push(p.outline[(i + 1) % n]!);
  return out;
};
