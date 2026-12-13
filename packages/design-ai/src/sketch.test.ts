import { FakeProvider } from '@ai-designer/ai';
import { validateDesignState } from '@ai-designer/garment-model';
import { draftPattern, patternDesignState, seamChecks } from '@ai-designer/pattern-model';
import { describe, expect, it } from 'vitest';

import { fakeResponders } from './fake-responders.js';
import {
  classifySketch,
  detailsPrompt,
  isDesignSheet,
  readSketch,
  sketchClassificationSchema,
  sketchDetailsSchema,
  specFromSketch,
} from './sketch.js';
import { techPackHtml } from './techpack-html.js';
import { buildTechPack } from './techpack.js';

const png = { mediaType: 'image/png' as const, data: new Uint8Array([137, 80, 78, 71]) };

describe('sketch → pattern (ADR-058)', () => {
  it('reads a sketch into a pattern spec that drafts a sewable pattern', async () => {
    const r = await readSketch(
      { images: [png], audience: 'girls', size: '8y' },
      { provider: new FakeProvider(fakeResponders) },
    );
    expect(r.spec).toMatchObject({
      family: 'dress',
      audience: 'girls',
      size: '8y',
      style: { collar: 'peter_pan', sleeveStyle: 'puff', skirt: 'gathered' },
    });
    expect(r.fromSketch['main']).toContain('collar');
    expect(r.unsure['main']).toEqual(['closure']);
    expect(r.notes.join(' ')).toMatch(/Bow/);
    const draft = draftPattern(r.spec);
    const state = patternDesignState(draft, {
      sources: [{ assetId: 'a1', role: 'sketch', label: 'Sketch' }],
    });
    expect(validateDesignState(state).findings.filter((f) => f.outcome === 'error')).toEqual([]);
    expect(
      seamChecks(state.patternPieces!, state.patternSpec).every((c) => c.status === 'ok'),
    ).toBe(true);
    // Component 3: the tech pack documents the pattern.
    const doc = buildTechPack({
      state,
      header: {
        designName: 'Party dress',
        designDisplayId: 'DSN-1',
        revisionLabel: 'R001',
        revisionId: 'r',
        projectName: 'P',
        generatedAt: '2026-11-04T10:00:00Z',
        provider: 'fake',
      },
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
    });
    expect(doc.pattern).toMatchObject({ family: 'dress', size: '8y' });
    expect(doc.measurements.some((m) => m.source.startsWith('Size chart'))).toBe(true);
    expect(doc.patterns.pieces.length).toBe(state.patternPieces!.length);
    const html = techPackHtml(doc, () => null);
    // ADR-085: few pages — the style is on the overview page, no specification or views pages.
    expect(html).not.toContain('<h2>Specification</h2>');
    expect(html).not.toContain('Garment views');
    expect(html).toContain('<h3>Style</h3>');
    expect(html).toContain('Bill of materials');
    // Pattern overview with sizes (owner request R1), then the cutting list.
    expect(html).toContain('Cutting list');
    expect(doc.patterns.overview!.sheets.length).toBeLessThanOrEqual(2);
    expect(doc.patterns.overview!.scaleLabel).toMatch(/^1:\d+$/);
    expect(html).toContain('data-testid="overview-sheet"');
    expect(html).toMatch(/\d+\.\d × \d+\.\d cm/);
    // ADR-067: a size chart (one size by default); no ids, sources or AI processing record.
    expect(doc.sizing).toMatchObject({ standard: 'International', baseSize: '8y', sizes: ['8y'] });
    expect(html).toContain('Size chart — International');
    expect(html.replace(/<svg[\s\S]*?<\/svg>/g, '')).not.toContain('pat_');
    expect(html).not.toContain('AI processing record');
    // Graded size range in UK sizes for the same girl's dress.
    const graded = buildTechPack({
      state,
      header: {
        designName: 'Party dress',
        designDisplayId: 'DSN-1',
        revisionLabel: 'R001',
        revisionId: 'r',
        projectName: 'P',
        generatedAt: '2026-11-04T10:00:00Z',
        provider: 'fake',
      },
      artifacts: new Map(),
      text: null,
      views: [],
      componentImages: {},
      sizing: { system: 'uk', baseSize: '7-8y', sizes: ['5-6y', '7-8y', '9-10y'] },
    }).sizing!;
    expect(graded.sizes).toEqual(['5-6y', '7-8y', '9-10y']);
    const chest = graded.pom.find((p) => p.label.startsWith('Bust / chest'))!;
    expect(chest.values[0]!).toBeLessThan(chest.values[1]!);
    expect(chest.values[1]!).toBeLessThan(chest.values[2]!);
    const height = graded.body.find((b) => b.label === 'Height');
    expect(height?.values).toEqual([1160, 1280, 1400]);
    expect(graded.pom.map((p) => p.label)).toContain('Hem width (all round)');
    // ADR-060: cutting layout drives the yardage; sewing order comes from the parts.
    expect(doc.patterns.markers[0]).toMatchObject({ fabricRole: 'main', fabricWidthMm: 1500 });
    expect(doc.patterns.markers[0]!.lengthMm).toBeGreaterThan(400);
    expect(doc.bom.find((b) => b.item === 'Main fabric')?.notes).toMatch(/cutting layout/);
    expect(doc.construction.steps.map((s) => s.title)).toContain('Set in sleeves');
    expect(doc.patterns.pieces.some((p) => p.allowanceNotes.some((n) => /hem 30 mm/.test(n)))).toBe(
      true,
    );
    expect(html).toContain('<h2>Cutting layout</h2>');
    expect(html).toMatch(/main: \d+ pieces on 150 cm fabric/i);
    expect(html).not.toContain('class="piece"');
  });

  it('reads a shirt and shorts as a set with every bottom detail (sample 01)', async () => {
    const r = await readSketch(
      { images: [png], garmentHint: 'shirt and shorts set' },
      { provider: new FakeProvider(fakeResponders) },
    );
    expect(r.classification.garments.map((g) => g.type)).toEqual(['shirt', 'shorts']);
    expect(r.spec).toMatchObject({
      family: 'top',
      audience: 'boys',
      size: '8y',
      style: { topType: 'shirt', collar: 'shirt', placket: 'separate', sleeve: 'short' },
      garments: [
        {
          key: 'shorts',
          family: 'trousers',
          style: {
            length: 'above_knee',
            waistband: true,
            waistbandType: 'fitted',
            beltLoops: 6,
            closure: 'fly_zip',
            pockets: 'slant',
            backPockets: 'patch',
          },
        },
      ],
    });
    expect(r.unsure['shorts']).toContain('backPockets');
    const state = patternDesignState(draftPattern(r.spec), { createdFrom: 'ai' });
    const names = state.patternPieces!.map((p) => p.name);
    for (const n of [
      'Collar stand',
      'Button placket',
      'Waistband',
      'Belt loop strip',
      'Fly facing',
      'Side front (pocket facing)',
      'Back patch pocket',
    ])
      expect(names).toContain(n);
    expect(names).not.toContain('Skirt front');
    expect(validateDesignState(state).findings.filter((f) => f.outcome === 'error')).toEqual([]);
  });

  it('is tolerant: unknown values become null, odd combinations are fixed', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'Man',
      ageGroup: 'grown-up',
      garments: [{ type: 'Shirt', section: 'top' }],
      label: 'Shirt',
    });
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: {
            collar: 'shirt',
            closure: 'back zip',
            sleeve: 'LONG',
            neckline: 'twisted_drape',
            beltLoops: 'many',
          },
        },
      ],
    });
    expect(d.garments[0]!.style.neckline).toBeNull();
    const { spec, notes } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec).toMatchObject({
      family: 'top',
      audience: 'men',
      size: 'L',
      style: { closure: 'front_buttons', sleeve: 'long' },
    });
    expect(notes.join(' ')).toMatch(/front opening/);
  });

  it('maps garment words and ages: half pants → shorts, a 6-year-old girl → girls 6y', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'girl',
      ageGroup: 'child',
      ageYears: 6.4,
      garments: [{ type: 'half pants', section: 'lower', label: 'Half pants' }],
      label: 'Shorts',
    });
    expect(c.garments[0]!.type).toBe('shorts');
    const { spec } = specFromSketch(c, sketchDetailsSchema.parse({}), {
      audience: null,
      size: null,
    });
    expect(spec).toMatchObject({
      family: 'trousers',
      audience: 'girls',
      size: '6y',
      style: { length: 'above_knee' },
    });
  });
});

