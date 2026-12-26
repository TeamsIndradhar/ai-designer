import {
  createComponentId,
  createPatternPieceId,
  type PatternPiece,
  patternPieceSchema,
  type RecipeAnchor,
  type RecipeStep,
} from '@ai-designer/garment-model';

import type { Pt } from '../cad/bezier.js';
import {
  addExtension,
  dartsOf,
  moveDart,
  pivotFor,
  spreadFrom,
  unfoldPiece,
} from '../cad/construct.js';
import { joinPieces, nodesFromPolyline, reshapePiece, splitPiece } from '../cad/ops.js';
import { attachPath } from '../cad/path.js';

import { type DraftPiece, edgePoints, mark, Outline, P, piece, quadPts, rect } from './geom.js';
import type { Ctx } from './resolve.js';

/**
 * Style recipes (G5, ADR-109): the garment's `style.recipe` steps applied to its drafted pieces,
 * in order, with the editor's construction code (ADR-068/070). Every point is an anchor resolved on
 * the piece as drafted for this size, so the recipe replays on every redraft, size and grading. A
 * step that cannot be applied is skipped with a note; the others still apply.
 */

interface PartLike {
  pieces: DraftPiece[];
}

const toPiece = (d: DraftPiece): PatternPiece =>
  attachPath(
    patternPieceSchema.parse({
      pieceId: createPatternPieceId(),
      componentId: createComponentId(),
      name: d.name,
      outline: d.outline,
      grainline: d.grainline,
      foldLine: d.foldLine,
      notches: d.notches,
      cutQuantity: d.cutQuantity,
      mirrored: d.mirrored,
      fabricRole: d.fabricRole,
      source: 'generated',
      status: 'provisional',
      notes: d.notes.slice(0, 20),
      edges: d.edges,
      markings: d.markings,
    }),
  );

const fromPiece = (
  p: PatternPiece,
  like: DraftPiece,
  extra: Partial<DraftPiece> = {},
): DraftPiece => ({
  ...like,
  name: p.name,
  outline: p.outline.map((q) => P(q.x, q.y)),
  edges: (p.edges ?? []).map((e) => ({ ...e })),
  markings: p.markings ?? [],
  grainline: p.grainline,
  foldLine: p.foldLine,
  notches: p.notches,
  cutQuantity: p.cutQuantity,
  mirrored: p.mirrored,
  ...extra,
});

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function along(pts: readonly Pt[], f: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  let left = total * Math.min(1, Math.max(0, f));
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1]!, pts[i]!);
    if (left <= d) {
      const t = d ? left / d : 0;
      return P(
        pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
        pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
      );
    }
    left -= d;
  }
  return pts[pts.length - 1]!;
}

/**
 * A seam in the anchor direction: a mostly vertical seam from its top end, a mostly horizontal one
 * from its end nearest the centre line (so `at` does not depend on the drafting order).
 */
export function oriented(pts: readonly Pt[]): Pt[] {
  const a = pts[0]!;
  const z = pts[pts.length - 1]!;
  const vertical = Math.abs(z.y - a.y) >= Math.abs(z.x - a.x);
  const flip = vertical ? z.y < a.y : Math.abs(z.x) < Math.abs(a.x);
  return flip ? [...pts].reverse() : [...pts];
}

/**
 * A seam's points; on an unfolded piece the seam and its mirrored half (`hem` + `hem_mirror`) are
 * one seam when they meet.
 */
export function seamRun(d: Pick<DraftPiece, 'outline' | 'edges'>, name: string): Pt[] | null {
  const e = d.edges.find((x) => x.name === name);
  if (!e) return null;
  const main = edgePoints(d.outline, e);
  const m = d.edges.find((x) => x.name === `${name}_mirror`);
  if (!m) return main;
  const mirror = edgePoints(d.outline, m);
  const a0 = main[0]!;
  const a1 = main[main.length - 1]!;
  const b0 = mirror[0]!;
  const b1 = mirror[mirror.length - 1]!;
  if (dist(a1, b0) < 1) return [...main, ...mirror.slice(1)];
  if (dist(b1, a0) < 1) return [...mirror, ...main.slice(1)];
  return main;
}

/** Where a polyline crosses x (first crossing, not at an end), or null. */
function atX(pts: readonly Pt[], x: number): Pt | null {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if ((a.x - x) * (b.x - x) < 0) {
      const t = (x - a.x) / (b.x - a.x);
      return P(x, a.y + (b.y - a.y) * t);
    }
  }
  return null;
}

