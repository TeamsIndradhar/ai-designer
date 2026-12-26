import { fabricPhotoReadingSchema } from '@ai-designer/design-ai';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { fabricSwatch, seamless, swatchRect } from './fabric.js';

/** Vertical stripes with a period, darker towards the right, as raw RGB. */
function stripes(width: number, height: number, period: number, shade = 0) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = (x % period < period / 2 ? 220 : 90) * (1 - (shade * x) / width);
      data.fill(Math.round(v), (y * width + x) * 3, (y * width + x) * 3 + 3);
    }
  return { data, width, height };
}

describe('fabric swatches (ADR-130)', () => {
  it('cuts the flat area that was read, a little inside it; else the middle of the photo', () => {
    expect(swatchRect({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, 1000, 800)).toEqual({
      left: 115,
      top: 172,
      width: 470,
      height: 376,
      read: true,
    });
    expect(swatchRect(null, 1000, 800)).toEqual({
      left: 250,
      top: 200,
      width: 500,
      height: 400,
      read: false,
    });
    // Too small to be a sample.
    expect(swatchRect({ x: 0.5, y: 0.5, w: 0.02, h: 0.02 }, 1000, 800).read).toBe(false);
  });

  it('ends the tile on a whole repeat, so the print runs on across the join', () => {
    const tile = seamless(stripes(300, 120, 28));
    expect(tile.width % 28).toBe(0);
    // Left and right of the join look like neighbours inside the cloth.
    const at = (x: number) => tile.data[(10 * tile.width + x) * 3]!;
    expect(at(0)).toBe(220);
    expect(at(tile.width - 1)).toBe(90);
  });

  it('takes out the shadow of the photo and gives the tile its real size', async () => {
    const s = stripes(400, 400, 20, 0.5);
    const photo = await sharp(s.data, { raw: { width: 400, height: 400, channels: 3 } })
      .png()
      .toBuffer();
    const reading = fabricPhotoReadingSchema.parse({
      photo: 'folded',
      flatArea: { x: 0, y: 0, w: 1, h: 1 },
      flatAreaWidthCm: 20,
    });
    const { swatch, tile } = await fabricSwatch(photo, reading);
    const { data, info } = await sharp(swatch)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const mean = (from: number, to: number) => {
      let sum = 0;
      for (let x = from; x < to; x++) sum += data[(50 * info.width + x) * info.channels]!;
      return sum / (to - from);
    };
    const right = mean(info.width - 60, info.width);
    const left = mean(0, 60);
    expect(right / left).toBeGreaterThan(0.8);
    expect(tile.href).toMatch(/^data:image\/jpeg/);
    expect(tile.widthMm).toBeGreaterThan(95);
    expect(tile.widthMm).toBeLessThanOrEqual(200);
  });
});
