import {
  canonicalJson,
  type GarmentDesignState,
  type GarmentSurface,
  type PartSurface,
} from '@ai-designer/garment-model';
import { PART_TITLES, type PartId } from '@ai-designer/pattern-model';
import { z } from 'zod';

/**
 * Understanding a fabric picture (ADR-130). What the designer uploads is a photo of a piece of cloth:
 * folded, stacked, draped, on a hanger, with a label or a hand in it. The photo is not the print. The
 * fabric is read once (what the cloth is, and where in the photo it lies flat); the worker then cuts
 * a clean swatch from that area, and the looks get the swatch and the reading in words, so the
 * garment is cut from the cloth instead of being covered with copies of the photo.
 */

const unit = z.number().min(0).max(1);
const word = (max: number, fallback = '') =>
  z
    .string()
    .nullish()
    .transform((s) => (s ?? '').trim().slice(0, max) || fallback);
const size = (max: number) =>
  z
    .number()
    .nullish()
    .transform((n) => (typeof n === 'number' && n > 0 && n <= max ? n : null));

export const fabricPhotoReadingSchema = z.object({
  /** How the cloth lies in the photo: flat · folded · stacked · draped · hanging · rolled · worn. */
  photo: word(40, 'flat'),
  /** What is in the photo but is not the cloth's own look: "three fold lines", "paper tag". */
  ignore: z.array(z.string().max(120)).max(10).default([]),
  /** The largest area that shows the cloth face-on, without folds, edges or tags (0–1). */
  flatArea: z.object({ x: unit, y: unit, w: unit, h: unit }).nullable().default(null),
  /** Real width of that area, estimated from the weave, the motifs and what is around it. */
  flatAreaWidthCm: size(300),
  colors: z.array(z.string().max(40)).max(8).default([]),
  groundHex: z
    .string()
    .nullish()
    .transform((s) => (s && /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : null)),
  /** solid · all_over · stripes · checks · border · panel. */
  layout: word(20, 'all_over'),
  /** The print or woven design in words. */
  print: word(400),
  repeatWidthCm: size(300),
  repeatHeightCm: size(300),
  /** Which way stripes or motifs run along the length of the cloth. */
  direction: word(160),
  /** Border or pallu: what it looks like and where it belongs on a garment. */
  border: word(300),
  weave: word(160),
  /** Slub, crinkle, ribs, pile, embroidery, sequins: relief that belongs to the cloth. */
  surface: word(240),
  sheen: word(60),
  weight: word(40),
  drape: word(160),
  transparency: word(60),
  likelyMaterial: word(80),
});
export type FabricPhotoReading = z.infer<typeof fabricPhotoReadingSchema>;

export const FABRIC_PHOTO_SHAPE = `{
  "photo": "folded",
  "ignore": ["two fold lines across the middle", "soft shadow on the left", "wooden table"],
  "flatArea": { "x": 0.12, "y": 0.4, "w": 0.5, "h": 0.35 },
  "flatAreaWidthCm": 22,
  "colors": ["indigo", "off-white"],
  "groundHex": "#27356b",
  "layout": "all_over",
  "print": "small off-white block-printed buti flowers in staggered rows on an indigo ground",
  "repeatWidthCm": 5, "repeatHeightCm": 6,
  "direction": "flowers stand upright along the length",
  "border": "",
  "weave": "plain weave with visible yarns", "surface": "slightly slubby", "sheen": "matte",
  "weight": "light", "drape": "soft, falls in rounded folds", "transparency": "opaque",
  "likelyMaterial": "cotton cambric"
}`;

export const FABRIC_PHOTO_SYSTEM =
  'You are a textile expert who identifies cloth from photos for garment makers. You separate what belongs to the cloth (colour, print, weave, relief, sheen) from what belongs to the photo (folds, creases, shadows, highlights, edges, stacked layers, tags, hands, tables, background). You describe only what you see; the fibre is a likely guess.';

