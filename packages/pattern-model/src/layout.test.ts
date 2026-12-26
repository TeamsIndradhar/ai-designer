import { describe, expect, it } from 'vitest';

import { draftPattern } from './blocks/draft-pattern.js';
import { patternDesignState } from './blocks/state.js';
import { cutBounds, layoutCanvas } from './cut.js';

/** The editor's first layout (owner request R10): separated, grouped, readable. */
describe('layoutCanvas', () => {
  const set = patternDesignState(
    draftPattern({
      family: 'top',
      audience: 'men',
      size: 'L',
      garments: [{ key: 'trousers', family: 'trousers', style: { leg: 'straight' } }],
    } as Parameters<typeof draftPattern>[0]),
    { createdFrom: 'ai' },
  );
  const pieces = set.patternPieces!.map(({ canvas: _c, ...p }) => p);
  const at = layoutCanvas(pieces);
  const boxes = pieces.map((p) => {
    const b = cutBounds(p);
    const o = at.get(p.pieceId)!;
    return {
      name: p.name,
      garment: (p.draft?.template ?? '').includes('.') ? 'trousers' : 'shirt',
      x0: b.x + o.x,
      y0: b.y + o.y,
      x1: b.x + b.width + o.x,
      y1: b.y + b.height + o.y,
      size: Math.max(b.width, b.height),
    };
  });

  it('places every piece with clear space around it', () => {
    expect(boxes.length).toBeGreaterThan(6);
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        const apart =
          a.x1 + 150 <= b.x0 || b.x1 + 150 <= a.x0 || a.y1 + 150 <= b.y0 || b.y1 + 150 <= a.y0;
        expect(apart, `${a.name} / ${b.name}`).toBe(true);
      }
  });

  it('keeps each garment of a set in its own band, big pieces first', () => {
    const shirtBottom = Math.max(...boxes.filter((b) => b.garment === 'shirt').map((b) => b.y1));
    const trousersTop = Math.min(...boxes.filter((b) => b.garment === 'trousers').map((b) => b.y0));
    expect(trousersTop).toBeGreaterThan(shirtBottom + 250);
    const shirt = boxes.filter((b) => b.garment === 'shirt');
    const big = shirt.filter((b) => b.size > 450);
    const small = shirt.filter((b) => b.size <= 200);
    expect(Math.max(...big.map((b) => b.y0))).toBeLessThan(Math.min(...small.map((b) => b.y0)));
  });

  it('is about the shape of a screen, not one long column', () => {
    const w = Math.max(...boxes.map((b) => b.x1)) - Math.min(...boxes.map((b) => b.x0));
    const h = Math.max(...boxes.map((b) => b.y1)) - Math.min(...boxes.map((b) => b.y0));
    expect(w / h).toBeGreaterThan(0.5);
  });

  it('keeps pieces that already have a position', () => {
    const moved = { ...pieces[0]!, canvas: { x: 9999, y: 9999 } };
    expect(layoutCanvas([moved, ...pieces.slice(1)]).get(moved.pieceId)).toEqual({
      x: 9999,
      y: 9999,
    });
  });
});