describe('reading designer inputs (G2, ADR-103)', () => {
  const provider = () => new FakeProvider(fakeResponders);

  it('returns structured leftovers: feature, where and how to make it', async () => {
    const r = await readSketch({ images: [png], audience: 'girls' }, { provider: provider() });
    expect(r.garments[0]!.unsupported).toEqual([
      { feature: 'Bow at the back waist', where: 'centre back waist', suggestion: 'trim' },
    ]);
    expect(r.reading.unsupported).toEqual([
      expect.objectContaining({ feature: 'Bow at the back waist', garment: expect.any(String) }),
    ]);
    // Older readers still see the feature names.
    expect(r.reading.details).toEqual(['Bow at the back waist']);
    expect(r.reading.figure).toBe('realistic');
  });

  it('parses leftovers tolerantly and keeps free-text details from older answers', () => {
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          details: ['Embroidered hem'],
          unsupported: [
            'Train',
            { feature: 'Asymmetric hem', where: 'hem', suggestion: 'Reshape hem' },
            { feature: 'Cape', suggestion: 'origami' },
            { where: 'nowhere' },
          ],
        },
      ],
    });
    expect(d.garments[0]!.unsupported).toEqual([
      { feature: 'Train', where: '', suggestion: 'by_hand' },
      { feature: 'Asymmetric hem', where: 'hem', suggestion: 'reshape_hem' },
      { feature: 'Cape', where: '', suggestion: 'by_hand' },
    ]);
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'gown', section: 'full', label: 'Gown' }],
      label: 'Gown',
    });
    const out = specFromSketch(c, d, { audience: null, size: null });
    expect(out.garments[0]!.details).toEqual([
      'Train',
      'Asymmetric hem',
      'Cape',
      'Embroidered hem',
    ]);
    expect(out.notes.join(' ')).toMatch(/not drafted \(add by hand\): Train; Asymmetric hem/);
  });

  it('does not read age from a dress form, croquis or stylised figure', async () => {
    const r = await readSketch(
      { images: [png], garmentHint: 'gown on a dress form' },
      { provider: provider() },
    );
    expect(r.classification).toMatchObject({ figure: 'dress_form', ageGroup: 'child' });
    expect(r.spec.audience).toBe('women');
    expect(r.notes.join(' ')).toMatch(/dress form.*read as adult/i);
    // A realistic figure keeps the age reading; the user's choice always wins.
    const kid = await readSketch({ images: [png] }, { provider: provider() });
    expect(kid.spec).toMatchObject({ audience: 'girls', size: '8y' });
    const chosen = await readSketch(
      { images: [png], garmentHint: 'chibi dress', audience: 'girls' },
      { provider: provider() },
    );
    expect(chosen.spec.audience).toBe('girls');
    expect(chosen.notes.join(' ')).not.toMatch(/read as adult/);
  });

  it('keeps children for child-only garment types on any figure', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      ageGroup: 'child',
      ageYears: 6,
      figure: 'flat drawing',
      garments: [{ type: 'frock', section: 'full', label: 'Frock' }],
      label: 'Frock',
    });
    expect(c.figure).toBe('flat');
    const { spec } = specFromSketch(c, sketchDetailsSchema.parse({}), {
      audience: null,
      size: null,
    });
    expect(spec).toMatchObject({ audience: 'girls', size: '6y' });
  });

  it('finds the designs of a design sheet, then reads one cropped design', async () => {
    const c = await classifySketch(
      { images: [png], garmentHint: 'design sheet' },
      { provider: provider() },
    );
    expect(isDesignSheet(c)).toBe(true);
    expect(c.designs.map((d) => d.label)).toEqual([
      'Strapless mini',
      'Halter midi',
      'One-shoulder gown',
    ]);
    expect(c.designs[1]!.box).toEqual({ x: 0.35, y: 0.05, w: 0.3, h: 0.9 });
    const one = await readSketch(
      { images: [png], garmentHint: 'design sheet', design: 'Halter midi' },
      { provider: provider() },
    );
    expect(one.classification.designs).toEqual([]);
    expect(one.reading.design).toBe('Halter midi');
    // A single design is not a sheet; pass 1 can be reused for pass 2.
    const single = await classifySketch({ images: [png] }, { provider: provider() });
    expect(isDesignSheet(single)).toBe(false);
    const tasks: string[] = [];
    const counting = new FakeProvider({
      ...fakeResponders,
      sketch_classify: (req) => {
        tasks.push('classify');
        return fakeResponders['sketch_classify']!(req);
      },
    });
    const r = await readSketch({ images: [png], classification: single }, { provider: counting });
    expect(r.spec.family).toBe('dress');
    expect(tasks).toEqual([]);
  });

  it('parses figure words and bad boxes leniently', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'dress', section: 'full' }],
      label: 'x',
      figure: 'Headless mannequin',
      designs: [{ label: 'A', box: { x: 0.1, y: 0.1, w: 5, h: 0.5 } }, { label: 'B' }],
      textNotes: ['Silk satin', ''],
    });
    expect(c.figure).toBe('dress_form');
    expect(c.designs).toEqual([
      { label: 'A', box: null },
      { label: 'B', box: null },
    ]);
    expect(c.textNotes).toEqual([]);
    // Older stored classifications (no G2 fields) read as before.
    const old = sketchClassificationSchema.parse({ gender: 'male', garments: [], label: 'x' });
    expect(old).toMatchObject({ figure: 'realistic', designs: [], textNotes: [] });
  });

  it('passes text read from the image and the chosen design to the checklist', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'male',
      garments: [{ type: 'blazer', section: 'upper', label: 'Blazer' }],
      label: 'Blazer',
      textNotes: ['Linen blazer — unlined'],
    });
    const p = detailsPrompt(c, 'Look 3');
    expect(p).toContain('"Linen blazer — unlined"');
    expect(p).toContain('answer only for the design "Look 3"');
    expect(p).toMatch(/suggestion is one of: style_line/);
    expect(p).toMatch(/^Garment 0 — blazer \(/m);
  });
});