/** The point of a polyline at height y (first crossing), or null. */
function atY(pts: readonly Pt[], y: number): Pt | null {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) {
      const t = (y - a.y) / (b.y - a.y);
      return P(a.x + (b.x - a.x) * t, y);
    }
  }
  return null;
}

/** Resolves an anchor on a drafted piece (piece coordinates), or explains why it cannot. */
export function resolveAnchor(ctx: Ctx, d: DraftPiece, a: RecipeAnchor): Pt | string {
  const edge = (name: string) => seamRun(d, name);
  const ends = (name: string) => {
    const pts = edge(name);
    return pts ? ([pts[0]!, pts[pts.length - 1]!] as const) : null;
  };
  const byAbsX = (pts: readonly Pt[], far: boolean) =>
    pts.reduce((m, q) =>
      (far ? Math.abs(q.x) > Math.abs(m.x) : Math.abs(q.x) < Math.abs(m.x)) ? q : m,
    );
  // Bodies (a neck or shoulder) start at the neck; skirts and legs at the waist.
  const upper = !!edge('shoulder') || !!edge('neck');
  const waistY = upper ? 20 + ctx.m.back_length : 0;
  const hipY = waistY + ctx.m.waist_to_hip;
  let p: Pt | null = null;
  if ('seam' in a) {
    const pts = edge(a.seam);
    if (!pts) return `no seam "${a.seam}"`;
    p = along(oriented(pts), a.at);
  } else {
    switch (a.landmark) {
      case 'cf_neck': {
        const n = edge('neck');
        p = n ? (atX(n, 0) ?? byAbsX(n, false)) : null;
        break;
      }
      case 'hps': {
        const s = ends('shoulder');
        const n = ends('neck');
        p = s ? byAbsX(s, false) : n ? byAbsX(n, true) : null;
        break;
      }
      case 'shoulder_point': {
        const s = ends('shoulder');
        p = s ? byAbsX(s, true) : null;
        break;
      }
      case 'underarm': {
        const s = ends('armhole');
        p = s ? (s[0].y > s[1].y ? s[0] : s[1]) : null;
        break;
      }
      case 'side_waist':
      case 'side_hip': {
        const y = a.landmark === 'side_waist' ? waistY : hipY;
        const w = edge('waist');
        const side = edge('side') ?? edge('outseam');
        p =
          a.landmark === 'side_waist' && w && !upper
            ? byAbsX(w, true)
            : side
              ? atY(side, y)
              : a.landmark === 'side_waist' && w
                ? byAbsX(w, true)
                : null;
        break;
      }
      case 'cf_waist': {
        const w = edge('waist');
        const cf = edge('cf') ?? edge('cb') ?? edge('front_edge');
        p = w ? (atX(w, 0) ?? byAbsX(w, false)) : cf ? atY(cf, waistY) : null;
        break;
      }
      case 'cf_hem':
      case 'side_hem': {
        const h = edge('hem');
        // (A whole piece's hem crosses the centre line: the centre is there, not at an end.)
        p = h
          ? a.landmark === 'cf_hem'
            ? (atX(h, 0) ?? byAbsX(h, false))
            : byAbsX(h, true)
          : null;
        break;
      }
      case 'bust_point':
        p = upper && ctx.women ? P(ctx.m.bust_span / 2, ctx.m.bust_depth) : null;
        break;
    }
    if (!p) return `no ${a.landmark.replaceAll('_', ' ')} on this piece`;
  }
  return a.offset ? P(p.x + a.offset.x, p.y + a.offset.y) : p;
}

/**
 * After a split both parts carry the cut seam's full intake (darts, gathers): a dart's intake goes
 * to the part holding the dart, other intake is shared by the length each part keeps.
 */
function shareIntake(kept: PatternPiece, added: PatternPiece, d: DraftPiece) {
  for (const orig of d.edges) {
    if (!orig.intakeMm) continue;
    const parts = [kept, added]
      .map((p) => ({ p, e: (p.edges ?? []).find((x) => x.name === orig.name) }))
      .filter((x): x is { p: PatternPiece; e: NonNullable<typeof x.e> } => !!x.e);
    if (parts.length < 2) continue;
    const pts = (p: PatternPiece, e: { from: number; to: number }) => edgePoints(p.outline, e);
    const near = (p: PatternPiece, e: { from: number; to: number }) => {
      const run = pts(p, e);
      return (p.markings ?? [])
        .filter((m) => m.kind === 'dart' && m.points.length === 3)
        .reduce((t, m) => {
          const a = m.points[0]!;
          const b = m.points[2]!;
          const mid = P((a.x + b.x) / 2, (a.y + b.y) / 2);
          const on =
            run.some((q) => dist(q, mid) < 4) ||
            run.some((q, i) => i > 0 && segDist(mid, run[i - 1]!, q) < 3);
          return on ? t + dist(a, b) : t;
        }, 0);
    };
    const dartIn = parts.map((x) => near(x.p, x.e));
    const dartTotal = dartIn.reduce((a, b) => a + b, 0);
    const rest = Math.max(0, orig.intakeMm - dartTotal);
    const lens = parts.map((x) => {
      const r = pts(x.p, x.e);
      return r.reduce((t, q, i) => (i ? t + dist(r[i - 1]!, q) : 0), 0);
    });
    const L = lens.reduce((a, b) => a + b, 0) || 1;
    parts.forEach((x, i) => {
      x.e.intakeMm = Math.round((dartIn[i]! + (rest * lens[i]!) / L) * 100) / 100;
    });
  }
}

