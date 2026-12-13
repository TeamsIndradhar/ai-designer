import type { BodiceResult } from './bodice.js';
import { draftBodice } from './bodice.js';
import {
  clamp,
  type DraftPiece,
  edgeLength,
  edgePoints,
  lerp,
  mark,
  P,
  type Shape,
  segmentNames,
  shapeFromSegments,
  splitAtY,
} from './geom.js';
import type { Ctx } from './resolve.js';

/**
 * Gown details (G3, ADR-105): where the bodice meets the skirt (natural, empire, dropped, basque),
 * how the hem runs (level, high-low, train) and slits.
 */

const len = (
  p: { outline: P[]; edges: { name: string; from: number; to: number }[] },
  n: string,
) => {
  const e = p.edges.find((x) => x.name === n);
  return e ? edgeLength(p.outline, e) : 0;
};

export interface WaistedBodice {
  b: BodiceResult;
  /** Skirt length from its own top edge to the hem. */
  skirtLength: number;
  /** Basque: how far the waist dips at centre front (0 otherwise). */
  basque: number;
}

/** The dress bodice for the waist position, and the skirt length that keeps the hem in place. */
export function waistedBodice(ctx: Ctx, naturalSkirt: number): WaistedBodice {
  const pos = ctx.style.waistPosition ?? 'natural';
  const waistY = 20 + ctx.m.back_length;
  if (pos === 'dropped') {
    // To the low hip; the seam is the dress "waist" (the skirt joins it).
    const drop = Math.round(ctx.m.waist_to_hip * 0.7);
    const b = draftBodice(ctx, { kind: 'length', lengthMm: waistY + drop });
    const rename = (p: DraftPiece): DraftPiece => ({
      ...p,
      template:
        p.template === 'front'
          ? 'bodice_front'
          : p.template === 'back'
            ? 'bodice_back'
            : p.template,
      name: p.name === 'Front' ? 'Bodice front' : p.name === 'Back' ? 'Bodice back' : p.name,
      edges: p.edges.map((e) =>
        e.name === 'hem'
          ? { ...e, name: 'waist' }
          : e.name === 'hem_ext'
            ? { ...e, name: 'waist_ext' }
            : e,
      ),
      // Fisheye darts stop at the seam.
      markings: p.markings.filter((m) => m.label !== 'fisheye dart'),
    });
    const front = rename(b.front);
    const back = rename(b.back);
    const sideTpl = (t: string) =>
      t === 'front_side' ? 'bodice_side_front' : t === 'back_side' ? 'bodice_side_back' : t;
    const fs = b.frontSide
      ? { ...rename(b.frontSide), template: sideTpl(b.frontSide.template) }
      : null;
    const bs = b.backSide
      ? { ...rename(b.backSide), template: sideTpl(b.backSide.template) }
      : null;
    return {
      b: {
        ...b,
        front,
        back,
        frontSide: fs,
        backSide: bs,
        frontWaist: len(front, 'waist') + (fs ? len(fs, 'waist') : 0),
        backWaist: len(back, 'waist') + (bs ? len(bs, 'waist') : 0),
      },
      skirtLength: Math.max(120, naturalSkirt - drop),
      basque: 0,
    };
  }
  const b = draftBodice(ctx, { kind: 'waist' });
  if (pos === 'empire') {
    const yF = ctx.m.bust_depth + (ctx.kids ? 40 : 65);
    const front = cutBodice(b.front, yF);
    const frontWaistY = Math.max(...b.front.outline.map((q) => q.y));
    const backWaistY = Math.max(...b.back.outline.map((q) => q.y));
    const yB = yF - (frontWaistY - backWaistY);
    const back = cutBodice(b.back, yB);
    const fs = b.frontSide ? cutBodice(b.frontSide, yF) : null;
    const bs = b.backSide ? cutBodice(b.backSide, yB) : null;
    return {
      b: {
        ...b,
        front: front.piece,
        back: back.piece,
        frontSide: fs?.piece ?? null,
        backSide: bs?.piece ?? null,
        frontWaist: front.waist + (fs?.waist ?? 0),
        backWaist: back.waist + (bs?.waist ?? 0),
        frontHemY: yF,
      },
      skirtLength: naturalSkirt + (backWaistY - (yF - (frontWaistY - backWaistY))),
      basque: 0,
    };
  }
  if (pos === 'basque') {
    const dip = ctx.kids ? 35 : 60;
    if (b.frontSide) {
      // Princess panels: the V runs across both, measured with the waist dart closed.
      const xsOf = (p: DraftPiece) => {
        const e = p.edges.find((x) => x.name === 'waist');
        return e ? edgePoints(p.outline, e).map((q) => q.x) : [0];
      };
      const sideX = Math.max(...xsOf(b.frontSide));
      const gap = Math.max(0, Math.min(...xsOf(b.frontSide)) - Math.max(...xsOf(b.front)));
      return {
        b: {
          ...b,
          front: dipWaist(b.front, 'waist', dip, true, sideX - gap),
          frontSide: dipWaist(b.frontSide, 'waist', dip, true, sideX - gap, -gap),
        },
        skirtLength: naturalSkirt,
        basque: dip,
      };
    }
    return {
      b: { ...b, front: dipWaist(b.front, 'waist', dip, true) },
      skirtLength: naturalSkirt,
      basque: dip,
    };
  }
  return { b, skirtLength: naturalSkirt, basque: 0 };
}

