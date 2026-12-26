import type { Markup, PatternPiece } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { areaEdit, followMarks, pieceOutline } from './markup.js';
import { polygonArea } from './ops.js';

const rect = (): PatternPiece =>
  ({
    pieceId: 'pat_rect01',
    componentId: 'cmp_rect01',
    name: 'Panel',
    outline: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 0, y: 100 },
    ],
    edges: [
      { name: 'top', from: 0, to: 1, intakeMm: 0 },
      { name: 'side', from: 1, to: 2, intakeMm: 0 },
      { name: 'hem', from: 2, to: 3, intakeMm: 0 },
      { name: 'centre', from: 3, to: 0, intakeMm: 0 },
    ],
    notches: [],
    seamAllowanceMm: 10,
    cutQuantity: 1,
    grainline: null,
    foldLine: null,
    source: 'generated',
  }) as unknown as PatternPiece;

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const mark = (m: Partial<Markup>): Markup => ({
  id: 'mk_test000001',
  kind: 'area',
  pieceId: 'pat_rect01',
  points: [],
  closed: true,
  widthMm: 1.5,
  color: '#e11d48',
  fill: null,
  intent: 'remove',
  text: '',
  ...m,
});
const areaOf = (p: PatternPiece) => Math.abs(polygonArea(pieceOutline(p)));

describe('sketch markups applied without AI (ADR-082)', () => {
  it('removes the part of a piece inside an area that bites into it', () => {
    const r = areaEdit(rect(), box(150, -20, 250, 40), 'remove');
    expect(r.ok).toBe(true);
    if (r.ok) expect(areaOf(r.piece)).toBeCloseTo(20000 - 50 * 40, -1);
  });

  it('adds the part of an area outside the piece', () => {
    const r = areaEdit(rect(), box(50, 80, 120, 140), 'add');
    expect(r.ok).toBe(true);
    if (r.ok) expect(areaOf(r.piece)).toBeCloseTo(20000 + 70 * 40, -1);
  });

  it('refuses areas it cannot read and says why', () => {
    expect(areaEdit(rect(), box(50, 20, 80, 60), 'remove')).toEqual({
      ok: false,
      reason: 'inside',
    });
    expect(areaEdit(rect(), box(300, 20, 380, 60), 'add')).toEqual({
      ok: false,
      reason: 'outside',
    });
    expect(areaEdit(rect(), box(-20, 20, 220, 60), 'remove')).toMatchObject({ ok: false });
  });

  it('follows a line drawn from edge to edge and skips notes and fills', () => {
    const line = mark({
      id: 'mk_line0000001',
      kind: 'freehand',
      closed: false,
      intent: 'change',
      points: [
        { x: 0, y: 70 },
        { x: 100, y: 160 },
        { x: 200, y: 70 },
      ],
    });
    const note = mark({
      id: 'mk_note0000001',
      kind: 'text',
      points: [{ x: 10, y: 10 }],
      intent: 'note',
    });
    const out = followMarks([rect()], [line, note]);
    expect(out.used).toEqual(['mk_line0000001']);
    expect(out.skipped.map((s) => s.id)).toEqual(['mk_note0000001']);
    expect(areaOf(out.pieces[0]!)).toBeGreaterThan(20000);
  });
});
