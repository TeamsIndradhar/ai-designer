import { describe, expect, it } from 'vitest';

import { draftPattern } from '../blocks/draft-pattern.js';
import { draftToState } from '../blocks/state.js';

import { cleanStroke, cutAcross, readDrawing } from './draw.js';
import {
  addMarking,
  facingPiece,
  joinCandidates,
  joinPieces,
  nextSeamName,
  parallelLine,
  pieceFromShape,
  polygonArea,
  reshapePiece,
  splitPiece,
} from './ops.js';
import { node, pathEdgeLength } from './path.js';

const rect = (w = 400, h = 600) =>
  pieceFromShape(
    [
      node({ x: 0, y: 0 }, ''),
      node({ x: w, y: 0 }, ''),
      node({ x: w, y: h }, ''),
      node({ x: 0, y: h }, ''),
    ],
    { pieceId: 'pat_rect00001', componentId: 'cmp_part00001', name: 'Panel' },
  );
const area = (p: { outline: { x: number; y: number }[] }) => Math.abs(polygonArea(p.outline));
const wobble = (a: { x: number; y: number }, b: { x: number; y: number }, n = 40, amp = 1.2) =>
  Array.from({ length: n + 1 }, (_, i) => ({
    x: a.x + ((b.x - a.x) * i) / n + Math.sin(i * 1.7) * amp,
    y: a.y + ((b.y - a.y) * i) / n + Math.cos(i * 2.3) * amp,
  }));
const ring = (cx: number, cy: number, r: number, n = 48, jitter = 1) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return {
      x: cx + Math.cos(a) * (r + Math.sin(i * 3) * jitter),
      y: cy + Math.sin(a) * (r + Math.sin(i * 3) * jitter),
    };
  });

describe('cleanStroke (ADR-068)', () => {
  it('turns a shaky, nearly level line into a level straight line', () => {
    const s = cleanStroke(wobble({ x: 0, y: 100 }, { x: 300, y: 104 }), 1)!;
    expect(s.kind).toBe('line');
    expect(s.straightened).toBe(0);
    expect(s.nodes).toHaveLength(2);
    expect(s.nodes[1]!.y).toBeCloseTo(s.nodes[0]!.y, 5);
  });
  it('recognises a rough circle and a rough rectangle', () => {
    const c = cleanStroke(ring(100, 100, 40), 1)!;
    expect(c.kind).toBe('circle');
    expect(c.sizeMm!.w).toBeGreaterThan(76);
    expect(c.sizeMm!.w).toBeLessThan(84);
    const pts = [
      ...wobble({ x: 0, y: 0 }, { x: 150, y: 0 }, 20, 0.8),
      ...wobble({ x: 150, y: 0 }, { x: 150, y: 170 }, 20, 0.8),
      ...wobble({ x: 150, y: 170 }, { x: 0, y: 170 }, 20, 0.8),
      ...wobble({ x: 0, y: 170 }, { x: 0, y: 2 }, 20, 0.8),
    ];
    const r = cleanStroke(pts, 1)!;
    expect(r.kind).toBe('rectangle');
    expect(r.sizeMm!.w).toBeCloseTo(150, -1);
    expect(r.sizeMm!.h).toBeCloseTo(170, -1);
  });
  it('keeps a curve a curve with few editable points', () => {
    const pts = Array.from({ length: 60 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 10) * 60 }));
    const s = cleanStroke(pts, 1)!;
    expect(s.kind).toBe('curve');
    expect(s.nodes.length).toBeLessThan(10);
  });
});

