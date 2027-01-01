import type { PatternMarking, PatternPiece } from '@ai-designer/garment-model';

import { pointInPolygon } from './ops.js';
import { pieceBounds } from './path.js';

/**
 * The marks of a piece as a person sees them (ADR-133): a row of buttons with its buttonholes is
 * one thing, a pocket with its drill holes too. Each can be lined up by its distance from the
 * piece's left and top edge, or centred. Darts, pleats and construction lines belong to the
 * pattern's shape and are left out. Pure.
 */

export type MarkGroupKind =
  | 'buttons'
  | 'zip'
  | 'eyelet'
  | 'hole'
  | 'motif'
  | 'label'
  | 'pocket'
  | 'stitch'
  | 'gather'
  | 'note';

export interface MarkGroup {
  /** Stable while the marks stay in place. */
  key: string;
  kind: MarkGroupKind;
  /** "embroidery", "button Ø 1.1 cm": what the mark itself says. */
  label: string;
  /** Places in `piece.markings`, the main ones first. */
  indexes: number[];
  /** How many there are on the piece as drawn. */
  count: number;
  materialId: string | null;
  /** Its box on the piece, from the piece's own left and top edge (mm). */
  box: { left: number; top: number; width: number; height: number };
  /** Distance between neighbours in a row of buttons (mm). */
  spacingMm: number | null;
  /** Length of a stitched, gathered or zip line (mm). */
  lengthMm: number | null;
  /** Part of it lies outside the piece (not across the fold, which is fine). */
  outside: boolean;
}

type Pt = { x: number; y: number };
const r1 = (n: number) => Math.round(n * 10) / 10;
const box = (pts: readonly Pt[]) => {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};
const length = (pts: readonly Pt[]) =>
  pts.reduce((a, p, i) => (i ? a + Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) : 0), 0);

const kindOf = (m: PatternMarking): MarkGroupKind | null => {
  const label = m.label ?? '';
  switch (m.kind) {
    case 'zip':
    case 'stitch':
    case 'gather':
      return m.kind;
    case 'text':
      return 'note';
    case 'drill':
      return /^eyelet/.test(label) ? 'eyelet' : 'hole';
    case 'placement':
      return /^(embroidery|print|patch)/.test(label)
        ? 'motif'
        : /label/.test(label)
          ? 'label'
          : 'pocket';
    default:
      return null;
  }
};

/** Outside the piece; on a piece drawn as a half, the other side of the fold is still the piece. */
function outside(piece: PatternPiece, pts: readonly Pt[]): boolean {
  const fold = piece.foldLine;
  const mirror = (p: Pt): Pt => {
    const dx = fold!.to.x - fold!.from.x;
    const dy = fold!.to.y - fold!.from.y;
    const L2 = dx * dx + dy * dy || 1;
    const t = ((p.x - fold!.from.x) * dx + (p.y - fold!.from.y) * dy) / L2;
    const q = { x: fold!.from.x + dx * t, y: fold!.from.y + dy * t };
    return { x: 2 * q.x - p.x, y: 2 * q.y - p.y };
  };
  // A hair's breadth of tolerance: marks may sit exactly on an edge.
  const inside = (p: Pt) =>
    [0, 1, -1].some((dx) =>
      [0, 1, -1].some((dy) => pointInPolygon({ x: p.x + dx, y: p.y + dy }, piece.outline)),
    );
  return pts.some((p) => !inside(p) && !(fold && inside(mirror(p))));
}