/** A smooth curve through the points (Catmull-Rom, 12 samples a span). */
function smoothThrough(pts: readonly Pt[]): Pt[] {
  if (pts.length < 3) return [...pts];
  const out: Pt[] = [pts[0]!];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push(P(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)));
    }
  }
  return out;
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const LABEL: Record<RecipeStep['op'], string> = {
  style_line: 'style line',
  move_dart: 'dart move',
  add_fullness: 'fullness',
  unfold: 'unfold',
  reshape: 'reshape',
  extension: 'extension',
  add_panel: 'panel',
  join: 'join',
};

/** Panel kinds as numbers in the panel piece's inputs (the flats draw them by kind). */
export const PANEL_KINDS = ['ruffle', 'cascade', 'godet'] as const;

/** The line between two anchors: along the seam when both are on the same seam, else straight. */
function lineBetween(d: DraftPiece, a: RecipeAnchor, A: Pt, B: Pt): Pt[] {
  void a;
  for (const e of d.edges) {
    const run = seamRun(d, e.name);
    if (!run) continue;
    const near = (q: Pt) => run.some((x, i) => i > 0 && segDist(q, run[i - 1]!, x) < 0.8);
    if (!near(A) || !near(B)) continue;
    // Arc positions of A and B along the run; keep the stretch between them.
    const pos = (q: Pt) => {
      let best = 0;
      let bd = Infinity;
      let acc = 0;
      for (let i = 1; i < run.length; i++) {
        const dd = segDist(q, run[i - 1]!, run[i]!);
        if (dd < bd) {
          bd = dd;
          best = acc + dist(run[i - 1]!, q);
        }
        acc += dist(run[i - 1]!, run[i]!);
      }
      return best;
    };
    const [s0, s1] = [pos(A), pos(B)];
    const lo = Math.min(s0, s1);
    const hi = Math.max(s0, s1);
    const out: Pt[] = [];
    let acc = 0;
    for (let i = 0; i < run.length; i++) {
      if (i) acc += dist(run[i - 1]!, run[i]!);
      if (acc > lo && acc < hi) out.push(run[i]!);
    }
    const pts = [s0 <= s1 ? A : B, ...out, s0 <= s1 ? B : A];
    return s0 <= s1 ? pts : pts.reverse();
  }
  return [A, B];
}

const polyLen = (pts: readonly Pt[]) =>
  pts.reduce((t, q, i) => (i ? t + dist(pts[i - 1]!, q) : 0), 0);