describe('cut, join, reshape (ADR-068)', () => {
  it('cuts a piece in two along a line and joins it back', () => {
    const p = rect();
    const line = [node({ x: 0, y: 150 }, ''), node({ x: 400, y: 150 }, '')];
    const res = splitPiece(p, line, { seamName: 'style_seam_1', newPieceId: 'pat_new0000001' })!;
    expect(res.kept.pieceId).toBe(p.pieceId);
    expect(area(res.kept) + area(res.added)).toBeCloseTo(area(p), -2);
    expect(res.added.name).toBe('Panel yoke');
    expect(res.seamLengthMm).toBeCloseTo(400, 1);
    expect(pathEdgeLength(res.kept.path!, 'style_seam_1')).toBeCloseTo(400, 1);
    expect(pathEdgeLength(res.added.path!, 'style_seam_1')).toBeCloseTo(400, 1);
    expect(res.kept.notches).toContainEqual({ x: 200, y: 150 });
    expect(res.added.notches).toContainEqual({ x: 200, y: 150 });
    const cands = joinCandidates(res.kept, res.added);
    expect(cands[0]).toMatchObject({ edgeA: 'style_seam_1', edgeB: 'style_seam_1' });
    const joined = joinPieces(res.kept, res.added, 'style_seam_1', 'style_seam_1')!;
    expect(joined.removedId).toBe('pat_new0000001');
    expect(area(joined.piece)).toBeCloseTo(area(p), -2);
    expect(joined.piece.edges!.some((e) => e.name === 'style_seam_1')).toBe(false);
    expect(joined.piece.notches).not.toContainEqual({ x: 200, y: 150 });
  });

  it('cuts a curved drafted piece (dress bodice) along a curve', () => {
    const s = draftToState(
      null,
      draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }),
    );
    const front = s.patternPieces.find((p) => p.draft?.template === 'bodice_front')!;
    const xs = front.outline.map((p) => p.x);
    const ys = front.outline.map((p) => p.y);
    const y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.35;
    const across = cutAcross(
      front,
      { x: 0, y: 0 },
      { x: Math.min(...xs) - 50, y },
      { x: Math.max(...xs) + 50, y },
    )!;
    expect(across).toHaveLength(2);
    const res = splitPiece(front, across, {
      seamName: nextSeamName(s.patternPieces),
      newPieceId: 'pat_new0000002',
    })!;
    expect(res).not.toBeNull();
    expect(area(res.kept) + area(res.added)).toBeCloseTo(area(front), -3);
    expect(res.added.draft).toBeNull();
    // A redraft keeps the hand-made pieces.
    const pieces = s.patternPieces
      .map((p) => (p.pieceId === front.pieceId ? res.kept : p))
      .concat(res.added);
    const again = draftToState(
      { components: s.components, patternPieces: pieces },
      draftPattern({ family: 'dress', audience: 'women', size: 'L', style: {} }),
    );
    expect(again.patternPieces.some((p) => p.pieceId === 'pat_new0000002')).toBe(true);
    expect(again.patternPieces.find((p) => p.pieceId === front.pieceId)!.source).toBe('user');
    // …unless the user asks to redraft edited pieces: the bodice comes back whole.
    const fresh = draftToState(
      { components: s.components, patternPieces: pieces },
      draftPattern({ family: 'dress', audience: 'women', size: 'L', style: {} }),
      { redraftEdited: true },
    );
    expect(fresh.patternPieces.some((p) => p.pieceId === 'pat_new0000002')).toBe(false);
  });

  it('joining two drafted pieces remembers the absorbed one so a redraft does not bring it back', () => {
    const s = draftToState(
      null,
      draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }),
    );
    const front = s.patternPieces.find((p) => p.draft?.template === 'bodice_front')!;
    const skirt = s.patternPieces.find((p) => p.draft?.template === 'skirt_front')!;
    const c = joinCandidates(front, skirt).find((x) => x.edgeA === 'waist' && x.edgeB === 'waist');
    expect(c).toBeDefined();
    const j = joinPieces(front, skirt, 'waist', 'waist')!;
    // The bigger piece (the skirt) stays; the bodice is absorbed and remembered.
    const gone = j.removedId === front.pieceId ? front : skirt;
    expect(j.piece.replaces).toContain(gone.draft!.template);
    expect(area(j.piece)).toBeGreaterThan((area(front) + area(skirt)) * 0.95);
    const pieces = s.patternPieces
      .filter((p) => p.pieceId !== j.removedId)
      .map((p) => (p.pieceId === j.piece.pieceId ? j.piece : p));
    const again = draftToState(
      { components: s.components, patternPieces: pieces },
      draftPattern({ family: 'dress', audience: 'women', size: 'M', style: {} }),
    );
    expect(again.patternPieces.some((p) => p.draft?.template === gone.draft!.template)).toBe(false);
  });

  it('adds an area with a line drawn outside and cuts one away with a line inside', () => {
    const p = rect();
    const bump = [
      node({ x: 400, y: 200 }, '', { out: { x: 480, y: 220 } }),
      node({ x: 400, y: 400 }, '', { in: { x: 480, y: 380 } }),
    ];
    const grown = reshapePiece(p, bump)!;
    expect(grown.areaChangeMm2).toBeGreaterThan(5000);
    expect(area(grown.piece)).toBeGreaterThan(area(p));
    const scoop = [
      node({ x: 100, y: 0 }, '', { out: { x: 120, y: 90 } }),
      node({ x: 300, y: 0 }, '', { in: { x: 280, y: 90 } }),
    ];
    const cut = reshapePiece(p, scoop)!;
    expect(area(cut.piece)).toBeLessThan(area(p));
    expect(cut.piece.edges!.some((e) => e.name === 'top')).toBe(true);
  });

  it('makes exact parallel lines, facings, markings and new pieces', () => {
    const p = rect();
    const par = parallelLine(p, 'bottom', 40)!;
    expect(par).toHaveLength(2);
    expect(par[0]!.y).toBeCloseTo(560, 1);
    expect(Math.abs(par[0]!.x - par[1]!.x)).toBeCloseTo(400, 1);
    const facing = facingPiece(p, par, 'bottom', { newPieceId: 'pat_facing0001' })!;
    expect(area(facing)).toBeCloseTo(400 * 40, -2);
    expect(facing.name).toContain('facing');
    const marked = addMarking(p, par, 'line', 'Topstitch');
    expect(marked.markings).toHaveLength(1);
    expect(marked.outline).toEqual(p.outline);
  });
});

