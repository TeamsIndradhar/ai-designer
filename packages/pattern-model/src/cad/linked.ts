import type { Markup, PatternPiece, Trim } from '@ai-designer/garment-model';

import { baseTemplate, recipeOf } from '../flat/recipes.js';

import { areaEdit } from './markup.js';
import {
  fitLength,
  linkedPieces,
  mapAcross,
  matchSeamLength,
  seamPoints,
  type SeamPair,
  seamPairs,
  templateOf,
} from './seams.js';

/**
 * Pairs, symmetry and relativity (ADR-086). Garments come in pairs and mirror images: one sleeve
 * pattern makes both sleeves, the back is cut on the fold, the front and the back share a side
 * seam, the cuff goes round the sleeve hem. This is what the editor needs to treat a change as a
 * change to all of them: what a piece stands for, splitting a pair when one side must differ, the
 * same change on the matching piece, and which joined pieces must follow a change. Pure.
 */

type Pt = { x: number; y: number };
type Piece = PatternPiece;

export type PairKind = 'pair' | 'fold' | 'side' | 'single';

export interface PairInfo {
  kind: PairKind;
  /** "Both sleeves — one pattern, cut as a mirrored pair" */
  label: string;
  /** The pair can be split into a left and a right piece. */
  canSplit: boolean;
}

/**
 * Pairs the flat can draw as two different sides: sleeves and the body pieces it places seam to
 * seam (shirt fronts, side panels, yokes…) — not legs, pockets or small parts.
 */
const splittable = (t: string | null) => {
  if (!t) return false;
  const base = baseTemplate(t);
  if (base === 'sleeve') return true;
  return recipeOf(base).role === 'body' && !base.startsWith('trouser') && !base.startsWith('bib');
};

const plural = (name: string) => {
  const n = name.toLowerCase();
  return n.endsWith('s') ? n : `${n}s`;
};

