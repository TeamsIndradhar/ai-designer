import { canonicalJson, type GarmentDesignState } from '@ai-designer/garment-model';

/**
 * What differs between a save point and the design now (R2), in plain words: pieces changed,
 * added or removed (moving a piece on the canvas does not count), marks, trims, parts.
 */
export function compareStates(then: GarmentDesignState, now: GarmentDesignState): string[] {
  const lines: string[] = [];
  type Piece = NonNullable<GarmentDesignState['patternPieces']>[number];
  // Moving a piece on the canvas does not count; markings are reported on their own.
  const shape = (p: Piece) => {
    const {
      canvas: _c,
      markings: _m,
      ...rest
    } = p as Piece & {
      canvas?: unknown;
      markings?: unknown;
    };
    return canonicalJson(rest);
  };
  const marks = (p: Piece | undefined) =>
    (p as { markings?: unknown[] } | undefined)?.markings?.length ?? 0;
  const a = new Map((then.patternPieces ?? []).map((p) => [p.pieceId, p]));
  const b = new Map((now.patternPieces ?? []).map((p) => [p.pieceId, p]));
  const changed = [...b.values()].filter(
    (p) => a.has(p.pieceId) && shape(a.get(p.pieceId)!) !== shape(p),
  );
  const added = [...b.values()].filter((p) => !a.has(p.pieceId));
  const removed = [...a.values()].filter((p) => !b.has(p.pieceId));
  if (changed.length) lines.push(`Changed since: ${changed.map((p) => p.name).join(', ')}`);
  if (added.length) lines.push(`New since: ${added.map((p) => p.name).join(', ')}`);
  if (removed.length) lines.push(`Removed since: ${removed.map((p) => p.name).join(', ')}`);
  const count = (label: string, x: number, y: number) => {
    if (x !== y) lines.push(`${label}: ${x} then, ${y} now`);
  };
  const markThen = [...a.values()].reduce((n, p) => n + marks(p), 0);
  const markNow = [...b.values()].reduce((n, p) => n + marks(p), 0);
  count('Marks', markThen, markNow);
  count('Sketch marks', then.markups?.length ?? 0, now.markups?.length ?? 0);
  count('Trims', then.trims?.length ?? 0, now.trims?.length ?? 0);
  count('Parts', then.components.length, now.components.length);
  if (
    !lines.length &&
    canonicalJson({ ...then, patternPieces: null }) !==
      canonicalJson({ ...now, patternPieces: null })
  )
    lines.push('Details differ (marks, trims or properties).');
  return lines.length ? lines : ['No difference: the design is as it was then.'];
}
