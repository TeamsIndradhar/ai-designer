import { describe, expect, it } from 'vitest';

import { addSize, cmToMm, mmToCm, rowsOf, standardTable, tableProblems } from './size-table';

describe('size tables (U4, ADR-117)', () => {
  it('lists every size of a standard with its measurements', () => {
    const uk = standardTable('women', 'uk');
    expect(uk.length).toBeGreaterThan(5);
    expect(uk.every((c) => (c.body.bust ?? 0) > 0 && (c.body.hip ?? 0) > 0)).toBe(true);
    // Bigger sizes have a bigger bust.
    expect(uk[uk.length - 1]!.body.bust!).toBeGreaterThan(uk[0]!.body.bust!);
    expect(rowsOf(uk)).toContain('waist');
  });

  it('converts centimetres and adds a size as a copy of the last', () => {
    expect(mmToCm(925)).toBe('92.5');
    expect(cmToMm('92,5')).toBe(925);
    expect(cmToMm('')).toBeUndefined();
    const t = standardTable('men', 'intl');
    const more = addSize(t);
    expect(more).toHaveLength(t.length + 1);
    expect(more.at(-1)!.body).toEqual(t.at(-1)!.body);
    expect(more.at(-1)!.body).not.toBe(t.at(-1)!.body);
  });

  it('says what stops a chart from being saved', () => {
    const t = standardTable('women', 'intl');
    expect(tableProblems('My sizes', t)).toEqual([]);
    expect(tableProblems('', t)).toContain('Give the size chart a name.');
    expect(tableProblems('x', [...t, { ...t[0]! }])).toContain('Two sizes have the same name.');
    expect(tableProblems('x', [{ label: ' ', body: {} }])).toContain('Every size needs a name.');
  });
});
