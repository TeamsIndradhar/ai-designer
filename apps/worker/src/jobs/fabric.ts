import type { AiImageInput, AiProvider } from '@ai-designer/ai';
import {
  FABRIC_PHOTO_SHAPE,
  FABRIC_PHOTO_SYSTEM,
  type FabricPhotoReading,
  fabricPhotoPrompt,
  fabricPhotoReadingSchema,
  type FabricUse,
  fabricUses,
  type LookFabric,
} from '@ai-designer/design-ai';
import type { GarmentDesignState } from '@ai-designer/garment-model';
import type { FabricTile } from '@ai-designer/pattern-model';
import type { Logger } from 'pino';
import sharp from 'sharp';

import { type AiStudioDeps, loadImage } from './ai-studio.js';

/**
 * Fabrics of a design for its pictures (ADR-130): each fabric photo is read once (what the cloth is,
 * where it lies flat), a swatch is cut from the flat area and evenly lit, and a seamless tile of it
 * at real size paints the flats. The photo itself is never used as the print.
 */

export interface DesignFabrics {
  /** Reference pictures for the image model, in the order of `cloth[].pictures`. */
  refs: AiImageInput[];
  cloth: LookFabric[];
  /** Seamless tile of a fabric for the flats. */
  url: (assetId: string) => FabricTile | null;
}

export const NO_FABRICS: DesignFabrics = { refs: [], cloth: [], url: () => null };

/** The reading is kept with the picture: a fabric is read once, not for every look. */
const READING_VERSION = 1;
interface StoredReading {
  version: number;
  provider: string;
  /** The pictures and words it was made from; another set is read again. */
  from: string;
  reading: unknown;
}

const sourceOf = (use: FabricUse) =>
  JSON.stringify([use.assetId, ...use.more, use.name, use.notes]);

async function readFabric(
  deps: AiStudioDeps,
  organizationId: string,
  use: FabricUse,
  main: AiImageInput,
  provider: AiProvider | null,
  logger?: Logger,
  signal?: AbortSignal,
): Promise<FabricPhotoReading | null> {
  const { prisma } = deps.assets;
  const asset = await prisma.asset.findFirst({
    where: { id: use.assetId, organizationId },
    select: { metadata: true },
  });
  const stored = (asset?.metadata as { fabricReading?: StoredReading } | null)?.fabricReading;
  const from = sourceOf(use);
  // A demo reading is never used once a real model is connected.
  if (
    stored?.version === READING_VERSION &&
    stored.from === from &&
    (stored.provider !== 'fake' || !provider || provider.name === 'fake')
  ) {
    const parsed = fabricPhotoReadingSchema.safeParse(stored.reading);
    if (parsed.success) return parsed.data;
  }
  if (!provider) return null;
  try {
    const more: AiImageInput[] = [];
    for (const id of use.more) {
      const img = await loadImage(deps, organizationId, id).catch(() => null);
      if (img) more.push({ ...img.image, label: 'same fabric' });
    }
    const out = await provider.generateStructured({
      task: 'fabric_analysis',
      system: FABRIC_PHOTO_SYSTEM,
      prompt: fabricPhotoPrompt({ name: use.name, notes: use.notes, pictures: 1 + more.length }),
      images: [{ ...main, label: 'fabric' }, ...more],
      schema: fabricPhotoReadingSchema,
      shapeHint: FABRIC_PHOTO_SHAPE,
      temperature: 0.1,
    });
    const keep: StoredReading = {
      version: READING_VERSION,
      provider: out.usage.provider,
      from,
      reading: out.data,
    };
    // Merged in the database: other parts of the metadata may change at the same time.
    await prisma.$executeRaw`
      UPDATE assets SET metadata = metadata || ${JSON.stringify({ fabricReading: keep })}::jsonb
      WHERE id = ${use.assetId}::uuid AND organization_id = ${organizationId}::uuid`;
    return out.data;
  } catch (err) {
    if (signal?.aborted) throw err;
    logger?.warn({ err, assetId: use.assetId }, 'fabric could not be read; using its picture only');
    return null;
  }
}