describe('readDrawing — the editor guesses the intent (ADR-068)', () => {
  const p = rect();
  const ctx = { pieces: [{ piece: p, offset: { x: 1000, y: 0 } }], snapMm: 10 };
  const at = (x: number, y: number) => ({ x: x + 1000, y });

  it('a line from seam to seam across the piece → cut first', () => {
    const s = cleanStroke(wobble(at(-4, 200), at(405, 230)), 1)!;
    const r = readDrawing(s, ctx);
    expect(r.suggestions[0]!.action).toBe('cut');
    expect(r.ends).toEqual({ start: 'left', end: 'right' });
    expect(r.nodes[0]!.x).toBeCloseTo(1000, 1);
  });
  it('a line drawn past both edges is trimmed to the piece and read as a cut', () => {
    const r = readDrawing(cleanStroke([at(-150, 300), at(550, 300)], 1)!, ctx);
    expect(r.suggestions[0]!.action).toBe('cut');
    expect(r.nodes[0]!.x).toBeCloseTo(1000, 0);
    expect(r.nodes[r.nodes.length - 1]!.x).toBeCloseTo(1400, 0);
  });
  it('a small scoop on one seam → reshape (cut away) first', () => {
    const pts = Array.from({ length: 30 }, (_, i) => {
      const a = (i / 29) * Math.PI;
      return at(200 - Math.cos(a) * 60, Math.sin(a) * 50);
    });
    const r = readDrawing(cleanStroke(pts, 1)!, ctx);
    expect(r.suggestions[0]!.action).toBe('cut-away');
    expect(r.suggestions[0]!.title).toBe('Reshape the top');
  });
  it('a bump outside the piece → add', () => {
    const pts = Array.from({ length: 30 }, (_, i) => {
      const a = (i / 29) * Math.PI;
      return at(400 + Math.sin(a) * 70, 250 + Math.cos(a) * -80);
    });
    const r = readDrawing(cleanStroke(pts, 1)!, ctx);
    expect(r.suggestions[0]!.action).toBe('add');
  });
  it('a line roughly 4 cm above the hem → exact parallel line or facing', () => {
    const r = readDrawing(cleanStroke(wobble(at(40, 560), at(360, 560), 40, 1.5), 1)!, ctx);
    expect(['parallel-line', 'facing']).toContain(r.suggestions[0]!.action);
    expect(r.suggestions[0]!.meta).toMatchObject({ edge: 'bottom', distanceMm: 40 });
  });
  it('a line that stops short of the seams → finish and cut', () => {
    const r = readDrawing(cleanStroke([at(20, 300), at(380, 300)], 1)!, ctx);
    expect(r.suggestions[0]!.action).toBe('extend-cut');
    expect(r.suggestions[0]!.nodes[0]!.x).toBeCloseTo(1000, 0);
  });
  it('a circle inside → pocket mark; a shape outside every piece → new piece', () => {
    expect(readDrawing(cleanStroke(ring(1200, 300, 50), 1)!, ctx).suggestions[0]!.action).toBe(
      'pocket-mark',
    );
    expect(readDrawing(cleanStroke(ring(200, 300, 50), 1)!, ctx).suggestions[0]!.action).toBe(
      'new-piece',
    );
  });
});
