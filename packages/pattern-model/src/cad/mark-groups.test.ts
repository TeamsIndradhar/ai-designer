import type { PatternPiece } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import {
  centredLeft,
  markGroups,
  placeMarks,
  removeMarks,
  setMarksMaterial,
} from './mark-groups.js';
import { addDrills, addPlacement } from './markings.js';

const rect = (patch: Partial<PatternPiece> = {}): PatternPiece =>
  ({
    pieceId: 'pat_rect0001',
    componentId: 'cmp_rect0001',
    name: 'Panel',
    outline: [
      { x: 100, y: 50 },
      { x: 300, y: 50 },
      { x: 300, y: 350 },
      { x: 100, y: 350 },
    ],
    seamAllowanceMm: 10,
    cutQuantity: 1,
    foldLine: null,
    grainline: null,
    notches: [],
    source: 'generated',
    status: 'provisional',
    ...patch,
  }) as unknown as PatternPiece;

const button = (x: number, y: number) => ({
  kind: 'button' as const,
  points: [{ x, y }],
  label: 'button',
});

describe('marks as a person sees them (ADR-133)', () => {
  it('a row of buttons with its buttonholes is one; darts and lines are left out', () => {
    const p = rect({
      markings: [
        { kind: 'dart', points: [{ x: 120, y: 60 }], label: null },
        button(110, 70),
        {
          kind: 'buttonhole',
          points: [
            { x: 113, y: 70 },
            { x: 97, y: 70 },
          ],
          label: null,
        },
        button(110, 160),
        button(110, 250),
      ],
    });
    const [g, ...rest] = markGroups(p);
    expect(rest).toEqual([]);
    expect(g).toMatchObject({ kind: 'buttons', count: 3, spacingMm: 90, indexes: [1, 3, 4, 2] });
    expect(g!.box).toMatchObject({ left: 10, top: 20 });
    const moved = placeMarks(p, g!, { top: 40 });
    expect(moved.markings!.map((m) => m.points[0]!.y)).toEqual([60, 90, 90, 180, 270]);
    expect(moved.markings![2]!.points[1]!.x).toBe(97);
  });

  it('a pocket moves with its drill holes and can be centred; another hole stays', () => {
    const p = addDrills(addPlacement(rect(), { x: 180, y: 150 }, 60, 80, 'pocket', true), [
      { x: 280, y: 300 },
    ]);
    const groups = markGroups(p);
    expect(groups.map((g) => [g.kind, g.indexes.length])).toEqual([
      ['pocket', 3],
      ['hole', 1],
    ]);
    const pocket = groups[0]!;
    expect(centredLeft(p, pocket)).toBe(70);
    const next = placeMarks(p, pocket, { left: 70 });
    expect(markGroups(next)[0]!.box.left).toBe(70);
    expect(markGroups(next)[1]!.box).toEqual(groups[1]!.box);
    expect(removeMarks(p, pocket).markings).toHaveLength(1);
  });

  it('says when a mark is off the piece; across the fold is fine', () => {
    const half = rect({ foldLine: { from: { x: 100, y: 50 }, to: { x: 100, y: 350 } } });
    const on = addPlacement(half, { x: 100, y: 200 }, 80, 80, 'print');
    expect(markGroups(on)[0]).toMatchObject({ kind: 'motif', outside: false });
    expect(centredLeft(on, markGroups(on)[0]!)).toBe(-40);
    const off = addPlacement(rect(), { x: 290, y: 200 }, 80, 80, 'print');
    expect(markGroups(off)[0]!.outside).toBe(true);
  });

  it('takes a material and gives it back', () => {
    const p = addPlacement(rect(), { x: 200, y: 200 }, 40, 40, 'patch');
    const made = setMarksMaterial(p, markGroups(p)[0]!, 'mtl_patch001');
    expect(markGroups(made)[0]!.materialId).toBe('mtl_patch001');
    const back = setMarksMaterial(made, markGroups(made)[0]!, null);
    expect('materialId' in back.markings![0]!).toBe(false);
  });
});