describe("men's tailoring in the reading (G7, ADR-104)", () => {
  const classify = (garments: { type: string; section: string; label: string }[]) =>
    sketchClassificationSchema.parse({ gender: 'male', garments, label: 'Look' });

  it('names waistcoats, overcoats and harem trousers, with aliases', () => {
    const c = classify([
      { type: 'Gilet', section: 'upper', label: 'Waistcoat' },
      { type: 'trench coat', section: 'upper', label: 'Coat' },
      { type: 'harem trousers', section: 'lower', label: 'Harem pants' },
    ]);
    expect(c.garments.map((g) => g.type)).toEqual(['waistcoat', 'overcoat', 'harem_pants']);
  });

  it('drafts a waistcoat and harem pants from their presets and the answers', () => {
    const c = classify([
      { type: 'waistcoat', section: 'upper', label: 'Waistcoat' },
      { type: 'harem_pants', section: 'lower', label: 'Harem pants' },
    ]);
    const d = sketchDetailsSchema.parse({
      garments: [
        { index: 0, style: { breasted: 'Double', backBelt: true, hemShape: 'pointed' } },
        { index: 1, style: {} },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.family).toBe('jacket');
    expect(spec.style).toMatchObject({
      jacketType: 'waistcoat',
      sleeve: 'none',
      pockets: 'welt',
      hemShape: 'pointed',
      breasted: 'double',
      backBelt: true,
    });
    expect(spec.garments[0]!.style).toMatchObject({ leg: 'harem', waistbandType: 'elastic' });
  });

  it('reads lapel shape and double-breasting on a blazer; a coat is an overcoat', () => {
    const c = classify([{ type: 'blazer', section: 'upper', label: 'DB blazer' }]);
    const d = sketchDetailsSchema.parse({
      garments: [
        { index: 0, style: { lapel: 'peak', breasted: 'double', sleeveStyle: 'two_piece' } },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({
      collar: 'notched',
      lapel: 'peak',
      breasted: 'double',
      sleeveStyle: 'two_piece',
    });
    const coat = specFromSketch(
      classify([{ type: 'coat', section: 'upper', label: 'Coat' }]),
      sketchDetailsSchema.parse({}),
      {
        audience: null,
        size: null,
      },
    );
    expect(coat.spec.style).toMatchObject({ jacketType: 'overcoat', sleeveStyle: 'two_piece' });
    const p = detailsPrompt(c);
    expect(p).toMatch(/- lapel: notched \| peak \| shawl/);
    expect(p).toMatch(/- breasted: single \| double/);
    expect(p).toMatch(/two_piece = tailored/);
  });
});

describe('Western dresses and gowns in the reading (G3, ADR-105)', () => {
  const classify = (garments: { type: string; section: string; label: string }[]) =>
    sketchClassificationSchema.parse({ gender: 'female', garments, label: 'Gown' });

  it('reads top lines, waist positions, gown skirts, hems and sleeves into the spec', () => {
    const c = classify([{ type: 'gown', section: 'full', label: 'Mermaid gown' }]);
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: {
            neckline: 'Sweetheart',
            straps: 'spaghetti',
            waistPosition: 'basque',
            skirt: 'mermaid',
            train: 'court',
            slit: 'front',
            hemLine: 'level',
            sleeveStyle: 'cape',
          },
        },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({
      neckline: 'sweetheart',
      straps: 'spaghetti',
      waistPosition: 'basque',
      skirt: 'mermaid',
      train: 'court',
      slit: 'front',
      length: 'floor',
    });
  });

  it('drops options that do not apply and sleeves on a strapless top', () => {
    const c = classify([
      { type: 'top', section: 'upper', label: 'Halter top' },
      { type: 'skirt', section: 'lower', label: 'Skirt' },
    ]);
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: { neckline: 'halter', sleeve: 'short', train: 'sweep', straps: 'wide' },
        },
        { index: 1, style: { hemLine: 'high_low', waistPosition: 'empire' } },
      ],
    });
    const { spec, notes } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({ neckline: 'halter', sleeve: 'none' });
    expect(spec.style.train).toBeUndefined();
    expect(spec.style.straps).toBeUndefined();
    expect(spec.garments[0]!.style).toMatchObject({ hemLine: 'high_low' });
    expect(spec.garments[0]!.style.waistPosition).toBeUndefined();
    expect(notes.join(' ')).toMatch(/halter top has no set-in sleeves/);
  });

  it('asks about the new options with visual cues', () => {
    const c = classify([{ type: 'dress', section: 'full', label: 'Dress' }]);
    const p = detailsPrompt(c);
    expect(p).toMatch(/sweetheart = dips at centre front/);
    expect(p).toMatch(/- waistPosition: natural \| empire \| dropped \| basque/);
    expect(p).toMatch(/mermaid = fitted to the knee/);
    expect(p).toMatch(/- train: none \| sweep \| court \| chapel/);
    expect(p).toMatch(/bell = fitted to the elbow/);
  });
});

