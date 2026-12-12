import { describe, expect, it } from 'vitest';

import { defaultTreatment, designReadingSchema, normalizeReading } from './reading.js';
import {
  detailsPrompt,
  type SketchClassification,
  sketchDetailsSchema,
  specFromSketch,
} from './sketch.js';

/**
 * Owner report (2026-12-01): line sketches were right but the patterns wrong — a column gown
 * drafted with a waist seam and a gathered skirt, a knee-length sherwani drafted to the hip, drapes
 * and insets turned into traced pieces. Cases rebuilt from those real readings.
 */
const reading = normalizeReading(
  designReadingSchema.parse({
    look: { label: 'Draped capelet column evening gown', gender: 'female' },
    elements: [
      {
        key: 'gown_base',
        name: 'Base Column Gown',
        kind: 'constructed_garment',
        type: 'fitted floor-length gown',
        engineType: 'gown',
        engineFit: 0.88,
        description: 'Form-fitting floor-length column gown with long fitted sleeves.',
        measurementsMm: { total_length: 1550, sleeve_length: 620, hip_circ: 940 },
      },
      {
        key: 'capelet',
        name: 'Gathered Shoulder Capelet',
        kind: 'draped_textile',
        type: 'draped capelet wrap',
        parentKey: 'gown_base',
        relations: [{ kind: 'layered_over', target: 'gown_base' }],
      },
      {
        key: 'ruching',
        name: 'Ruched Hip and Cascading Center Drape',
        kind: 'draped_textile',
        relations: [{ kind: 'layered_over', target: 'gown_base' }],
      },
      {
        key: 'sherwani',
        name: 'Asymmetric Bandhgala Sherwani',
        kind: 'constructed_garment',
        type: 'achkan jacket',
        engineType: 'coat',
        engineFit: 0.75,
        measurementsMm: { length_right: 920, length_left_drop: 980, sleeve_length: 650 },
      },
      {
        key: 'inset',
        name: 'Asymmetric Pleated Skirt Inset',
        kind: 'panel_or_overlay',
        parentKey: 'sherwani',
        relations: [{ kind: 'emerges_from', target: 'sherwani' }],
      },
      {
        key: 'trousers',
        name: 'Matching Tailored Trousers',
        kind: 'constructed_garment',
        engineType: 'trousers',
        engineFit: 0.9,
        measurementsMm: { outseam: 1020, inseam: 780 },
      },
    ],
  }),
);
const el = (key: string) => reading.elements.find((e) => e.key === key)!;
const cls = (type: string, section: string, label: string): SketchClassification =>
  ({
    gender: 'female',
    ageGroup: 'adult',
    ageYears: null,
    sections: [section],
    garments: [{ type, section, label, confidence: 0.8 }],
    label,
    views: [],
    confidence: 0.8,
    description: '',
  }) as SketchClassification;

describe('patterns follow the design reading (owner report 2026-12-01)', () => {
  it('drapes, ruching and insets sewn on a garment stay notes, not wrong traced pieces', () => {
    expect(defaultTreatment(el('capelet'))).toBe('note');
    expect(defaultTreatment(el('ruching'))).toBe('note');
    expect(defaultTreatment(el('inset'))).toBe('note');
    expect(defaultTreatment(el('gown_base'))).toBe('draft');
  });

  it('the checklist prompt carries the reading and the consistency rules', () => {
    const p = detailsPrompt(cls('gown', 'full', 'Base Column Gown'), [el('gown_base')]);
    expect(p).toMatch(/Designer reading of this garment: fitted floor-length gown/);
    expect(p).toMatch(/total length 1550 mm/);
    expect(p).toMatch(/waistSeam false and skirt straight or pencil/);
    expect(detailsPrompt(cls('gown', 'full', 'Gown'))).not.toMatch(/Designer reading/);
  });

  it('lengths measured by the reading reach the pattern', () => {
    const none = sketchDetailsSchema.parse({ garments: [{ index: 0, style: { sleeve: 'long' } }] });
    const gown = specFromSketch(
      cls('gown', 'full', 'Base Column Gown'),
      none,
      { audience: 'women', size: 'M' },
      [el('gown_base')],
    );
    expect(gown.spec.style.sleeveLengthMm).toBe(620);
    expect(gown.spec.style.lengthMm).toBeGreaterThan(900);
    const coat = specFromSketch(
      cls('coat', 'upper', 'Asymmetric Bandhgala Sherwani'),
      none,
      { audience: 'men', size: 'M' },
      [el('sherwani')],
    );
    expect(coat.spec.style.lengthMm).toBe(920);
    expect(coat.fromSketch['main']).toContain('lengthMm');
    const trousers = specFromSketch(
      cls('trousers', 'lower', 'Matching Tailored Trousers'),
      sketchDetailsSchema.parse({ garments: [{ index: 0, style: {} }] }),
      { audience: 'men', size: 'M' },
      [el('trousers')],
    );
    expect(trousers.spec.style.lengthMm).toBe(1020);
  });
});