/** The panel piece of an `add_panel` step (own coordinates). */
function panelPiece(
  step: Extract<RecipeStep, { op: 'add_panel' }>,
  template: string,
  L: number,
  pair: boolean,
  base: string,
): DraftPiece {
  const cut = pair ? 2 : 1;
  const inputs = {
    panel: PANEL_KINDS.indexOf(step.kind),
    length: Math.round(L),
    depth: step.depthMm,
  };
  if (step.kind === 'ruffle') {
    const w = Math.round(L * step.gather);
    return piece(
      template,
      step.name ?? 'Ruffle',
      rect(w, step.depthMm, ['seam', 'end', 'edge', 'end_b']),
      {
        cutQuantity: cut,
        grainline: { from: P(20, step.depthMm / 2), to: P(w - 20, step.depthMm / 2) },
        markings: [mark('gather', [P(15, 0), P(w - 15, 0)], `gather to ${Math.round(L)} mm`)],
        notes: [
          `Cut ${cut}; gathered and sewn along the ${step.kind} line on ${base}; edge hemmed`,
        ],
        inputs: { ...inputs, gather: step.gather },
      },
    );
  }
  if (step.kind === 'cascade') {
    // A spiral flounce: the inner edge (sewn) is the line; the width narrows to 30 % at its end.
    const turn = Math.PI * 1.5;
    const r0 = L / turn;
    const n = 36;
    const inner: Pt[] = [];
    const outer: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (turn * i) / n;
      const w = step.depthMm * (1 - 0.7 * (i / n));
      inner.push(P(r0 * Math.sin(t), -r0 * Math.cos(t)));
      outer.push(P((r0 + w) * Math.sin(t), -(r0 + w) * Math.cos(t)));
    }
    const o = new Outline(inner[0]!);
    o.poly('seam', inner.slice(1))
      .line('end', outer[n]!)
      .poly('edge', [...outer].reverse().slice(1));
    const sh = o.close('end_b');
    return piece(template, step.name ?? 'Cascade', sh, {
      cutQuantity: cut,
      grainline: { from: P(0, -r0 - step.depthMm * 0.5), to: P(0, -r0 - step.depthMm * 0.5 + 60) },
      notes: [
        `Cut ${cut}; inner edge sewn along the cascade line on ${base} (no gathers); edge rolled`,
      ],
      inputs,
    });
  }
  // Godet: a wedge as long as the slit, as wide at the hem as asked.
  const R = L;
  const phi = Math.min(Math.PI * 0.9, step.depthMm / Math.max(1, R));
  const n = 16;
  const arc: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = -phi / 2 + (phi * i) / n;
    arc.push(P(R * Math.sin(t), R * Math.cos(t)));
  }
  const o = new Outline(P(0, 0));
  o.line('side_b', arc[0]!).poly('hem', arc.slice(1));
  const sh = o.close('side');
  return piece(template, step.name ?? 'Godet', sh, {
    cutQuantity: cut,
    grainline: { from: P(0, 20), to: P(0, R - 20) },
    notes: [`Cut ${cut}; set into the godet slit on ${base}, point at the top of the slit`],
    inputs,
  });
}