describe('G3 part 2 in the reading (ADR-106)', () => {
  it('reads princess / corset shaping, raglan / kimono sleeves, one-shoulder and cowl', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'gown', section: 'full', label: 'Corset gown' }],
      label: 'Gown',
    });
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: {
            neckline: 'one shoulder',
            shoulderSide: 'Right',
            bodiceSeams: 'corset',
            closure: 'lacing',
            sleeve: 'long',
            sleeveCut: 'raglan',
          },
        },
      ],
    });
    const { spec, notes } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({
      neckline: 'one_shoulder',
      shoulderSide: 'right',
      bodiceSeams: 'corset',
      closure: 'lacing',
      sleeve: 'none',
    });
    expect(spec.style.sleeveCut).toBeUndefined();
    expect(notes.join(' ')).toMatch(/one_shoulder top has no set-in sleeves/);
    const p = detailsPrompt(c);
    expect(p).toMatch(/princess_shoulder = curved seams from the shoulder/);
    expect(p).toMatch(/kimono = sleeve in one with the body/);
    expect(p).toMatch(/cowl = soft draped folds/);
  });
});

describe('G4 part 1 in the reading (ADR-107)', () => {
  it('reads a lehenga choli as a choli + lehenga set with kalis and a tie back', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [
        { type: 'Saree blouse', section: 'upper', label: 'Choli' },
        { type: 'ghagra', section: 'lower', label: 'Lehenga' },
      ],
      label: 'Lehenga choli',
    });
    expect(c.garments.map((g) => g.type)).toEqual(['choli', 'lehenga']);
    const d = sketchDetailsSchema.parse({
      garments: [
        { index: 0, style: { backStyle: 'tie back', cups: true, closure: 'front hooks' } },
        { index: 1, style: { skirt: 'kali', kalis: 15, canCan: true, length: 'floor' } },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.family).toBe('top');
    expect(spec.style).toMatchObject({
      topType: 'choli',
      backStyle: 'tie_back',
      cups: true,
      closure: 'front_hooks',
    });
    const lehenga = spec.garments[0]!;
    expect(lehenga.family).toBe('skirt');
    // An odd count is rounded up to the next even one.
    expect(lehenga.style).toMatchObject({ skirt: 'kali', kalis: 16, canCan: true });
    const p = detailsPrompt(c);
    expect(p).toMatch(/kalis: number of kali panels/);
    expect(p).toMatch(/tie_back = open back held by ties/);
  });

  it('reads an anarkali as a kurta on kalis, and keeps slits on a straight kurta', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'Anarkali suit', section: 'upper', label: 'Anarkali' }],
      label: 'Anarkali',
    });
    expect(c.garments[0]!.type).toBe('anarkali');
    const d = sketchDetailsSchema.parse({
      garments: [{ index: 0, style: { kalis: 20, waistPosition: 'empire' } }],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({
      topType: 'kurta',
      skirt: 'kali',
      kalis: 20,
      waistPosition: 'empire',
    });
    const k = sketchClassificationSchema.parse({
      gender: 'male',
      garments: [{ type: 'kurta', section: 'upper', label: 'Kurta' }],
      label: 'Kurta',
    });
    const kd = sketchDetailsSchema.parse({
      garments: [{ index: 0, style: { slit: 'side', collar: 'mandarin', kalis: 12 } }],
    });
    const ks = specFromSketch(k, kd, { audience: null, size: null }).spec;
    expect(ks.style).toMatchObject({ topType: 'kurta', slit: 'side', collar: 'mandarin' });
    // Kalis only belong to a kali skirt.
    expect(ks.style.kalis).toBeUndefined();
  });
});

