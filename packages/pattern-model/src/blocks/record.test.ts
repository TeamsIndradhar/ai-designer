import type { PatternPiece, PatternSpec, PatternSpecInput } from '@ai-designer/garment-model';
import { patternSpecSchema } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { addFullness, dartsOf, moveDart } from '../cad/construct.js';
import { nodesFromPolyline, polygonArea, splitPiece } from '../cad/ops.js';

import { draftPattern } from './draft-pattern.js';
import { edgeLength, edgePoints } from './geom.js';
import { recordStep } from './record.js';
import { draftToState } from './state.js';

/** G5 part 3 (ADR-111): a hand edit kept as a recipe step replays like the edit. */

const spec = (input: PatternSpecInput): PatternSpec => patternSpecSchema.parse(input);
const blouse = spec({
  family: 'top',
  audience: 'women',
  size: 'M',
  style: { topType: 'blouse', sleeve: 'short', closure: 'back_zip' },
});
const pieces = (s: PatternSpec) => draftToState(null, draftPattern(s)).patternPieces;
const tpl = (ps: PatternPiece[], t: string) => ps.find((p) => p.draft?.template === t)!;
const area = (p: PatternPiece) => Math.abs(polygonArea(p.outline));
const along = (p: PatternPiece, edge: string, f: number) => {
  const pts = edgePoints(
    p.outline,
    p.edges!.find((e) => e.name === edge)!,
  );
  return pts[Math.round((pts.length - 1) * f)]!;
};

describe('recording hand edits as recipe steps (ADR-111)', () => {
  it('keeps a cut as a style line that replays on every size', () => {
    const ps = pieces(blouse);
    const front = tpl(ps, 'front');
    const a = along(front, 'armhole', 0.5);
    const b = along(front, 'cf', 0.7);
    const cut = splitPiece(front, nodesFromPolyline([a, b]), {
      seamName: 'style_seam_1',
      newPieceId: 'x',
      newName: 'Yoke',
    })!;
    const r = recordStep(blouse, ps, {
      op: 'style_line',
      pieceId: front.pieceId,
      stroke: [a, b],
      name: 'Yoke',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step).toMatchObject({ id: 'e1', op: 'style_line', piece: 'front', source: 'user' });
    const again = pieces(r.spec);
    const part = tpl(again, 'front~e1');
    expect(Math.abs(area(part) - area(cut.added)) / area(cut.added)).toBeLessThan(0.03);
    // On a bigger size the recorded yoke grows with the body.
    const big = pieces({ ...r.spec, size: 'XXL' });
    expect(area(tpl(big, 'front~e1'))).toBeGreaterThan(area(part));
  });

  it('keeps a dart move and added fullness', () => {
    const ps = pieces(blouse);
    const front = tpl(ps, 'front');
    const bust = dartsOf(front).findIndex((d) => d.edge === 'side');
    const to = along(front, 'shoulder', 0.5);
    const r = recordStep(blouse, ps, {
      op: 'move_dart',
      pieceId: front.pieceId,
      dart: bust,
      to,
      fraction: 1,
    });
    expect(r.ok && r.step.op === 'move_dart' && 'seam' in r.step.to && r.step.to.seam).toBe(
      'shoulder',
    );
    const moved = moveDart(front, bust, to)!;
    if (!r.ok) return;
    const replay = tpl(pieces(r.spec), 'front');
    expect(Math.abs(area(replay) - area(moved))).toBeLessThan(area(moved) * 0.02);

    const back = tpl(ps, 'back');
    const f = recordStep(blouse, ps, {
      op: 'add_fullness',
      pieceId: back.pieceId,
      seam: 'hem',
      amountMm: 120,
      slashes: 1,
    });
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    const hand = addFullness(back, 'hem', 120, 1)!;
    const e = (p: PatternPiece) =>
      edgeLength(
        p.outline,
        p.edges!.find((x) => x.name === 'hem')!,
      );
    expect(Math.abs(e(tpl(pieces(f.spec), 'back')) - e(hand))).toBeLessThan(10);
  });

  it('refuses a piece already edited by hand, and a step that does not replay', () => {
    const ps = pieces(blouse);
    const front = { ...tpl(ps, 'front'), source: 'user' as const };
    const r = recordStep(blouse, [front], { op: 'unfold', pieceId: front.pieceId });
    expect(r).toEqual({ ok: false, reason: 'the piece had been edited by hand before' });
    const bad = recordStep(blouse, ps, {
      op: 'add_fullness',
      pieceId: tpl(ps, 'front').pieceId,
      seam: 'nothere',
      amountMm: 50,
      slashes: 1,
    });
    expect(bad.ok).toBe(false);
  });

  it('records on a garment of a set, in that garment’s recipe', () => {
    const set = spec({
      family: 'top',
      audience: 'women',
      size: 'M',
      style: { topType: 'blouse' },
      garments: [{ key: 'skirt', family: 'skirt', style: { skirt: 'a_line' } }],
    });
    const ps = pieces(set);
    const sf = tpl(ps, 'skirt.skirt_front');
    const r = recordStep(set, ps, { op: 'unfold', pieceId: sf.pieceId });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.garment).toBe('skirt');
    expect(r.spec.garments[0]!.style.recipe).toHaveLength(1);
    expect(r.spec.style.recipe).toBeUndefined();
    expect(tpl(pieces(r.spec), 'skirt.skirt_front').foldLine).toBeNull();
  });
});
