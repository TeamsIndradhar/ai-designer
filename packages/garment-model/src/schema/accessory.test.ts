import { describe, expect, it } from 'vitest';

import { accessoryClass, accessoryClasses, trimAccessory } from './accessory.js';
import { materialSchema } from './material.js';

describe('accessory classes', () => {
  it('a class decides the unit and how it is marked', () => {
    expect(accessoryClass({ type: 'trim', accessory: 'lace' })).toMatchObject({ mark: 'trim' });
    expect(accessoryClass({ type: 'other', accessory: 'hook' })).toMatchObject({ mark: 'button' });
    expect(accessoryClass({ type: 'zip' })).toBeNull();
    expect(accessoryClass({ type: 'button' })?.id).toBe('button');
  });

  it('own kinds go along a seam per metre, in a box per piece', () => {
    expect(accessoryClass({ type: 'trim', accessory: 'Gota' })).toMatchObject({
      label: 'Gota',
      mark: 'trim',
    });
    const mirror = accessoryClass({ type: 'other', accessory: 'Mirrors' });
    expect(mirror).toMatchObject({ mark: 'motif', markLabel: 'accessory: Mirrors' });
    const all = accessoryClasses([
      { type: 'other', accessory: 'Mirrors' },
      { type: 'other', accessory: 'Mirrors' },
      { type: 'button' },
    ]);
    expect(all.filter((c) => c.label === 'Mirrors')).toHaveLength(1);
  });

  it('files trims by their kind and keeps the class on the material', () => {
    expect(trimAccessory('lace_insert')).toBe('lace');
    expect(trimAccessory('ric_rac')).toBe('braid');
    expect(trimAccessory('velvet_ribbon')).toBe('ribbon');
    const m = materialSchema.parse({
      id: 'mtl_abc123',
      type: 'other',
      name: 'Rose',
      accessory: 'embroidery',
    });
    expect(m.accessory).toBe('embroidery');
  });
});