describe('G4 part 2 in the reading (ADR-108)', () => {
  it('turns a saree into a choli, a petticoat and the saree as fabric', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [
        { type: 'blouse', section: 'upper', label: 'Saree blouse' },
        { type: 'Sari', section: 'full', label: 'Silk saree' },
      ],
      label: 'Saree',
    });
    expect(c.garments.map((g) => g.type)).toEqual(['blouse', 'saree']);
    const d = sketchDetailsSchema.parse({ garments: [{ index: 0, style: { sleeve: 'elbow' } }] });
    const { spec, notes } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style).toMatchObject({ topType: 'choli', sleeve: 'elbow' });
    expect(spec.garments).toHaveLength(1);
    expect(spec.garments[0]!.style).toMatchObject({ skirt: 'kali', kalis: 6, length: 'floor' });
    expect(spec.textiles).toEqual([
      { kind: 'saree', lengthMm: null, widthMm: null, borderMm: 0, finish: 'rolled' },
    ]);
    expect(notes.join(' ')).toMatch(/saree is listed as fabric/);
  });

  it('reads a sherwani with churidar and a dupatta', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'male',
      garments: [
        { type: 'Achkan', section: 'upper', label: 'Sherwani' },
        { type: 'churidaar', section: 'lower', label: 'Churidar' },
        { type: 'stole', section: 'upper', label: 'Dupatta' },
      ],
      label: 'Groom outfit',
    });
    expect(c.garments.map((g) => g.type)).toEqual(['sherwani', 'churidar', 'dupatta']);
    const d = sketchDetailsSchema.parse({
      garments: [
        { index: 0, style: { slit: 'side' } },
        { index: 1, style: { leg: 'churidar' } },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.family).toBe('jacket');
    expect(spec.style).toMatchObject({ jacketType: 'sherwani', collar: 'mandarin', slit: 'side' });
    expect(spec.garments.map((g) => [g.family, g.style.leg])).toEqual([['trousers', 'churidar']]);
    expect(spec.textiles?.map((t) => t.kind)).toEqual(['dupatta']);
  });
});

