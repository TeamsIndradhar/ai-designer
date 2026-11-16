import { validateDesignState } from '@ai-designer/garment-model';
import { describe, expect, it } from 'vitest';

import { seamChecks } from './checks.js';
import { draftPattern } from './draft-pattern.js';
import { CASES } from './matrix.fixture.js';
import { patternDesignState } from './state.js';

describe('garment families and details (ADR-061)', () => {
  for (const [name, spec, expected] of CASES)
    it(`drafts: ${name}`, () => {
      const draft = draftPattern(spec);
      const state = patternDesignState(draft, { createdFrom: 'ai' });
      const errors = validateDesignState(state).findings.filter((f) => f.outcome === 'error');
      expect(errors).toEqual([]);
      const names = state.patternPieces!.map((p) => p.name);
      for (const n of expected) expect(names, `missing ${n}`).toContain(n);
      const bad = seamChecks(state.patternPieces!, state.patternSpec).filter(
        (c) => c.status === 'error',
      );
      expect(bad).toEqual([]);
      for (const p of state.patternPieces!) {
        expect(p.outline.length).toBeGreaterThanOrEqual(3);
        expect(p.outline.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
      }
    });

  it('drafts a set as one design with a set garment per garment', () => {
    const draft = draftPattern(CASES[0]![1]);
    expect(draft.rootName).toBe('Shirt + Shorts set');
    const state = patternDesignState(draft, { createdFrom: 'ai' });
    const groups = state.components.filter((c) => c.componentType === 'set_garment');
    expect(groups.map((g) => g.displayName)).toEqual(['Shirt', 'Shorts']);
    const checks = seamChecks(state.patternPieces!, state.patternSpec);
    expect(checks.some((c) => c.label.startsWith('Shirt: '))).toBe(true);
    expect(checks.some((c) => c.label.startsWith('Shorts: Waist'))).toBe(true);
  });
});