/**
 * Empire line: the bodice cut across under the bust. Waist darts end at the cut with their width
 * there (they run from the waist up to the apex, so at the cut they are narrower).
 */
function cutBodice(p: DraftPiece, y: number): { piece: DraftPiece; waist: number } {
  // Darts crossing the cut (waist darts); a bust dart in the side seam stays as it is.
  const darts = p.markings.filter(
    (m) =>
      m.kind === 'dart' &&
      m.points.length === 3 &&
      m.points[0]!.y > y + 0.5 &&
      m.points[2]!.y > y + 0.5 &&
      m.points[1]!.y < y,
  );
  const { top } = splitAtY({ outline: p.outline, edges: p.edges }, y, 'waist');
  let intake = 0;
  const markings = p.markings
    .filter((m) => !darts.includes(m))
    .filter((m) => m.points.every((q) => q.y <= y + 1));
  for (const d of darts) {
    const [l1, apex, l2] = d.points as [P, P, P];
    const t = (y - apex.y) / Math.max(1, l1.y - apex.y);
    const a = lerp(apex, l1, t);
    const b = lerp(apex, l2, t);
    intake += Math.abs(b.x - a.x);
    markings.push({ ...d, points: [a, apex, b] });
  }
  const edges = top.edges.map((e) => (e.name === 'waist' ? { ...e, intakeMm: intake } : e));
  const piece: DraftPiece = {
    ...p,
    outline: top.outline,
    edges,
    markings,
    foldLine: p.foldLine
      ? { from: p.foldLine.from, to: P(p.foldLine.to.x, Math.min(p.foldLine.to.y, y)) }
      : null,
    grainline: p.grainline
      ? { from: p.grainline.from, to: P(p.grainline.to.x, Math.min(p.grainline.to.y, y - 20)) }
      : p.grainline,
    notes: [...p.notes, 'Empire line: the bodice ends under the bust'],
  };
  return { piece, waist: len(piece, 'waist') - intake };
}

/**
 * Lowers a waist edge into a V at centre front (basque): every point moves down in proportion to
 * how near the centre it is (`toCentre`: the centre is x = 0, the side is the far end).
 */
export function dipWaist(
  p: DraftPiece,
  edge: string,
  dip: number,
  bodice: boolean,
  /** Width of the whole half waist (default: this edge's width). */
  span?: number,
  /** Where this piece's x = 0 sits from the centre (a side gore centred on x = 0). */
  offset?: number,
): DraftPiece {
  const e = p.edges.find((x) => x.name === edge);
  if (!e) return p;
  const pts = edgePoints(p.outline, e);
  const xSide = span ?? Math.max(...pts.map((q) => q.x));
  const at = (x: number) => (offset === undefined ? x : offset + x);
  const yRef = bodice ? Math.max(...pts.map((q) => q.y)) : Math.min(...pts.map((q) => q.y));
  const near = (q: P) => Math.abs(q.y - yRef) < 25;
  const shift = (q: P) =>
    near(q) ? P(q.x, q.y + dip * clamp(1 - at(q.x) / Math.max(1, xSide), 0, 1)) : q;
  const onEdge = new Set<number>();
  for (let i = e.from; ; i = (i + 1) % p.outline.length) {
    onEdge.add(i);
    if (i === e.to) break;
  }
  // The button extension beyond CF (x < 0) drops with the centre.
  const outline = p.outline.map((q, i) =>
    onEdge.has(i) || (bodice && q.x < 0 && near(q)) ? shift(q) : q,
  );
  const markings = p.markings.map((m) =>
    m.kind === 'dart' ? { ...m, points: m.points.map((q) => (near(q) ? shift(q) : q)) } : m,
  );
  return {
    ...p,
    outline,
    markings,
    notes: [...p.notes, `Basque waist: dips ${dip} mm at centre front`],
  };
}