/**
 * The fabrics a design uses. With a `provider`, fabrics that were not read yet are read (one AI call
 * each); without, only earlier readings are used. Unreadable pictures are skipped.
 */
export async function loadFabrics(
  deps: AiStudioDeps,
  organizationId: string,
  state: GarmentDesignState,
  opts: { provider?: AiProvider | null; logger?: Logger; signal?: AbortSignal } = {},
): Promise<DesignFabrics> {
  const refs: AiImageInput[] = [];
  const cloth: LookFabric[] = [];
  const tiles = new Map<string, FabricTile>();
  for (const use of fabricUses(state).slice(0, 4)) {
    const img = await loadImage(deps, organizationId, use.assetId).catch(() => null);
    if (!img) continue;
    const reading = await readFabric(
      deps,
      organizationId,
      use,
      img.image,
      opts.provider ?? null,
      opts.logger,
      opts.signal,
    );
    const swatch = await fabricSwatch(img.buffer, reading).catch((err: unknown) => {
      opts.logger?.warn({ err, assetId: use.assetId }, 'no swatch could be made from the fabric');
      return null;
    });
    const pictures: ('swatch' | 'photo')[] = [];
    const label = use.name ?? 'fabric';
    // Only an area the reading found is a sample of the cloth; the middle of an unread photo is a
    // guess that is good enough for the flats, not to tell the image model what the cloth is.
    if (swatch && reading?.flatArea) {
      refs.push({
        mediaType: 'image/png',
        data: new Uint8Array(swatch.swatch),
        label: `fabric swatch: ${label}`,
      });
      pictures.push('swatch');
    }
    if (!pictures.length || needsPhoto(reading)) {
      refs.push({ ...img.image, label: `fabric photo: ${label}` });
      pictures.push('photo');
    }
    cloth.push({ name: use.name, where: use.where, reading, pictures });
    if (swatch) tiles.set(use.assetId, swatch.tile);
  }
  return { refs, cloth, url: (id) => tiles.get(id) ?? null };
}

/** A border, a placed design or a very small flat area: the swatch does not show all of it. */
function needsPhoto(r: FabricPhotoReading | null): boolean {
  if (!r?.flatArea) return true;
  return r.layout === 'border' || r.layout === 'panel' || r.flatArea.w * r.flatArea.h < 0.05;
}

// ── the swatch ──────────────────────────────────────────────────────────────

const SWATCH_EDGE = 640;
/** The photo without a reading: width of the cloth assumed in its middle half. */
const DEFAULT_WIDTH_CM = 30;

interface Rgb {
  data: Buffer;
  width: number;
  height: number;
}

/** The part of the photo to cut (pixels): the flat area, else the middle. */
export function swatchRect(
  area: FabricPhotoReading['flatArea'] | undefined,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number; read: boolean } {
  if (area) {
    // A little inside the area: its edges are where the folds start.
    const m = 0.03;
    const x0 = Math.max(0, area.x + area.w * m);
    const y0 = Math.max(0, area.y + area.h * m);
    const x1 = Math.min(1, area.x + area.w * (1 - m));
    const y1 = Math.min(1, area.y + area.h * (1 - m));
    const w = Math.floor((x1 - x0) * width);
    const h = Math.floor((y1 - y0) * height);
    if (w >= 48 && h >= 48)
      return {
        left: Math.floor(x0 * width),
        top: Math.floor(y0 * height),
        width: w,
        height: h,
        read: true,
      };
  }
  const w = Math.max(1, Math.floor(width / 2));
  const h = Math.max(1, Math.floor(height / 2));
  return {
    left: Math.floor((width - w) / 2),
    top: Math.floor((height - h) / 2),
    width: w,
    height: h,
    read: false,
  };
}

