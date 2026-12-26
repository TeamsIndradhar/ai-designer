import { describe, expect, it } from 'vitest';

import { draftPattern } from './blocks/draft-pattern.js';
import { patternDesignState } from './blocks/state.js';
import {
  overviewBoxes,
  overviewPlan,
  overviewPrintHtml,
  overviewSheetSvg,
} from './cad/overview.js';

/** Pattern overview on A4 (owner request R1): few sheets, readable, nothing overlapping. */
const pieces = (spec: Parameters<typeof draftPattern>[0]) =>
  patternDesignState(draftPattern(spec), { createdFrom: 'ai' }).patternPieces!;

describe('pattern overview (A4)', () => {
  const shirt = pieces({
    family: 'top',
    audience: 'men',
    size: 'L',
    style: { collar: 'shirt', cuff: 'shirt', closure: 'front_buttons' },
  } as Parameters<typeof draftPattern>[0]);

  it('fits a shirt on at most three A4 sheets at one round scale', () => {
    const plan = overviewPlan(shirt);
    expect(plan.sheets.length).toBeLessThanOrEqual(3);
    expect(plan.scaleLabel).toMatch(/^1:\d+$/);
    expect(plan.sheets.flat()).toHaveLength(shirt.length);
  });

  it('keeps every piece box inside the sheet and apart from the others', () => {
    const plan = overviewPlan(shirt);
    const boxes = overviewBoxes(plan);
    for (const b of boxes) {
      expect(b.x0).toBeGreaterThanOrEqual(0);
      expect(b.x1).toBeLessThanOrEqual(plan.area.w + 0.01);
      expect(b.y1).toBeLessThanOrEqual(plan.area.h + 0.01);
    }
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        if (a.sheet === b.sheet)
          expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
  });

  it('prints names, cut quantities, sizes and seam lengths at 7 pt or more', () => {
    const plan = overviewPlan(shirt);
    const svg = overviewSheetSvg(plan, 0, { title: 'Shirt', subtitle: 'Size L' });
    const sizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(7 * 0.3528 - 0.01);
    expect(svg).toMatch(/Cut \d/);
    expect(svg).toMatch(/\d+\.\d × \d+\.\d cm/);
    expect(svg).toContain(`Scale ${plan.scaleLabel}`);
    expect(svg).toContain('10 cm at scale');
    expect(svg).toContain('Sheet 1 of');
  });

  it('chooses fewer sheets with a smaller scale when asked for at most one', () => {
    const three = overviewPlan(shirt, { maxSheets: 3 });
    const one = overviewPlan(shirt, { maxSheets: 1 });
    expect(one.sheets.length).toBe(1);
    expect(one.scale).toBeLessThanOrEqual(three.scale);
  });

  it('makes one printable page per sheet', () => {
    const html = overviewPrintHtml(shirt, { title: 'Shirt' });
    expect((html.match(/class="page"/g) ?? []).length).toBe(overviewPlan(shirt).sheets.length);
    expect(html).toContain('@page{size:');
  });
});