/** Where a skirt / body piece sits across its half (0 = centre, 1 = side seam). */
function across(p: DraftPiece, gored: boolean): ((x: number) => number) | null {
  const t = p.template.slice(p.template.lastIndexOf('.') + 1);
  const hem = p.edges.find((e) => e.name === 'hem');
  if (!hem) return null;
  const xs = edgePoints(p.outline, hem).map((q) => q.x);
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const w = Math.max(1, hi - lo);
  // A gored skirt's centre gore is the first third of the half; other pieces span all of it.
  const share = gored && (t === 'skirt_front' || t === 'skirt_back') ? 1 / 3 : 1;
  if (['skirt_front', 'skirt_back', 'front', 'back'].includes(t))
    return (x) => clamp((x / Math.max(1, hi)) * share, 0, 1);
  if (t === 'skirt_side_front' || t === 'skirt_side_back')
    return (x) => clamp(1 / 3 + ((x - lo) / w) * (2 / 3), 0, 1);
  return null;
}

const isFront = (p: DraftPiece) => /(^|\.)(skirt_front|skirt_side_front|front)$/.test(p.template);
const isBack = (p: DraftPiece) => /(^|\.)(skirt_back|skirt_side_back|back)$/.test(p.template);

/** Train lengths behind the hem (adults; children's half). */
const TRAIN = { none: 0, sweep: 300, court: 600, chapel: 1100 } as const;

/**
 * High-low hem and train (G3): the hem of every front / back skirt piece moves by where it sits
 * across the body, so neighbouring seams keep equal length. High-low: the front rises (most at
 * centre front), the back meets it at the side; a train lengthens the back towards centre back.
 */
export function shapeHems(ctx: Ctx, pieces: DraftPiece[], length: number): DraftPiece[] {
  const hl = ctx.style.hemLine === 'high_low';
  const train = TRAIN[ctx.style.train ?? 'none'] * (ctx.kids ? 0.5 : 1);
  if (!hl && !train) return pieces;
  // G4: kali skirts are not reshaped yet (every kali would need its own hem).
  if (pieces.some((p) => /(^|\.)kali$/.test(p.template))) {
    ctx.notes.push(
      'Kali skirt: high-low hem and train are not drafted yet — shape the hem on the toile',
    );
    return pieces;
  }
  const rise = hl ? clamp(length * 0.35, ctx.kids ? 60 : 100, ctx.kids ? 250 : 450) : 0;
  const gored = pieces.some((p) => /skirt_side_(front|back)$/.test(p.template));
  return pieces.map((p) => {
    const front = isFront(p);
    const back = isBack(p);
    const u = (front || back) && across(p, gored);
    if (!u) return p;
    // Smooth profiles, level at the centre and at the side seam (no point at CF / CB).
    const c2 = (s: number) => Math.cos((Math.PI / 2) * s) ** 2;
    const move = (x: number) => {
      const s = u(x);
      if (front) return -rise * (0.5 + 0.5 * c2(s));
      return -rise * 0.5 * (1 - c2(s)) + train * c2(s);
    };
    const sh = reshapeEdge({ outline: p.outline, edges: p.edges }, 'hem', 24, (q) =>
      P(q.x, q.y + move(q.x)),
    );
    const notes = [...p.notes];
    if (hl && front) notes.push(`High-low hem: ${Math.round(rise)} mm shorter at centre front`);
    if (train && back)
      notes.push(
        `${ctx.style.train} train: ${Math.round(train)} mm longer at centre back; add a bustle loop`,
      );
    return { ...p, outline: sh.outline, edges: sh.edges, notes };
  });
}

/**
 * Resamples a named edge to `n` segments and moves its points with `fn` (the ends move too, so
 * the neighbouring edges follow).
 */
