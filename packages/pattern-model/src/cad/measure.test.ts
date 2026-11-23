import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import { measurePiece, setMeasurement, setMeasurementKeeping } from './measure.js';

const shirt = () =>
  draftToState(
    null,
    draftPattern({
      family: 'top',
      audience: 'men',
      size: 'M',
      style: { topType: 'shirt', sleeve: 'long', cuff: 'shirt' },
    } as never),
  ).patternPieces;

describe('piece measurements (R4)', () => {
  const pieces = shirt();
  const front = pieces.find((p) => p.name === 'Front')!;

  it('lists overall size, every edge, corners and matching seams of a front', () => {
    const m = measurePiece(front, pieces);
    expect(m.widthMm).toBeGreaterThan(100);
    expect(m.lengthMm).toBeGreaterThan(400);
    expect(m.areaCm2).toBeGreaterThan(100);
    const names = m.edges.map((e) => e.edge);
    for (const e of ['side', 'armhole', 'shoulder', 'hem']) expect(names).toContain(e);
    const armhole = m.edges.find((e) => e.edge === 'armhole')!;
    expect(armhole.straight).toBe(false);
    expect(armhole.depthMm).toBeGreaterThan(5);
    expect(armhole.chordMm).toBeLessThan(armhole.lengthMm);
    // The centre front runs along the grain; the shoulder slopes.
    expect(m.edges.find((e) => e.edge === 'cf')!.grainAngleDeg).toBe(0);
    expect(m.edges.find((e) => e.edge === 'shoulder')!.grainAngleDeg).toBeGreaterThan(30);
    expect(m.corners.length).toBeGreaterThanOrEqual(4);
    for (const c of m.corners) expect(c.angleDeg).toBeGreaterThan(0);
    expect(m.matching.some((x) => x.edge === 'side')).toBe(true);
  });

  it('sets an edge length, a curve depth, a corner angle and the width', () => {
    const m = measurePiece(front);
    const side = m.edges.find((e) => e.edge === 'side')!.lengthMm;
    const longer = setMeasurement(front, { kind: 'edge-length', edge: 'side' }, side + 20);
    expect(measurePiece(longer).edges.find((e) => e.edge === 'side')!.lengthMm).toBeCloseTo(
      side + 20,
      0,
    );
    const depth = m.edges.find((e) => e.edge === 'armhole')!.depthMm;
    const deeper = setMeasurement(front, { kind: 'edge-depth', edge: 'armhole' }, depth + 5);
    expect(measurePiece(deeper).edges.find((e) => e.edge === 'armhole')!.depthMm).toBeCloseTo(
      depth + 5,
      0,
    );
    const c = m.corners[0]!;
    const turned = setMeasurement(front, { kind: 'corner', node: c.node }, c.angleDeg + 5);
    expect(measurePiece(turned).corners.find((x) => x.node === c.node)!.angleDeg).toBeCloseTo(
      c.angleDeg + 5,
      0,
    );
    const wider = setMeasurement(front, { kind: 'width' }, m.widthMm + 10);
    expect(measurePiece(wider).widthMm).toBeCloseTo(m.widthMm + 10, 0);
  });

  it('keeps locked values: a locked armhole stays; a locked value that must change is reported', () => {
    const m = measurePiece(front);
    const side = m.edges.find((e) => e.edge === 'side')!.lengthMm;
    const kept = setMeasurementKeeping(front, { kind: 'edge-length', edge: 'side' }, side + 20, [
      { kind: 'edge-length', edge: 'armhole' },
    ]);
    expect(kept.ok).toBe(true);
    if (kept.ok)
      expect(
        measurePiece(kept.piece).edges.find((e) => e.edge === 'armhole')!.lengthMm,
      ).toBeCloseTo(m.edges.find((e) => e.edge === 'armhole')!.lengthMm, 0);
    const refused = setMeasurementKeeping(front, { kind: 'width' }, m.widthMm + 30, [
      { kind: 'edge-length', edge: 'hem' },
    ]);
    expect(refused.ok).toBe(false);
    if (!refused.ok)
      expect(refused.broken[0]!.target).toEqual({ kind: 'edge-length', edge: 'hem' });
  });
});