/** What one pattern piece stands for in the garment. */
export function pairInfo(piece: Piece): PairInfo {
  if (piece.side)
    return {
      kind: 'side',
      label: `The ${piece.side} ${piece.name.toLowerCase().replace(/^(left|right) /, '')} only`,
      canSplit: false,
    };
  if (piece.cutQuantity >= 2 && piece.cutQuantity % 2 === 0 && (piece.mirrored || !piece.foldLine))
    return {
      kind: 'pair',
      label: `Both ${plural(piece.name)} — one pattern, cut ${piece.mirrored ? 'as a mirrored pair' : `${piece.cutQuantity} times`}`,
      canSplit: splittable(templateOf(piece)) && piece.mirrored,
    };
  if (piece.foldLine)
    return {
      kind: 'fold',
      label: `Both sides of the ${piece.name.toLowerCase()} — cut on the fold, always symmetric`,
      canSplit: false,
    };
  return { kind: 'single', label: `The ${piece.name.toLowerCase()}`, canSplit: false };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A mirrored pair split into the wearer's left and right piece, so one side can change alone.
 * The left keeps the piece's id (marks and history stay with it); the right is the same pattern,
 * cut face down. Trims on the pair are copied to the right piece.
 */
export function splitPair(
  piece: Piece,
  rightId: string,
  trims: readonly Trim[] = [],
  newTrimId: () => string = () => `tr_${Math.random().toString(36).slice(2, 14)}`,
): { left: Piece; right: Piece; trims: Trim[] } {
  const half = Math.max(1, Math.floor(piece.cutQuantity / 2));
  const base = piece.name.replace(/^(left|right) /i, '');
  const left: Piece = {
    ...piece,
    name: `Left ${base.toLowerCase()}`,
    cutQuantity: half,
    mirrored: false,
    side: 'left',
  };
  const right: Piece = {
    ...piece,
    pieceId: rightId,
    name: `Right ${base.toLowerCase()}`,
    cutQuantity: half,
    mirrored: false,
    side: 'right',
    notes: [...piece.notes, 'Cut face down — the mirror image of the left.'],
  };
  delete (right as { canvas?: unknown }).canvas;
  const copies = trims
    .filter((t) => t.pieceId === piece.pieceId)
    .map((t) => ({ ...t, id: newTrimId(), pieceId: rightId }));
  return {
    left: { ...left, name: cap(left.name) },
    right: { ...right, name: cap(right.name) },
    trims: [...trims, ...copies],
  };
}

/**
 * Pieces that usually take the same change: the matching front / back piece and, for a split
 * sleeve, the other side.
 */
export function partnersOf(pieces: readonly Piece[], piece: Piece): Piece[] {
  const out = linkedPieces(pieces, piece.pieceId);
  if (piece.side) {
    const t = templateOf(piece);
    out.push(
      ...pieces.filter(
        (p) =>
          p.pieceId !== piece.pieceId && templateOf(p) === t && p.side && p.side !== piece.side,
      ),
    );
  }
  return out;
}

/** An area drawn on one piece, moved onto another (same place, mirrored when they face apart). */
export function areaAcross(from: Piece, to: Piece, area: readonly Pt[]): Pt[] {
  // The other side of a split pair is the same pattern: same place, no mirroring.
  if (from.side && to.side && templateOf(from) === templateOf(to))
    return area.map((p) => ({ ...p }));
  return area.map((p) => mapAcross(from, to, p));
}

/** The same area edit on other pieces; pieces where it does not work are skipped. */
export function areaEditOn(
  from: Piece,
  targets: readonly Piece[],
  area: readonly Pt[],
  mode: 'remove' | 'add',
): { done: Piece[]; skipped: Piece[] } {
  const done: Piece[] = [];
  const skipped: Piece[] = [];
  for (const t of targets) {
    const r = areaEdit(t, areaAcross(from, t, area), mode);
    if (r.ok) done.push(r.piece);
    else skipped.push(t);
  }
  return { done, skipped };
}

export interface FollowUp {
  pair: SeamPair;
  /** The joined piece that should follow, and the seam length it should get. */
  piece: Piece;
  edge: string;
  targetMm: number;
  /** "Cuff: top 23.0 → 27.4 cm" */
  label: string;
  /**
   * The changed seam is no longer straight (a V or curved hem): the band is reshaped along it
   * instead of only getting its length (`shapeBandToSeam`). The seam as it is now (piece mm).
   */
  shapeAlong?: Pt[];
}

/** How far a seam bends away from its chord (mm). */
function bend(pts: readonly Pt[]): number {
  if (pts.length < 3) return 0;
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return Math.max(
    ...pts.map((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L),
  );
}

const BANDS = new Set(['cuff', 'sleeve_band']);

/**
 * A cuff or band shaped along a seam that is no longer straight (ADR-086): its top edge follows the
 * seam, its bottom runs parallel at the band's finished height. A shaped band cannot be cut on the
 * fold, so it is cut twice as often — outer and facing.
 */
export function shapeBandToSeam(band: Piece, seam: readonly Pt[]): Piece {
  const ys = band.outline.map((q) => q.y);
  const full = Math.max(...ys) - Math.min(...ys);
  const f = band.foldLine;
  const height = f && Math.abs(f.from.y - f.to.y) < 1 ? full / 2 : full;
  const a = seam[0]!;
  const top = seam.map((p) => ({ x: p.x - a.x, y: p.y - a.y }));
  // Offset to one side of the seam: away from the sleeve (towards larger y on average).
  const n = top.length;
  const off = top.map((p, i) => {
    const q0 = top[Math.max(0, i - 1)]!;
    const q1 = top[Math.min(n - 1, i + 1)]!;
    const tx = q1.x - q0.x;
    const ty = q1.y - q0.y;
    const L = Math.hypot(tx, ty) || 1;
    return { nx: -ty / L, ny: tx / L, p };
  });
  const sign = off.reduce((s, o) => s + o.ny, 0) >= 0 ? 1 : -1;
  const bottom = off.map((o) => ({
    x: Math.round((o.p.x + o.nx * height * sign) * 10) / 10,
    y: Math.round((o.p.y + o.ny * height * sign) * 10) / 10,
  }));
  const outline = [
    ...top.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
    ...bottom.reverse(),
  ];
  const shaped: Piece = {
    ...band,
    outline,
    foldLine: null,
    cutQuantity: Math.min(12, band.foldLine ? band.cutQuantity * 2 : band.cutQuantity),
    edges: [
      { name: 'top', from: 0, to: n - 1, intakeMm: 0 },
      { name: 'end', from: n - 1, to: n, intakeMm: 0 },
      { name: 'bottom', from: n, to: 2 * n - 1, intakeMm: 0 },
      { name: 'end_b', from: 2 * n - 1, to: 0, intakeMm: 0 },
    ],
    notes: [
      ...band.notes.filter((x) => !/fold/i.test(x)),
      'Shaped to the hem: cut outer and facing, no fold.',
    ],
    source: 'user',
  };
  delete (shaped as { path?: unknown }).path;
  return shaped;
}

/**
 * Relativity: after pieces changed, the joined seams whose relation changed (no longer fitting, or
 * moved by 2 mm or more) and how the other piece should follow, keeping the relation it had.
 */
export function followUps(
  before: readonly Piece[],
  after: readonly Piece[],
  changed: ReadonlySet<string>,
): FollowUp[] {
  const was = new Map(seamPairs(before).map((p) => [p.id, p]));
  const out: FollowUp[] = [];
  for (const pair of seamPairs(after)) {
    const old = was.get(pair.id);
    const moved = old ? Math.abs(old.difference - pair.difference) : 0;
    // Broken now, or still within tolerance but the relation moved (a band no longer equal to
    // the hem it goes round): either way the joined piece should follow.
    if (pair.status === 'ok' ? moved < 2 : old && old.status !== 'ok' && moved < 1) continue;
    const aChanged = pair.a.some((r) => changed.has(r.pieceId));
    const bChanged = pair.b.some((r) => changed.has(r.pieceId));
    if (aChanged === bChanged) continue;
    const side = aChanged ? 'b' : 'a';
    const refs = side === 'b' ? pair.b : pair.a;
    if (refs.length !== 1) continue;
    const piece = after.find((p) => p.pieceId === refs[0]!.pieceId);
    if (!piece) continue;
    // Keep the relation the seams had before (a band equal to the hem, a shirt cuff 2 cm over).
    const targetMm =
      old && old.status === 'ok'
        ? side === 'b'
          ? pair.lengthA + old.difference
          : pair.lengthB - old.difference
        : fitLength(pair, side);
    const now = side === 'b' ? pair.lengthB : pair.lengthA;
    // A band round a seam that now bends (a V or curved hem) is shaped along it.
    const changedRef = (side === 'b' ? pair.a : pair.b)[0]!;
    const changedPiece = after.find((p) => p.pieceId === changedRef.pieceId);
    const along = changedPiece ? seamPoints(changedPiece, changedRef.edge)?.points : undefined;
    const shape =
      BANDS.has(templateOf(piece) ?? '') && along && bend(along) > 8 ? along : undefined;
    out.push({
      pair,
      piece,
      edge: refs[0]!.edge,
      targetMm,
      label: shape
        ? `${piece.name}: shape it along the ${changedRef.edge.replace(/_/g, ' ')} (${(targetMm / 10).toFixed(1)} cm; outer and facing, no fold)`
        : `${piece.name}: ${refs[0]!.edge.replace(/_/g, ' ')} ${(now / 10).toFixed(1)} → ${(targetMm / 10).toFixed(1)} cm`,
      ...(shape ? { shapeAlong: shape } : {}),
    });
  }
  return out;
}

/** Applies follow-ups: each following piece gets its seam length. */
export function applyFollowUps(pieces: readonly Piece[], fixes: readonly FollowUp[]): Piece[] {
  const byId = new Map(pieces.map((p) => [p.pieceId, p]));
  for (const f of fixes) {
    const p = byId.get(f.piece.pieceId);
    if (p)
      byId.set(
        p.pieceId,
        f.shapeAlong ? shapeBandToSeam(p, f.shapeAlong) : matchSeamLength(p, f.edge, f.targetMm),
      );
  }
  return fixes.map((f) => byId.get(f.piece.pieceId)!).filter((p, i, a) => a.indexOf(p) === i);
}

/**
 * A mark copied onto the matching piece (ADR-086): same kind, intent, words and colour, its points
 * carried across — so "Apply as drawn" and "Apply changes with AI" change both pieces.
 */
export function markAcross(from: Piece, to: Piece, mark: Markup, id: string): Markup {
  return {
    ...mark,
    id,
    pieceId: to.pieceId,
    points: areaAcross(from, to, mark.points).map((p) => ({
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
    })),
    ...(mark.createdAt ? { createdAt: new Date().toISOString() } : {}),
  };
}