export function reshapeEdge(shape: Shape, name: string, n: number, fn: (q: P) => P): Shape {
  const e = shape.edges.find((x) => x.name === name);
  if (!e) return shape;
  const names = segmentNames(shape);
  const N = shape.outline.length;
  const intake: Record<string, number> = {};
  for (const x of shape.edges) intake[x.name] = (intake[x.name] ?? 0) + x.intakeMm;
  const pts = edgePoints(shape.outline, e);
  // Resample by arc length.
  const total = pts.reduce(
    (s, q, i) => (i ? s + Math.hypot(q.x - pts[i - 1]!.x, q.y - pts[i - 1]!.y) : 0),
    0,
  );
  const samples: P[] = [];
  for (let k = 0; k <= n; k++) {
    let d = (total * k) / n;
    for (let i = 1; i < pts.length; i++) {
      const sl = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
      if (d <= sl || i === pts.length - 1) {
        samples.push(lerp(pts[i - 1]!, pts[i]!, sl > 0 ? Math.min(1, d / sl) : 0));
        break;
      }
      d -= sl;
    }
  }
  // Rotate so the edge starts at index 0, then replace its run.
  const segs = (e.to - e.from + N) % N || N;
  const outPts: P[] = samples.slice(0, -1).map(fn);
  const outNames: string[] = outPts.map(() => name);
  for (let k = segs; k < N; k++) {
    const i = (e.from + k) % N;
    outPts.push(k === segs ? fn(shape.outline[i]!) : shape.outline[i]!);
    outNames.push(names[i]!);
  }
  return shapeFromSegments(outPts, outNames, intake);
}

/** Slit marks (G3): side seam, front (in the gore seam or off-centre) or centre back. */
export function slitMarks(
  ctx: Ctx,
  pieces: DraftPiece[],
  length: number,
  defaultHeight?: number,
): DraftPiece[] {
  const kind = ctx.style.slit ?? 'none';
  if (kind === 'none') return pieces;
  const h =
    ctx.style.slitHeightMm ??
    defaultHeight ??
    clamp(length * 0.4, ctx.kids ? 80 : 120, ctx.kids ? 350 : 700);
  const tpl = (p: DraftPiece) => p.template.slice(p.template.lastIndexOf('.') + 1);
  // G4: a one-piece body (kurta, shift dress): side slits in both side seams, front and back.
  const body = !pieces.some((p) => tpl(p).startsWith('skirt_'));
  const label = `${kind} slit${body && kind === 'side' ? 's, both sides' : ''} (open ${Math.round(h)} mm above the hem; faced)${kind === 'front' ? ' — left front only' : ''}`;
  const gored = pieces.some((p) => p.template.endsWith('skirt_side_front'));
  const target = body
    ? kind === 'back'
      ? 'back'
      : 'front'
    : kind === 'side'
      ? gored
        ? 'skirt_side_front'
        : 'skirt_front'
      : kind === 'front'
        ? 'skirt_front'
        : 'skirt_back';
  let done = false;
  const out = pieces.map((p) => {
    const both = body && kind === 'side' && tpl(p) === 'back';
    if ((done && !both) || (tpl(p) !== target && !both)) return p;
    const hem = p.edges.find((e) => e.name === 'hem');
    if (!hem) return p;
    const hp = edgePoints(p.outline, hem);
    let line: P[];
    if (kind === 'side' || (kind === 'front' && gored)) {
      // Up the seam from its hem end.
      const seam = p.edges.find((e) => e.name === 'side');
      if (!seam) return p;
      const sp = edgePoints(p.outline, seam).reverse();
      line = [sp[0]!];
      let left = h;
      for (let i = 1; i < sp.length && left > 0; i++) {
        const sl = Math.hypot(sp[i]!.x - sp[i - 1]!.x, sp[i]!.y - sp[i - 1]!.y);
        line.push(sl <= left ? sp[i]! : lerp(sp[i - 1]!, sp[i]!, left / sl));
        left -= sl;
      }
    } else {
      // Off-centre at the front (a thigh slit), at centre back behind.
      const xs = hp.map((q) => q.x);
      const x = kind === 'front' ? Math.max(...xs) * 0.45 : 0;
      const y = hp.reduce((m, q) => (Math.abs(q.x - x) < Math.abs(m.x - x) ? q : m)).y;
      line = [P(x, y), P(x, y - h)];
    }
    done = true;
    return {
      ...p,
      markings: [...p.markings, mark('line', line, label)],
      notes: [
        ...p.notes,
        kind === 'back' && p.foldLine
          ? 'Back slit: cut centre back as a seam (not on the fold) and face the slit'
          : 'Slit: add a 40 mm facing along both edges of the opening',
      ],
    };
  });
  return out;
}
