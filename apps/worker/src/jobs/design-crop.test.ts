import { describe, expect, it } from 'vitest';

import { designCropRect } from './ai-studio.js';

describe('design sheet crop (G2, ADR-103)', () => {
  it('cuts the box with a 3 % margin, clamped to the image', () => {
    expect(designCropRect({ x: 0.35, y: 0.05, w: 0.3, h: 0.9 }, 1000, 2000)).toEqual({
      left: 320,
      top: 40,
      width: 360,
      height: 1920,
    });
    expect(designCropRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 1000, 1000)).toEqual({
      left: 870,
      top: 870,
      width: 130,
      height: 130,
    });
  });

  it('refuses a box too small to read', () => {
    expect(designCropRect({ x: 0.5, y: 0.5, w: 0.02, h: 0.02 }, 200, 200)).toBeNull();
  });
});
