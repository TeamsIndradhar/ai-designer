import { describe, expect, it } from 'vitest';

import { firstCrossing, pointSuggestions, untangle } from './point-suggest.js';

const scoop = (n: number, w = 100, h = 60) =>
  Array.from({ length: n }, (_, i) => {
    const a = Math.PI * (1 - i / (n - 1));
    return { x: w * Math.cos(a), y: h * Math.sin(a) };
  });
const kinds = (s: ReturnType<typeof pointSuggestions>) => s.map((x) => x.kind);

describe('pointSuggestions', () => {
  it('suggests nothing for a clean, symmetric scoop', () => {
    expect(pointSuggestions(scoop(5))).toEqual([]);
  });

  it('puts points in order when the line crosses itself', () => {
    const pts = scoop(5);
    const swapped = [pts[0]!, pts[2]!, pts[1]!, pts[3]!, pts[4]!];
    expect(firstCrossing(swapped, false)).not.toBeNull();
    const s = pointSuggestions(swapped).find((x) => x.kind === 'order')!;
    expect(s).toBeDefined();
    expect(firstCrossing(s.anchors, false)).toBeNull();
    expect(s.anchors[0]).toEqual({ x: -100, y: 0 });
    expect(kinds(pointSuggestions(swapped))[0]).toBe('order');
  });

  it('untangle keeps point 1 first and uses every point once', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    const order = untangle(pts, false);
    expect(order[0]).toBe(0);
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
    expect(
      firstCrossing(
        order.map((i) => pts[i]!),
        false,
      ),
    ).toBeNull();
  });

  it('merges two points that are almost on top of each other', () => {
    const pts = scoop(5);
    pts.splice(3, 0, { x: pts[2]!.x + 0.8, y: pts[2]!.y });
    const s = pointSuggestions(pts).find((x) => x.kind === 'merge')!;
    expect(s.text).toContain('Points 3 and 4');
    expect(s.anchors).toHaveLength(5);
  });

  it('closes a shape whose ends almost meet', () => {
    const ring = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return { x: 50 * Math.cos(a), y: 50 * Math.sin(a) };
    });
    ring.push({ x: 49, y: 2 });
    const s = pointSuggestions(ring).find((x) => x.kind === 'close')!;
    expect(s.closed).toBe(true);
    expect(s.anchors).toHaveLength(8);
  });

  it('smooths a wobble', () => {
    const pts = scoop(7);
    pts[3] = { x: pts[3]!.x, y: pts[3]!.y - 25 };
    const s = pointSuggestions(pts).find((x) => x.kind === 'smooth')!;
    expect(s.text).toContain('Point 4');
    expect(s.anchors[3]!.y).toBeGreaterThan(pts[3]!.y);
  });

  it('makes an almost symmetric shape symmetric', () => {
    const pts = scoop(5);
    pts[1] = { x: pts[1]!.x + 2, y: pts[1]!.y + 1.5 };
    const s = pointSuggestions(pts).find((x) => x.kind === 'symmetric')!;
    expect(s).toBeDefined();
    const n = s.anchors.length;
    for (let i = 0; i < n; i++) {
      expect(s.anchors[i]!.x).toBeCloseTo(-s.anchors[n - 1 - i]!.x, 0);
      expect(s.anchors[i]!.y).toBeCloseTo(s.anchors[n - 1 - i]!.y, 0);
    }
  });

  it('offers a corner for a point that is nearly one', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 80, y: 0 },
      { x: 80 + 40 * Math.cos(0.5), y: 40 * Math.sin(0.5) },
      { x: 80 + 80 * Math.cos(0.5), y: 80 * Math.sin(0.5) },
    ];
    const s = pointSuggestions(pts).find((x) => x.kind === 'corner')!;
    expect(s.corners).toContain(2);
  });
});