/** The smooth, evenly lit sample of the cloth, and a seamless tile of it at real size. */
export async function fabricSwatch(
  photo: Buffer,
  reading: FabricPhotoReading | null,
): Promise<{ swatch: Buffer; tile: FabricTile }> {
  const meta = await sharp(photo).metadata();
  const rect = swatchRect(reading?.flatArea, meta.width, meta.height);
  const { data, info } = await sharp(photo)
    .extract({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
    .resize(SWATCH_EDGE, SWATCH_EDGE, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const even = await evenLight({ data, width: info.width, height: info.height });
  const png = (img: Rgb) =>
    sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } });
  const tile = seamless(even);
  const widthCm = rect.read ? (reading?.flatAreaWidthCm ?? DEFAULT_WIDTH_CM) : DEFAULT_WIDTH_CM;
  const mmPerPx = (Math.min(200, Math.max(3, widthCm)) * 10) / even.width;
  const jpeg = await png(tile).jpeg({ quality: 88 }).toBuffer();
  return {
    swatch: await png(even).png().toBuffer(),
    tile: {
      href: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      widthMm: Math.round(tile.width * mmPerPx * 10) / 10,
      heightMm: Math.round(tile.height * mmPerPx * 10) / 10,
    },
  };
}

/** Takes out the light of the photo (shadows of folds, a bright corner), keeping print and weave. */
async function evenLight(img: Rgb): Promise<Rgb> {
  const { width, height, data } = img;
  const sigma = Math.max(8, Math.min(width, height) / 7);
  // The cloth is mirrored outwards first: blurring over a bare edge would smear its last stripe.
  const pad = Math.min(Math.ceil(sigma * 2), width - 1, height - 1);
  const wide = await sharp(data, { raw: { width, height, channels: 3 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, extendWith: 'mirror' })
    .png({ compressionLevel: 1 })
    .toBuffer();
  const blurred = await sharp(wide).greyscale().blur(sigma).png({ compressionLevel: 1 }).toBuffer();
  const { data: soft, info } = await sharp(blurred)
    .extract({ left: pad, top: pad, width, height })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const step = info.channels;
  let sum = 0;
  for (let i = 0; i < width * height; i++) sum += soft[i * step]!;
  const mean = Math.max(1, sum / (width * height));
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < width * height; i++) {
    const gain = Math.min(1.8, Math.max(0.6, mean / Math.max(1, soft[i * step]!)));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(255, Math.round(data[i * 3 + c]! * gain));
  }
  return { data: out, width, height };
}

/**
 * A tile that repeats without a visible edge: the tile ends where the cloth looks most like its own
 * beginning (one or more whole repeats of a print), and the ends are faded into each other.
 */
export function seamless(img: Rgb): Rgb {
  return transpose(seamlessX(transpose(seamlessX(img))));
}

function seamlessX(img: Rgb): Rgb {
  const { data, width, height } = img;
  const band = Math.max(4, Math.floor(width / 10));
  const minWidth = Math.floor(width / 2);
  if (width < 32) return img;
  const rows = Math.max(1, Math.floor(height / 160));
  let best = width - band;
  let bestScore = Infinity;
  for (let w = width - band; w >= minWidth; w--) {
    let d = 0;
    let n = 0;
    for (let y = 0; y < height; y += rows)
      for (let x = 0; x < band; x++) {
        const a = (y * width + x) * 3;
        const b = a + w * 3;
        for (let c = 0; c < 3; c++) d += (data[a + c]! - data[b + c]!) ** 2;
        n += 3;
      }
    // Of equally good ends, the larger tile repeats less often.
    const score = (d / n + 2) * (1 + 0.15 * (1 - w / width));
    if (score < bestScore) {
      bestScore = score;
      best = w;
    }
  }
  const out = Buffer.allocUnsafe(best * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < best; x++) {
      const o = (y * best + x) * 3;
      const a = (y * width + x) * 3;
      if (x >= band) {
        data.copy(out, o, a, a + 3);
        continue;
      }
      const t = (x + 0.5) / band;
      const b = a + best * 3;
      for (let c = 0; c < 3; c++)
        out[o + c] = Math.round(data[b + c]! * (1 - t) + data[a + c]! * t);
    }
  return { data: out, width: best, height };
}

function transpose(img: Rgb): Rgb {
  const { data, width, height } = img;
  const out = Buffer.allocUnsafe(data.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = (y * width + x) * 3;
      const o = (x * height + y) * 3;
      out[o] = data[a]!;
      out[o + 1] = data[a + 1]!;
      out[o + 2] = data[a + 2]!;
    }
  return { data: out, width: height, height: width };
}
