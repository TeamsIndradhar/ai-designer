import { accessoryClass, type GarmentDesignState, type Material } from '@ai-designer/garment-model';
import type { PatternPiece } from '@ai-designer/garment-model';
import {
  designGarments,
  flatMapsOf,
  flatMasks,
  type FlatDrawing,
  garmentFlats,
  isMask,
  markDiameter,
  overlapFor,
  piecesOfGarment,
  trimLine,
} from '@ai-designer/pattern-model';

/**
 * What the designer put on the garment with the masking pencil, in words, for the AI pictures: each
 * button, patch or drawn lace with the place it has on the finished garment (read from the flat
 * drawn from the patterns), so it is drawn there and nowhere else.
 */

type State = Pick<GarmentDesignState, 'patternSpec' | 'patternPieces' | 'materials' | 'trims'>;
type Pt = { x: number; y: number };

/** The materials put on the garment (marks and trims), in the order they were added. */
export function maskMaterials(state: State): Material[] {
  const used = new Set([
    ...(state.patternPieces ?? []).flatMap((p) =>
      (p.markings ?? []).filter(isMask).map((m) => m.materialId),
    ),
    ...(state.trims ?? []).map((t) => t.materialId),
  ]);
  return (state.materials ?? []).filter((m) => used.has(m.id));
}

export const hasMasks = (state: State): boolean =>
  (state.patternPieces ?? []).some((p) => (p.markings ?? []).some(isMask));

const cm = (mm: number) => (Math.abs(mm) / 10).toFixed(1);

/** "24.0 cm below the top of the garment, 6.5 cm to the viewer's right of its centre line". */
function place(d: FlatDrawing, at: Pt): string {
  const across =
    Math.abs(at.x) < 3
      ? 'on its centre line'
      : `${cm(at.x)} cm to the viewer's ${at.x > 0 ? 'right' : 'left'} of its centre line`;
  const down = at.y - d.bounds.y;
  const pct = Math.round((down / (d.bounds.height || 1)) * 100);
  return `${cm(down)} cm below the top of the garment (${pct} % of its height), ${across}`;
}

/** Where a point is on its own piece: for pieces the flat does not show. */
function onPiece(p: PatternPiece, at: Pt): string {
  const xs = p.outline.map((q) => q.x);
  const ys = p.outline.map((q) => q.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0 || 1;
  const h = Math.max(...ys) - y0 || 1;
  return `${Math.round(((at.y - y0) / h) * 100)} % down the piece, ${Math.round(((at.x - x0) / w) * 100)} % across it`;
}

/**
 * One line per thing put on the garment, for the view that is drawn: what only the other side shows
 * is left out of a front or back view. `pieces`: of the garment drawn.
 */
export function maskLines(
  state: State,
  pieces: readonly PatternPiece[],
  view: 'front' | 'back' | 'left' | 'right',
): string[] {
  const drawnTrims = (state.trims ?? []).filter((t) => !t.edge);
  if (!pieces.some((p) => (p.markings ?? []).some(isMask)) && !drawnTrims.length) return [];
  const garments = state.patternSpec ? designGarments(state.patternSpec) : [];
  const out: string[] = [];
  for (const g of garments.length > 1 ? garments : [null]) {
    const own = g ? piecesOfGarment(pieces, garments, g.key) : pieces;
    if (!own.length) continue;
    let flats: ReturnType<typeof garmentFlats> | null = null;
    try {
      flats = garmentFlats(own, { overlap: overlapFor(state.patternSpec?.audience) });
    } catch {
      // Described by their place on the piece instead.
    }
    const sides = flats
      ? view === 'front'
        ? [flats.front]
        : view === 'back'
          ? [flats.back]
          : [flats.front, flats.back]
      : [];
    const shownSomewhere = new Set(flats ? [...flats.front.drawn, ...flats.back.drawn] : []);
    const where = (d: FlatDrawing) => (view === 'left' || view === 'right' ? `${d.view}: ` : '');
    const name = (p: PatternPiece) => (g ? `${g.name}, ${p.name}` : p.name);
    const what = (materialId: string | null | undefined, fallback: string) => {
      const m = state.materials?.find((x) => x.id === materialId);
      if (!m) return fallback;
      const kind = (accessoryClass(m)?.label ?? m.type).toLowerCase();
      return [
        `"${m.name}" (${kind})`,
        (m.colorName ?? m.color) ? `colour ${m.colorName ?? m.color}` : null,
      ]
        .filter(Boolean)
        .join(', ');
    };
    for (const p of own) {
      const marks = (p.markings ?? []).filter(isMask);
      const visible = sides.filter((d) => d.drawn.includes(p.pieceId));
      if (!visible.length && shownSomewhere.has(p.pieceId)) continue;
      // The same thing several times on a piece is one line with every place.
      const groups = new Map<string, typeof marks>();
      for (const m of marks) {
        const k = `${m.kind}|${m.materialId ?? ''}|${m.kind === 'placement' ? p.pieceId + JSON.stringify(m.points) : m.label}`;
        groups.set(k, [...(groups.get(k) ?? []), m]);
      }
      for (const same of groups.values()) {
        const m = same[0]!;
        const xs = m.points.map((q) => q.x);
        const ys = m.points.map((q) => q.y);
        const size =
          m.kind === 'placement'
            ? `${cm(Math.max(...xs) - Math.min(...xs))} × ${cm(Math.max(...ys) - Math.min(...ys))} cm`
            : markDiameter(m)
              ? `Ø ${cm(markDiameter(m)!)} cm`
              : null;
        const places = visible.length
          ? visible.flatMap((d) =>
              flatMasks(
                d,
                [{ ...p, markings: same }].concat(
                  own.filter((x) => x !== p).map((x) => ({ ...x, markings: [] })),
                ),
              ).map((x) => `${where(d)}${place(d, x.at)}`),
            )
          : same.map((x) =>
              onPiece(p, {
                x: x.points.reduce((a, q) => a + q.x, 0) / x.points.length,
                y: x.points.reduce((a, q) => a + q.y, 0) / x.points.length,
              }),
            );
        if (!places.length) continue;
        const thing = what(
          m.materialId,
          m.kind === 'button'
            ? 'button'
            : m.kind === 'drill'
              ? 'metal eyelet'
              : (m.label ?? 'patch'),
        );
        out.push(
          `${[thing, size].filter(Boolean).join(', ')} on the ${name(p)}${places.length > 1 ? `, ${places.length} of them` : ''}: ${places.slice(0, 20).join('; ')}`,
        );
      }
      for (const t of drawnTrims.filter((x) => x.pieceId === p.pieceId)) {
        const line = trimLine(p, t);
        if (line.length < 2) continue;
        const along = [0, 0.25, 0.5, 0.75, 1].map((k) => line[Math.round(k * (line.length - 1))]!);
        const paths = visible.length
          ? visible.flatMap((d) =>
              flatMapsOf(d, own, p.pieceId).map(
                (map) => `${where(d)}${along.map((q) => place(d, map(q))).join(' → ')}`,
              ),
            )
          : [along.map((q) => onPiece(p, q)).join(' → ')];
        for (const path of paths)
          out.push(
            `${what(t.materialId, t.kind.replace(/_/g, ' '))}, ${Math.round(t.widthMm)} mm wide, sewn on along this line on the ${name(p)}${t.closed ? ' (a closed shape)' : ''}: ${path}`,
          );
      }
    }
  }
  return out;
}
