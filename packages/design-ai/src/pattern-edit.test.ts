import { FakeProvider } from '@ai-designer/ai';
import { type Markup, patternSpecSchema } from '@ai-designer/garment-model';
import {
  draftPattern,
  patternDesignState,
  pieceOutline,
  polygonArea,
} from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import {
  describeMarkups,
  markedPieceSvg,
  patternEditPrompt,
  proposePatternEdit,
  toPatternEditProposal,
} from './pattern-edit.js';

const state = () =>
  patternDesignState(
    draftPattern(
      patternSpecSchema.parse({
        family: 'skirt',
        audience: 'women',
        size: 'M',
        style: {},
      }),
    ),
    { createdFrom: 'user' },
  );

const markOn = (pieceId: string, m: Partial<Markup>): Markup => ({
  id: 'mk_test000001',
  kind: 'area',
  pieceId,
  points: [],
  closed: true,
  widthMm: 1.5,
  color: '#e11d48',
  fill: null,
  intent: 'remove',
  text: '',
  ...m,
});

describe('apply sketch changes with AI (ADR-082)', () => {
  it('turns marks and words into a prompt the designer never writes', () => {
    const s = state();
    const piece = s.patternPieces![0]!;
    const marks = [
      markOn(piece.pieceId, {
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 5 },
        ],
        text: 'rounder corner',
      }),
      markOn(piece.pieceId, {
        id: 'mk_test000002',
        kind: 'text',
        intent: 'note',
        closed: false,
        points: [{ x: 3, y: 3 }],
        text: 'use lace here',
      }),
    ];
    const words = describeMarkups(marks, s.patternPieces!);
    expect(words).toContain(`Mark 1 (closed area (closed) on “${piece.name}”): remove this area`);
    expect(words).toContain('“rounder corner”');
    expect(words).toContain('Mark 2 (note');
    const prompt = patternEditPrompt({
      description: 'A skirt',
      pieces: s.patternPieces!,
      markups: marks,
      note: 'keep the waist',
    });
    expect(prompt).toContain('The designer adds: “keep the waist”');
    expect(prompt).toContain('<<<DATA');
    expect(markedPieceSvg(piece, marks, new Map([[marks[0]!.id, 1]]))).toContain('<svg');
  });

  it('proposes the changed pieces (fake AI follows the drawing) and checks the answer', async () => {
    const s = state();
    const piece = s.patternPieces![0]!;
    // A bite out of the first corner of the outline.
    const c = pieceOutline(piece)[0]!;
    const area = [
      { x: c.x - 25, y: c.y - 25 },
      { x: c.x + 30, y: c.y - 25 },
      { x: c.x + 30, y: c.y + 30 },
      { x: c.x - 25, y: c.y + 30 },
    ];
    const marks = [markOn(piece.pieceId, { points: area })];
    const proposal = await proposePatternEdit(
      { description: null, pieces: s.patternPieces!, markups: marks, note: '' },
      [],
      { provider: new FakeProvider(fakeResponders) },
    );
    expect(proposal.pieces).toHaveLength(1);
    expect(proposal.pieces[0]!.pieceId).toBe(piece.pieceId);
    expect(proposal.pieces[0]!.areaChangeMm2).toBeLessThan(-500);
    expect(proposal.markupIds).toEqual(['mk_test000001']);
    // Seam names survive.
    expect(proposal.pieces[0]!.path.some((n) => n.seg)).toBe(true);

    // A piece the design does not have, or a blown-up outline, is refused with a warning.
    const before = Math.abs(polygonArea(pieceOutline(piece)));
    const bad = toPatternEditProposal(s.patternPieces!, marks, {
      summary: '',
      pieces: [
        {
          pieceId: 'pat_nope',
          points: [
            { x: 0, y: 0, edge: '' },
            { x: 1, y: 0, edge: '' },
            { x: 1, y: 1, edge: '' },
          ],
          why: '',
        },
        {
          pieceId: piece.pieceId,
          points: [
            { x: 0, y: 0, edge: '' },
            { x: 9000, y: 0, edge: '' },
            { x: 9000, y: 9000, edge: '' },
          ],
          why: '',
        },
      ],
      warnings: [],
    });
    expect(before).toBeGreaterThan(0);
    expect(bad.pieces).toHaveLength(0);
    expect(bad.warnings.join(' ')).toMatch(/not in the design.*not usable/);
  });
});