export function fabricPhotoPrompt(input: {
  name?: string | null;
  notes?: string | null;
  pictures: number;
}): string {
  return [
    input.pictures > 1
      ? `Image 1 is the main picture of one fabric; the other ${input.pictures - 1} show the same fabric. Read the fabric.`
      : 'The image is a picture of a fabric. Read the fabric.',
    input.name ? `The designer calls it: ${input.name}.` : null,
    input.notes ? `The designer says: ${input.notes}` : null,
    'First say how the cloth lies in image 1 (flat, folded, stacked, draped, hanging, rolled, worn) and list what must be ignored: folds, creases, shadows, light spots, cloth edges, other fabrics, tags, watermarks, hands, background.',
    'flatArea: in image 1, the largest rectangle in which the cloth faces the camera and lies smooth — no fold line, edge, tag, text, other cloth or background inside. x, y are its top left corner; all values are fractions of the image (0 to 1). null when there is none.',
    'flatAreaWidthCm: how wide that rectangle is on the real cloth, judged from the yarns, the motif size and anything around it.',
    'layout: solid, all_over, stripes, checks, border (a running border along an edge) or panel (one large placed design). Permanent relief such as pleating, crinkle, seersucker, smocking, embroidery or sequins belongs to the cloth: put it in "surface". A fold or crease made by storing the cloth does not.',
    'repeatWidthCm and repeatHeightCm: the size of one repeat of the print on the real cloth; null for solid cloth.',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Each part's surface as its material is now. The surface keeps a copy of the picture, name and
 * colour from the moment the fabric was chosen; a picture added or replaced later was never used.
 */
export function withCurrentMaterials(state: GarmentDesignState): GarmentDesignState {
  const surfaces = state.patternSpec?.surface;
  if (!state.patternSpec || !surfaces || !state.materials?.length) return state;
  const mats = new Map(state.materials.map((m) => [m.id, m]));
  const now = (s: PartSurface): PartSurface => {
    const m = s.materialId ? mats.get(s.materialId) : null;
    return m
      ? {
          ...s,
          fabricAssetId: m.assetIds[0] ?? null,
          fabricName: m.name,
          color: m.color,
          colorName: m.colorName,
        }
      : s;
  };
  const next: Record<string, GarmentSurface> = {};
  for (const [key, g] of Object.entries(surfaces))
    next[key] = {
      base: g.base ? now(g.base) : null,
      parts: Object.fromEntries(Object.entries(g.parts).map(([p, s]) => [p, now(s)])),
    };
  return { ...state, patternSpec: { ...state.patternSpec, surface: next } };
}

/** A fabric picture the design uses, and where. */
export interface FabricUse {
  /** The main picture. */
  assetId: string;
  /** More pictures of the same material (close-ups). */
  more: string[];
  name: string | null;
  notes: string | null;
  /** "whole garment", "collar and cuff". */
  where: string;
}

export function fabricUses(state: GarmentDesignState): FabricUse[] {
  const surfaces = state.patternSpec?.surface ?? {};
  const many = Object.keys(surfaces).length > 1;
  const out = new Map<string, FabricUse & { places: Set<string> }>();
  const add = (s: PartSurface | null | undefined, place: string) => {
    if (!s?.fabricAssetId) return;
    const m = state.materials?.find((x) => x.id === s.materialId);
    const use = out.get(s.fabricAssetId) ?? {
      assetId: s.fabricAssetId,
      more: (m?.assetIds ?? []).filter((id) => id !== s.fabricAssetId).slice(0, 2),
      name: s.fabricName ?? m?.name ?? null,
      notes: [m?.composition, m?.note].filter(Boolean).join('. ') || null,
      where: '',
      places: new Set<string>(),
    };
    use.places.add(place);
    out.set(s.fabricAssetId, use);
  };
  for (const [key, g] of Object.entries(surfaces)) {
    const who = many ? `${key === 'main' ? 'main garment' : key.replaceAll('_', ' ')}: ` : '';
    add(g.base, `${who}whole garment`);
    for (const [part, s] of Object.entries(g.parts))
      add(s, `${who}${(PART_TITLES[part as PartId] ?? part).toLowerCase()}`);
  }
  return [...out.values()].map(({ places, ...u }) => ({ ...u, where: [...places].join(', ') }));
}

/** A fabric as the image model gets it: its pictures (in order) and what was read. */
export interface LookFabric {
  name: string | null;
  where: string;
  reading: FabricPhotoReading | null;
  /** `swatch`: cut from the flat area, evenly lit; `photo`: as uploaded. */
  pictures: readonly ('swatch' | 'photo')[];
}

const cmText = (n: number) => String(Math.round(n * 10) / 10);

/** What the cloth is, in words, for the image model. */
export function fabricFacts(r: FabricPhotoReading): string {
  const solid = r.layout === 'solid';
  const repeat = [r.repeatWidthCm, r.repeatHeightCm].filter((n): n is number => n !== null);
  return [
    r.colors.length ? `colours ${r.colors.join(', ')}` : null,
    solid ? 'plain, no print' : r.print || null,
    !solid && repeat.length
      ? `one repeat measures about ${repeat.map(cmText).join(' × ')} cm on the real cloth`
      : null,
    !solid && r.direction ? r.direction : null,
    r.border ? `border: ${r.border}` : null,
    r.weave || null,
    r.surface ? `surface: ${r.surface}` : null,
    r.sheen ? `${r.sheen} finish` : null,
    r.weight ? `${r.weight} weight` : null,
    r.drape ? `drape: ${r.drape}` : null,
    r.transparency && r.transparency !== 'opaque' ? r.transparency : null,
    r.likelyMaterial ? `probably ${r.likelyMaterial}` : null,
  ]
    .filter(Boolean)
    .join('; ');
}

/** How the garment is cut from the fabrics (looks, ADR-130). */
export function fabricRules(fabrics: readonly LookFabric[]): string | null {
  if (!fabrics.length) return null;
  const lines = fabrics.map((f) => {
    const r = f.reading;
    const ignore = r?.ignore.length ? ` In its photo, ignore: ${r.ignore.join(', ')}.` : '';
    return `- ${f.where}: ${f.name ?? 'the fabric'}${r ? ` — ${fabricFacts(r)}.` : '.'}${ignore}`;
  });
  return [
    'FABRIC — work out what cloth this is, then make the garment from it as a tailor would, from one long continuous length:',
    ...lines,
    '- A fabric picture is only a sample of the cloth. NEVER paste it on the garment, and never repeat it as squares, tiles or patches. No tile edges, no grid, no copied picture borders.',
    '- Folds, creases, shadows, light spots, cloth edges, stacked layers, tags, hands and background in a fabric picture come from how it was photographed. They are not part of the fabric and must not appear on the garment.',
    '- The print or weave runs on without a break over each piece, at its true size against the body, along the grain: down the length of the body and down the length of each sleeve. It is interrupted only at seams, and it bends, narrows and disappears into the folds the garment itself makes.',
    '- The texture, thickness, sheen and drape of this cloth decide how the garment hangs, folds and catches the light.',
  ].join('\n');
}

/**
 * Everything of a design a picture of it shows. Two revisions with the same fingerprint look the
 * same, so a finished look of one is right for the other (prices and quantities do not matter).
 */
export function lookFingerprint(input: GarmentDesignState): string {
  const state = withCurrentMaterials(input);
  const choice = state.materialChoice;
  const closure = (id: string | null | undefined) => {
    const m = id ? state.materials?.find((x) => x.id === id) : null;
    return m ? [m.name, m.assetIds[0] ?? null, m.color] : null;
  };
  return canonicalJson(
    JSON.parse(
      JSON.stringify({
        spec: state.patternSpec ?? null,
        pieces: state.patternPieces ?? [],
        trims: state.trims ?? [],
        model: choice?.model ?? null,
        buttons: closure(choice?.buttons),
        zip: closure(choice?.zip),
        fabrics: fabricUses(state).map((f) => [f.assetId, ...f.more, f.name, f.notes]),
      }),
    ),
  );
}
