import { materialSchema, patternSpecSchema } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, withSurface } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import {
  fabricPhotoReadingSchema,
  fabricUses,
  lookFingerprint,
  withCurrentMaterials,
} from './fabric.js';
import { lookPrompt } from './look.js';
import { patternFlatViews } from './techpack-surface.js';

const design = (picture: string | null = 'ast_new') => {
  const material = materialSchema.parse({
    id: 'mtl_buti123456',
    type: 'fabric',
    name: 'Indigo buti',
    composition: '100% cotton',
    assetIds: picture ? [picture, 'ast_close'] : [],
  });
  let spec = patternSpecSchema.parse({
    family: 'top',
    audience: 'women',
    size: 'M',
    style: { topType: 'shirt', collar: 'shirt', closure: 'front_buttons', sleeve: 'long' },
  });
  // Chosen before the picture was added: the surface has no picture yet.
  spec = withSurface(spec, 'main', null, { materialId: material.id, fabricName: 'Old name' });
  return {
    ...patternDesignState(draftPattern(spec), { createdFrom: 'ai' }),
    materials: [material],
  };
};

const reading = fabricPhotoReadingSchema.parse({
  photo: 'folded',
  ignore: ['two fold lines', 'price tag'],
  flatArea: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
  colors: ['indigo', 'off-white'],
  print: 'small off-white flowers',
  repeatWidthCm: 4,
  repeatHeightCm: 5,
  weave: 'plain weave',
  drape: 'soft',
});

describe('fabrics of the pictures (ADR-130)', () => {
  it('uses the picture the material has now, not the one from when it was chosen', () => {
    const s = design();
    expect(fabricUses(s)).toEqual([]);
    expect(fabricUses(withCurrentMaterials(s))).toEqual([
      {
        assetId: 'ast_new',
        more: ['ast_close'],
        name: 'Indigo buti',
        notes: '100% cotton',
        where: 'whole garment',
      },
    ]);
  });

  it('accepts an incomplete or odd reading', () => {
    expect(
      fabricPhotoReadingSchema.parse({ flatAreaWidthCm: -4, groundHex: 'blue', weave: null }),
    ).toMatchObject({ flatArea: null, flatAreaWidthCm: null, groundHex: null, weave: '' });
  });

  it('tells the image model what the cloth is and never to repeat the photo', () => {
    const p = lookPrompt('front', {
      state: withCurrentMaterials(design()),
      style: 'model',
      reference: null,
      colours: {
        flat: true,
        fabrics: 2,
        cloth: [
          {
            name: 'Indigo buti',
            where: 'whole garment',
            reading,
            pictures: ['swatch', 'photo'],
          },
        ],
      },
      closures: { buttons: { name: 'Shell', picture: true } },
    });
    expect(p).toContain('Reference image 3 is a FABRIC SWATCH of Indigo buti');
    expect(p).toContain('Reference image 4 is a PHOTO of Indigo buti (whole garment), folded');
    expect(p).toContain('Reference image 5 is the BUTTONS');
    expect(p).toContain('one repeat measures about 4 × 5 cm');
    expect(p).toContain('In its photo, ignore: two fold lines, price tag.');
    expect(p).toContain('never repeat it as squares, tiles or patches');
    expect(p).toContain('Take only WHICH PART');
    const sketch = lookPrompt('front', { state: design(), style: 'sketch', reference: null });
    expect(sketch).not.toContain('FABRIC —');
  });

  it('paints the flats with the swatch at its real size', () => {
    const svg = patternFlatViews(withCurrentMaterials(design()), () => ({
      href: 'data:image/jpeg;base64,x',
      widthMm: 168,
      heightMm: 42,
    }))[0]!.svg;
    expect(svg).toMatch(/<pattern [^>]*width="168" height="42"/);
  });

  it('knows when a finished look no longer shows the design', () => {
    const a = design();
    const priced = { ...a, materials: a.materials.map((m) => ({ ...m, price: 240 })) };
    expect(lookFingerprint(priced)).toBe(lookFingerprint(a));
    expect(lookFingerprint(design('ast_other'))).not.toBe(lookFingerprint(a));
    const longer = {
      ...a,
      patternPieces: a.patternPieces!.map((p, i) => (i ? p : { ...p, cutQuantity: 9 })),
    };
    expect(lookFingerprint(longer)).not.toBe(lookFingerprint(a));
  });
});