export function markGroups(piece: PatternPiece): MarkGroup[] {
  const marks = piece.markings ?? [];
  const b = pieceBounds(piece);
  const taken = new Set<number>();
  const out: MarkGroup[] = [];
  const add = (
    kind: MarkGroupKind,
    main: number[],
    more: number[] = [],
    extra: Partial<MarkGroup> = {},
  ) => {
    const pts = main.flatMap((i) => marks[i]!.points);
    const at = box(pts);
    for (const i of [...main, ...more]) taken.add(i);
    out.push({
      key: `${piece.pieceId}:${kind}:${main[0]}`,
      kind,
      label: marks[main[0]!]!.label ?? '',
      indexes: [...main, ...more],
      count: main.length,
      materialId: marks[main[0]!]!.materialId ?? null,
      box: {
        left: r1(at.x - b.x),
        top: r1(at.y - b.y),
        width: r1(at.width),
        height: r1(at.height),
      },
      spacingMm: null,
      lengthMm: null,
      outside: outside(piece, pts),
      ...extra,
    });
  };
  // Buttons of one material are one row, with every buttonhole next to one of them.
  const rows = new Map<string, number[]>();
  marks.forEach((m, i) => {
    if (m.kind === 'button')
      rows.set(m.materialId ?? '', [...(rows.get(m.materialId ?? '') ?? []), i]);
  });
  const holes = marks.flatMap((m, i) => (m.kind === 'buttonhole' ? [i] : []));
  for (const row of rows.values()) {
    const pts = row.map((i) => marks[i]!.points[0]!);
    const near = holes.filter((h) =>
      pts.some((p) => marks[h]!.points.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 12)),
    );
    const sorted = [...pts].sort((p, q) => p.y - q.y || p.x - q.x);
    add(
      'buttons',
      row,
      near.filter((h) => !taken.has(h)),
      {
        spacingMm: sorted.length > 1 ? r1(length(sorted) / (sorted.length - 1)) : null,
      },
    );
  }
  // Buttonholes alone (the side without buttons).
  const alone = holes.filter((h) => !taken.has(h));
  if (alone.length) add('buttons', alone);
  // A pocket takes the drill holes inside its box.
  marks.forEach((m, i) => {
    const kind = kindOf(m);
    if (kind !== 'pocket' || taken.has(i)) return;
    const a = box(m.points);
    add(
      kind,
      [i],
      marks.flatMap((d, k) =>
        d.kind === 'drill' &&
        kindOf(d) === 'hole' &&
        !taken.has(k) &&
        d.points[0]!.x >= a.x - 1 &&
        d.points[0]!.x <= a.x + a.width + 1 &&
        d.points[0]!.y >= a.y - 1 &&
        d.points[0]!.y <= a.y + a.height + 1
          ? [k]
          : [],
      ),
    );
  });
  marks.forEach((m, i) => {
    const kind = kindOf(m);
    if (!kind || taken.has(i)) return;
    add(
      kind,
      [i],
      [],
      kind === 'zip' || kind === 'stitch' || kind === 'gather'
        ? { lengthMm: r1(length(m.points)) }
        : {},
    );
  });
  return out;
}

const edited = (piece: PatternPiece, markings: PatternMarking[]): PatternPiece => ({
  ...piece,
  markings,
  source: 'user',
  status: 'needs_review',
});

/** Moves a group so its box starts at these distances from the piece's left and top edge (mm). */
export function placeMarks(
  piece: PatternPiece,
  group: Pick<MarkGroup, 'indexes' | 'box'>,
  to: { left?: number; top?: number },
): PatternPiece {
  const dx = to.left === undefined ? 0 : to.left - group.box.left;
  const dy = to.top === undefined ? 0 : to.top - group.box.top;
  const own = new Set(group.indexes);
  return edited(
    piece,
    (piece.markings ?? []).map((m, i) =>
      own.has(i)
        ? { ...m, points: m.points.map((p) => ({ x: r1(p.x + dx), y: r1(p.y + dy) })) }
        : m,
    ),
  );
}

/** The `left` that centres a group: on the fold of a half, else in the middle of the piece. */
export function centredLeft(piece: PatternPiece, group: Pick<MarkGroup, 'box'>): number {
  const b = pieceBounds(piece);
  const middle = piece.foldLine
    ? (piece.foldLine.from.x + piece.foldLine.to.x) / 2 - b.x
    : b.width / 2;
  return r1(middle - group.box.width / 2);
}

/** What the group is made of; null for none of the materials. */
export function setMarksMaterial(
  piece: PatternPiece,
  group: Pick<MarkGroup, 'indexes'>,
  materialId: string | null,
): PatternPiece {
  const own = new Set(group.indexes);
  return edited(
    piece,
    (piece.markings ?? []).map((m, i) => {
      // A pocket's drill holes and a button's buttonhole are not bought.
      if (!own.has(i) || m.kind === 'buttonhole') return m;
      const { materialId: _old, ...rest } = m;
      return materialId ? { ...rest, materialId } : rest;
    }),
  );
}

export function removeMarks(piece: PatternPiece, group: Pick<MarkGroup, 'indexes'>): PatternPiece {
  const own = new Set(group.indexes);
  return edited(
    piece,
    (piece.markings ?? []).filter((_, i) => !own.has(i)),
  );
}