describe('AI-proposed recipe steps (ADR-110)', () => {
  it('keeps valid steps on known pieces, always proposed, and drops the rest', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'dress', section: 'full', label: 'Asymmetric dress' }],
      label: 'Dress',
    });
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: { waistSeam: true, skirt: 'a_line' },
          unsupported: [
            { feature: 'Cascade ruffle', where: 'left front skirt', suggestion: 'add_panel' },
          ],
          steps: [
            { op: 'unfold', piece: 'skirt_front' },
            {
              op: 'add_panel',
              kind: 'cascade',
              piece: 'skirt_front',
              from: { seam: 'waist', at: 0.8 },
              to: { landmark: 'cf_hem' },
              depthMm: 180,
              status: 'accepted',
            },
            { op: 'unfold', piece: 'collar' },
            { op: 'teleport', piece: 'skirt_front' },
            'not a step',
          ],
        },
      ],
    });
    const { spec, notes } = specFromSketch(c, d, { audience: null, size: null });
    const recipe = spec.style.recipe!;
    expect(recipe.map((s) => [s.id, s.op])).toEqual([
      ['ai1', 'unfold'],
      ['ai2', 'add_panel'],
    ]);
    expect(recipe.every((s) => s.source === 'ai' && s.status === 'proposed')).toBe(true);
    expect(notes.join(' ')).toMatch(/2 AI-proposed recipe steps/);
    expect(detailsPrompt(c)).toMatch(/add_panel \{ kind: ruffle \| cascade \| godet/);
  });
});

