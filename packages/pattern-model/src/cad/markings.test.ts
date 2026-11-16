import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import { addExtension } from './construct.js';
import {
  addButtons,
  addDrills,
  addGather,
  addNote,
  addPlacement,
  addTopstitch,
  buttonLayout,
  centreLine,
  drillSuggestions,
  labelSpot,
  markingAt,
  removeMarking,
} from './markings.js';
import { pointInPolygon } from './ops.js';

const state = (family: 'dress' | 'top') =>
  draftToState(
    null,
    draftPattern({ family, audience: 'women', size: 'M', style: { darts: true } }),
  );
const tpl = (s: ReturnType<typeof state>, t: string) =>
  s.patternPieces.find((p) => p.draft?.template === t)!;

describe('markings (ADR-071)', () => {
  it('spaces buttons on the centre front of a button stand, with buttonholes towards the edge', () => {
    const s = state('top');
    const front = tpl(s, 'front');
    // Without a stand the centre front is the edge: the editor says a stand is needed.
    expect(centreLine(front)!.needsStand).toBe(true);
    const stand = addExtension(front, 'cf', 'button_stand')!;
    const cl = centreLine(stand)!;
    expect(cl.needsStand).toBe(false);
    const lay = buttonLayout(stand, { family: 'top' })!;
    expect(lay.count).toBeGreaterThanOrEqual(5);
    expect(lay.sizeMm).toBe(11);
    // Even spacing, all on the centre line, inside the piece.
    const gaps = lay.points.slice(1).map((p, i) => p.y - lay.points[i]!.y);
    for (const g of gaps) expect(g).toBeCloseTo(lay.spacingMm, 0);
    for (const p of lay.points) expect(p.x).toBeCloseTo(cl.from.x, 0);
    // Buttonholes start 3 mm past the centre line towards the opening edge (outside the old cf).
    const marked = addButtons(stand, lay);
    const holes = marked.markings!.filter((m) => m.kind === 'buttonhole');
    expect(holes).toHaveLength(lay.count);
    expect(Math.sign(holes[0]!.points[0]!.x - cl.from.x)).toBe(Math.sign(lay.toEdge.x));
    expect(marked.markings!.filter((m) => m.kind === 'button')).toHaveLength(lay.count);
    // Asking for 4 replaces them.
    const four = addButtons(marked, buttonLayout(marked, { family: 'top', count: 4 })!);
    expect(four.markings!.filter((m) => m.kind === 'button')).toHaveLength(4);
  });

  it('suggests drill holes at dart points, places pockets and labels, adds notes', () => {
    const s = state('dress');
    const front = tpl(s, 'bodice_front');
    const spots = drillSuggestions(front);
    expect(spots.length).toBe(2);
    for (const p of spots) expect(pointInPolygon(p, front.outline)).toBe(true);
    const drilled = addDrills(front, spots);
    expect(drillSuggestions(drilled)).toHaveLength(0);
    const pocket = addPlacement(drilled, { x: 150, y: 200 }, 120, 140, 'chest pocket', true);
    expect(pocket.markings!.filter((m) => m.kind === 'placement')).toHaveLength(1);
    expect(pocket.markings!.filter((m) => m.kind === 'drill')).toHaveLength(4);
    const back = tpl(s, 'bodice_back');
    const spot = labelSpot(back)!;
    expect(pointInPolygon(spot, back.outline) || spot.x <= 1).toBe(true);
    const noted = addNote(back, { x: 100, y: 200 }, '  Interface  ');
    const note = noted.markings!.find((m) => m.kind === 'text')!;
    expect(note.label).toBe('Interface');
    const i = markingAt(noted, { x: 101, y: 201 }, 5, ['text'])!;
    expect(removeMarking(noted, i).markings!.some((m) => m.kind === 'text')).toBe(false);
  });

  it('marks topstitching and gathers along a seam, inside the piece', () => {
    const s = state('dress');
    const skirt = tpl(s, 'skirt_front');
    const top = addTopstitch(skirt, 'hem', 6)!;
    const st = top.markings!.find((m) => m.kind === 'stitch')!;
    expect(st.points.length).toBeGreaterThan(1);
    for (const p of st.points) expect(pointInPolygon(p, skirt.outline)).toBe(true);
    const g = addGather(skirt, 'waist')!;
    expect(g.markings!.some((m) => m.kind === 'gather')).toBe(true);
  });
});
