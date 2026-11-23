import { describe, expect, it } from 'vitest';

import { autoCorners, fitPoints, type FitPt } from './point-fit.js';

/** Largest turn between consecutive segments of a polyline (degrees). */
function maxKink(pts: readonly FitPt[]): number {
  let worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = Math.atan2(pts[i]!.y - pts[i - 1]!.y, pts[i]!.x - pts[i - 1]!.x);
    const b = Math.atan2(pts[i + 1]!.y - pts[i]!.y, pts[i + 1]!.x - pts[i]!.x);
    let d = Math.abs(((b - a) * 180) / Math.PI);
    if (d > 180) d = 360 - d;
    worst = Math.max(worst, d);
  }
  return worst;
}

const passesThrough = (pts: readonly FitPt[], p: FitPt) =>
  pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.2);

describe('point pencil shape fitting (R6)', () => {
  it('five clicks along a scoop neckline give a smooth U without kinks', () => {
    // A scoop: 160 mm wide, 90 mm deep (an ellipse, not a circle).
    const scoop = [0, 0.25, 0.5, 0.75, 1].map((s) => {
      const a = Math.PI * (1 - s);
      return { x: 80 + 80 * Math.cos(a), y: 90 * Math.sin(a) };
    });
    const r = fitPoints(scoop);
    expect(r.corners).toEqual([]);
    expect(r.shape).toBe('U');
    expect(maxKink(r.points)).toBeLessThan(12);
    for (const p of scoop) expect(passesThrough(r.points, p)).toBe(true);
  });

  it('three clicks forming a V give two straight legs and a sharp point', () => {
    const v = [
      { x: 0, y: 0 },
      { x: 60, y: 120 },
      { x: 120, y: 0 },
    ];
    const r = fitPoints(v);
    expect(r.shape).toBe('V');
    expect(r.corners).toEqual([1]);
    expect(r.points).toEqual(v);
  });

  it('a V with points along its legs keeps them straight; collinear clicks are one line', () => {
    const v = [
      { x: 0, y: 0 },
      { x: 30, y: 60 },
      { x: 60, y: 120 },
      { x: 90, y: 60 },
      { x: 120, y: 0 },
    ];
    expect(autoCorners(v, false)).toEqual([2]);
    expect(fitPoints(v).points).toEqual([v[0], v[2], v[4]]);
    const line = [
      { x: 0, y: 0 },
      { x: 50, y: 0.3 },
      { x: 100, y: 0 },
    ];
    expect(fitPoints(line)).toMatchObject({ shape: 'straight', points: [line[0], line[2]] });
  });

  it('points on a circle snap to an arc; an S changes direction once', () => {
    const arc = [0, 20, 40, 60].map((d) => {
      const a = (d * Math.PI) / 180;
      return { x: 100 * Math.cos(a), y: 100 * Math.sin(a) };
    });
    const r = fitPoints(arc);
    expect(r.shape).toBe('arc');
    for (const p of r.points.slice(1, -1)) expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 0);
    const s = [
      { x: 0, y: 0 },
      { x: 40, y: 30 },
      { x: 80, y: 40 },
      { x: 120, y: 50 },
      { x: 160, y: 80 },
    ];
    expect(fitPoints(s).shape).toBe('S');
  });

  it('the reading can be switched, and corners set by hand', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 50, y: 40 },
      { x: 100, y: 50 },
      { x: 150, y: 40 },
      { x: 200, y: 0 },
    ];
    expect(fitPoints(pts, { mode: 'lines' }).points).toHaveLength(5);
    expect(fitPoints(pts, { mode: 'smooth' }).shape).toBe('curve');
    const cornered = fitPoints(pts, { corners: [2] });
    expect(cornered.corners).toEqual([2]);
    expect(cornered.shape).toBe('mixed');
    expect(passesThrough(cornered.points, pts[2]!)).toBe(true);
    // Closed: back to the first point.
    const closed = fitPoints(pts.slice(0, 4), { closed: true });
    expect(closed.points.at(-1)).toEqual(closed.points[0]);
  });
});