describe('layers in the reading (ADR-112)', () => {
  it('turns overskirt, underskirt and cape answers into layers', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'gown', section: 'full', label: 'Gown with cape' }],
      label: 'Gown',
    });
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: {
            waistSeam: true,
            overskirt: 'half circle',
            overskirtOpen: true,
            underskirt: true,
            cape: 'circle',
            capeLength: 'floor',
            layerSheer: true,
          },
        },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style.layers).toEqual([
      expect.objectContaining({
        kind: 'overskirt',
        shape: 'half_circle',
        open: 'front',
        fabric: 'sheer',
      }),
      expect.objectContaining({ kind: 'underskirt', fabric: 'tulle' }),
      expect.objectContaining({ kind: 'cape', fullness: 'circle', length: 'floor', open: 'front' }),
    ]);
    expect(detailsPrompt(c)).toMatch(/overskirt: none \| gathered \| half_circle \| circle/);
  });
});

describe('ruching and sculptural trims in the reading (ADR-113)', () => {
  it('turns ruching into a drape layer and bows / flowers into ornaments', () => {
    const c = sketchClassificationSchema.parse({
      gender: 'female',
      garments: [{ type: 'dress', section: 'full', label: 'Ruched dress' }],
      label: 'Dress',
    });
    const d = sketchDetailsSchema.parse({
      garments: [
        {
          index: 0,
          style: {
            waistSeam: true,
            ruching: 'bodice',
            bow: 'back waist',
            flowers: 'shoulder',
          },
        },
      ],
    });
    const { spec } = specFromSketch(c, d, { audience: null, size: null });
    expect(spec.style.layers).toEqual([
      expect.objectContaining({ kind: 'drape', piece: 'bodice_front', direction: 'side_seams' }),
    ]);
    expect(spec.style.ornaments?.map((o) => [o.kind, o.piece])).toEqual([
      ['bow', 'bodice_back'],
      ['flower', 'bodice_front'],
    ]);
    expect(detailsPrompt(c)).toMatch(/ruching: none \| bodice \| skirt/);
  });
});