/** Applies a garment's recipe to its drafted parts (in place). */
export function applyRecipe(ctx: Ctx, parts: PartLike[]): void {
  const steps = ctx.style.recipe ?? [];
  steps.forEach((step, i) => {
    const where = parts.find((pt) => pt.pieces.some((p) => p.template === step.piece));
    const d = where?.pieces.find((p) => p.template === step.piece);
    const fail = (why: string) =>
      ctx.notes.push(
        `Recipe step ${i + 1} (${LABEL[step.op]} on ${d?.name ?? step.piece}) was not applied: ${why}`,
      );
    if (!where || !d) return fail('the garment has no such piece');
    const at = (a: RecipeAnchor) => resolveAnchor(ctx, d, a);
    const pc = toPiece(d);
    const replace = (next: DraftPiece[]) => {
      const k = where.pieces.indexOf(d);
      where.pieces.splice(k, 1, ...next);
    };
    const tag = (p: DraftPiece): DraftPiece =>
      step.status === 'proposed'
        ? { ...p, notes: [...p.notes, `AI proposed: ${step.note ?? LABEL[step.op]} — check`] }
        : p;
    try {
      switch (step.op) {
        case 'style_line': {
          const a = at(step.from);
          const b = at(step.to);
          const v = step.via ? at(step.via) : null;
          for (const x of [a, b, v]) if (typeof x === 'string') return fail(x);
          const A = a as Pt;
          const B = b as Pt;
          const pts = v
            ? quadPts(
                A,
                P(2 * (v as Pt).x - (A.x + B.x) / 2, 2 * (v as Pt).y - (A.y + B.y) / 2),
                B,
                12,
              )
            : [A, B];
          const r = splitPiece(pc, nodesFromPolyline(pts, 0.3), {
            seamName: `style_${step.id}`,
            newPieceId: createPatternPieceId(),
            ...(step.name ? { newName: step.name } : {}),
          });
          if (!r) return fail('the line does not cross the piece from seam to seam');
          shareIntake(r.kept, r.added, d);
          // A part off the fold of a piece cut on the fold is cut as a pair.
          for (const x of [r.kept, r.added])
            if (d.foldLine && !x.foldLine) {
              x.cutQuantity = Math.min(48, 2 * d.cutQuantity);
              x.mirrored = true;
            }
          replace([
            tag(fromPiece(r.kept, d)),
            tag(
              fromPiece(r.added, d, {
                template: `${d.template}~${step.id}`,
                partOf: d.partOf ?? d.template,
                notes: [
                  `Style line (${step.note ?? 'recipe'}): joins ${d.name} along style_${step.id}`,
                ],
              }),
            ),
          ]);
          return;
        }
        case 'move_dart': {
          const darts = dartsOf(pc);
          const k =
            typeof step.dart === 'number'
              ? step.dart
              : darts.findIndex((x) =>
                  (x.label ?? '').toLowerCase().includes(String(step.dart).toLowerCase()),
                );
          const dart = darts[k];
          if (!dart) return fail('no such dart');
          const t = at(step.to);
          if (typeof t === 'string') return fail(t);
          const r = moveDart(pc, k, t, step.fraction);
          if (!r) return fail('the dart cannot be moved there');
          replace([tag(fromPiece(r, d))]);
          return;
        }
        case 'add_fullness': {
          const e = d.edges.find((x) => x.name === step.seam);
          if (!e) return fail(`no seam "${step.seam}" to spread`);
          // Slashes at even fractions of the seam as drafted, spread from the outer one inwards:
          // a spread turns only what lies beyond its slash, so the next slash is where it was.
          const seamPts = edgePoints(d.outline, e);
          const centre = d.foldLine
            ? [d.foldLine.from, d.foldLine.to]
            : edgePoints(
                d.outline,
                d.edges.find((x) => /^(cf|cb|centre_front|centre_back)$/.test(x.name)) ?? e,
              );
          const off = (q: Pt) => Math.min(...centre.map((c) => Math.abs(q.x - c.x)));
          const at = Array.from({ length: step.slashes }, (_, k) =>
            along(seamPts, (k + 0.5) / step.slashes),
          ).sort((a, b) => off(b) - off(a));
          let cur: PatternPiece | null = pc;
          for (const q of at) {
            const pivot: Pt | null = cur ? pivotFor(cur, q) : null;
            cur = cur && pivot ? spreadFrom(cur, q, pivot, step.amountMm / step.slashes) : null;
          }
          if (!cur) return fail('the seam cannot be spread there');
          replace([tag(fromPiece(cur, d))]);
          return;
        }
        case 'unfold': {
          if (!d.foldLine) return; // already whole
          const r = unfoldPiece(pc);
          if (!r) return fail('the piece has no fold to open');
          replace([tag(fromPiece(r, d, { foldLine: null, cutQuantity: 1, mirrored: false }))]);
          return;
        }
        case 'reshape': {
          const pts = seamRun(d, step.seam);
          if (!pts) return fail(`no seam "${step.seam}"`);
          const mids: Pt[] = [];
          for (const x of step.through) {
            const q = at(x);
            if (typeof q === 'string') return fail(q);
            mids.push(q);
          }
          const line = smoothThrough([pts[0]!, ...mids, pts[pts.length - 1]!]);
          const r = reshapePiece(pc, nodesFromPolyline(line, 0.3));
          if (!r) return fail('the new line does not fit the piece');
          replace([tag(fromPiece(r.piece, d))]);
          return;
        }
        case 'add_panel': {
          const a = at(step.from);
          const b = at(step.to);
          if (typeof a === 'string') return fail(a);
          if (typeof b === 'string') return fail(b);
          const line = lineBetween(d, step.from, a, b);
          const L = polyLen(line);
          if (L < 20) return fail('the line is too short');
          const tplP = `${d.template}~${step.id}`;
          const pair = !!d.foldLine || d.mirrored;
          const label =
            step.kind === 'godet' ? `godet slit [${step.id}]` : `${step.kind} line [${step.id}]`;
          const based: DraftPiece = { ...d, markings: [...d.markings, mark('line', line, label)] };
          where.pieces.splice(
            where.pieces.indexOf(d),
            1,
            tag(based),
            tag(panelPiece(step, tplP, L, pair, d.name)),
          );
          return;
        }
        case 'join': {
          const other = parts.flatMap((x) => x.pieces).find((x) => x.template === step.with);
          if (!other) return fail(`no piece "${step.with}" to join`);
          const r = joinPieces(pc, toPiece(other), step.seam, step.withSeam);
          if (!r) return fail('the two seams cannot be joined');
          for (const x of parts) {
            const k = x.pieces.indexOf(other);
            if (k >= 0) x.pieces.splice(k, 1);
          }
          replace([tag(fromPiece(r.piece, d, { template: d.template }))]);
          if (Math.abs(r.lengthDiffMm) > 3)
            ctx.notes.push(
              `Recipe step ${i + 1}: the joined seams differ by ${Math.round(r.lengthDiffMm)} mm — ease them`,
            );
          return;
        }
        case 'extension': {
          const r = addExtension(pc, step.seam, step.kind, step.widthMm);
          if (!r) return fail(`"${step.seam}" is not a straight edge`);
          replace([tag(fromPiece(r, d))]);
          return;
        }
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : 'geometry error');
    }
  });
}
