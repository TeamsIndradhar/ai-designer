import type { GarmentSurface, PartSurface } from '@ai-designer/garment-model';

import { partOfTemplate } from '../blocks/part-library.js';

import type { FlatShape } from './flat.js';

/**
 * Paint for garment flats (ADR-079): a part's colour, print or fabric picture as an SVG fill. Prints
 * are drawn as small repeating tiles at their real scale (mm, like the flat), so a 10 mm stripe on
 * the flat is a 10 mm stripe on the garment. One description renders both as an SVG string
 * (`paintDefs`) and as React elements (the editor walks `marks`).
 */

export interface PaintMark {
  tag: 'rect' | 'circle' | 'path' | 'image';
  attrs: Record<string, string | number>;
}

export type Paint =
  | { kind: 'none' }
  | { kind: 'solid'; color: string }
  | {
      kind: 'pattern';
      id: string;
      /** Tile size (mm). */
      size: number;
      /** Tile height (mm) when it is not square (fabric swatches). */
      height?: number;
      /** Rotation of the tile (degrees). */
      rotate: number;
      background: string;
      marks: PaintMark[];
    };

/** A clean, seamless swatch of a fabric at its real size (ADR-130). */
export interface FabricTile {
  href: string;
  widthMm: number;
  heightMm: number;
}

/** A fabric picture: a URL of the photo, or a swatch made from it. */
export type FabricImage = string | FabricTile | null;

const WHITE = '#ffffff';

/** Colour the print is drawn in when none is given: darker or lighter than the ground. */
function contrast(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 150 ? '#1f2937' : '#f8fafc';
}

/** Which part of the garment a flat shape is (for its surface). */
export function shapePart(shape: Pick<FlatShape, 'template' | 'role'>): string | null {
  const fromRole: Partial<Record<FlatShape['role'], string>> = {
    collar: 'collar',
    hood: 'hood',
    cuff: 'cuff',
    pocket: 'pocket',
    placket: 'placket',
    sleeve: 'sleeve',
    lapel: 'front',
  };
  return fromRole[shape.role] ?? partOfTemplate(shape.template)?.id ?? null;
}

/**
 * The paint of a surface. `imageUrl` turns a fabric asset id into a URL (or data URI) the SVG can
 * show; without it a fabric picture falls back to the colour / print.
 */
export function paintFor(
  surface: PartSurface | null,
  imageUrl?: (assetId: string) => FabricImage,
): Paint {
  if (!surface) return { kind: 'none' };
  // Ids from the content: several flats on one page share identical paints and never clash.
  const id = `paint-${hashOf(JSON.stringify([surface, imageUrl && surface.fabricAssetId ? imageUrl(surface.fabricAssetId) : null]))}`;
  const ground = surface.color ?? WHITE;
  const image = surface.fabricAssetId && imageUrl ? imageUrl(surface.fabricAssetId) : null;
  if (image && typeof image !== 'string') {
    const { href, widthMm, heightMm } = image;
    return {
      kind: 'pattern',
      id,
      size: widthMm,
      height: heightMm,
      rotate: 0,
      background: ground,
      marks: [
        {
          tag: 'image',
          // A hair larger than the tile, so no line shows between two tiles when it is scaled.
          attrs: {
            href,
            x: 0,
            y: 0,
            width: widthMm * 1.004,
            height: heightMm * 1.004,
            preserveAspectRatio: 'none',
          },
        },
      ],
    };
  }
  const href = image;
  if (href) {
    const size = Math.max(40, (surface.print?.scaleMm ?? 20) * 4);
    return {
      kind: 'pattern',
      id,
      size,
      rotate: 0,
      background: ground,
      marks: [
        {
          tag: 'image',
          attrs: {
            href,
            x: 0,
            y: 0,
            width: size,
            height: size,
            preserveAspectRatio: 'xMidYMid slice',
          },
        },
      ],
    };
  }
  const p = surface.print;
  if (!p || p.kind === 'solid' || p.kind === 'custom') return { kind: 'solid', color: ground };
  const c1 = p.colors[0] ?? contrast(ground);
  const c2 = p.colors[1] ?? c1;
  const s = p.scaleMm;
  const rotate = p.direction === 'horizontal' ? 90 : p.direction === 'diagonal' ? 45 : 0;
  const base = { kind: 'pattern' as const, id, rotate, background: ground };
  switch (p.kind) {
    case 'stripes':
      return {
        ...base,
        size: s * 2,
        marks: [{ tag: 'rect', attrs: { x: 0, y: 0, width: s, height: s * 2, fill: c1 } }],
      };
    case 'checks':
      return {
        ...base,
        size: s * 2,
        marks: [
          {
            tag: 'rect',
            attrs: { x: 0, y: 0, width: s, height: s * 2, fill: c1, 'fill-opacity': 0.55 },
          },
          {
            tag: 'rect',
            attrs: { x: 0, y: 0, width: s * 2, height: s, fill: c2, 'fill-opacity': 0.55 },
          },
        ],
      };
    case 'dots':
      return {
        ...base,
        size: s,
        marks: [{ tag: 'circle', attrs: { cx: s / 2, cy: s / 2, r: s * 0.18, fill: c1 } }],
      };
    case 'floral': {
      const t = s * 2;
      const petals = Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2;
        return {
          tag: 'circle' as const,
          attrs: {
            cx: t / 2 + Math.cos(a) * s * 0.28,
            cy: t / 2 + Math.sin(a) * s * 0.28,
            r: s * 0.22,
            fill: c1,
          },
        };
      });
      return {
        ...base,
        size: t,
        marks: [
          ...petals,
          {
            tag: 'circle',
            attrs: { cx: t / 2, cy: t / 2, r: s * 0.14, fill: c2 === c1 ? contrast(c1) : c2 },
          },
          { tag: 'circle', attrs: { cx: 0, cy: 0, r: s * 0.12, fill: c1, 'fill-opacity': 0.6 } },
          { tag: 'circle', attrs: { cx: t, cy: t, r: s * 0.12, fill: c1, 'fill-opacity': 0.6 } },
        ],
      };
    }
    case 'geometric':
      return {
        ...base,
        size: s * 2,
        marks: [
          {
            tag: 'path',
            attrs: {
              d: `M${s} 0L${s * 2} ${s}L${s} ${s * 2}L0 ${s}Z`,
              fill: 'none',
              stroke: c1,
              'stroke-width': s * 0.12,
            },
          },
          {
            tag: 'rect',
            attrs: { x: s * 0.8, y: s * 0.8, width: s * 0.4, height: s * 0.4, fill: c2 },
          },
        ],
      };
    case 'animal':
      return {
        ...base,
        size: s * 3,
        marks: [
          [0.6, 0.7],
          [2.1, 0.5],
          [1.4, 1.8],
          [0.4, 2.4],
          [2.5, 2.3],
        ].map(([x, y]) => ({
          tag: 'path' as const,
          attrs: {
            d: `M${x! * s} ${y! * s}c${s * 0.3} ${-s * 0.25} ${s * 0.6} ${s * 0.05} ${s * 0.45} ${s * 0.3}s${-s * 0.45} ${s * 0.25} ${-s * 0.5} ${-s * 0.05}z`,
            fill: 'none',
            stroke: c1,
            'stroke-width': s * 0.12,
          },
        })),
      };
    case 'camouflage':
      return {
        ...base,
        size: s * 4,
        marks: [
          {
            tag: 'path',
            attrs: {
              d: `M${s * 0.2} ${s * 0.5}q${s} ${-s * 0.6} ${s * 1.8} 0t${s * 1.2} ${s * 0.9}q${-s} ${s * 0.8} ${-s * 2.2} ${s * 0.2}t${-s * 0.8} ${-s * 1.1}z`,
              fill: c1,
            },
          },
          {
            tag: 'path',
            attrs: {
              d: `M${s * 1.8} ${s * 2.4}q${s} ${-s * 0.5} ${s * 1.6} ${s * 0.2}t${s * 0.3} ${s * 1.1}q${-s * 0.9} ${s * 0.3} ${-s * 1.7} ${-s * 0.2}z`,
              fill: c2,
            },
          },
          {
            tag: 'path',
            attrs: {
              d: `M${s * 0.3} ${s * 2.6}q${s * 0.6} ${-s * 0.4} ${s} ${s * 0.3}t${-s * 0.2} ${s * 0.8}q${-s * 0.6} ${s * 0.1} ${-s * 0.9} ${-s * 0.5}z`,
              fill: p.colors[2] ?? c1,
              'fill-opacity': 0.8,
            },
          },
        ],
      };
    default:
      return { kind: 'solid', color: ground };
  }
}

/** Paint of every shape of a garment flat, from the garment's surface. */
export function flatPainter(
  surface: GarmentSurface | null | undefined,
  imageUrl?: (assetId: string) => FabricImage,
): ((shape: Pick<FlatShape, 'template' | 'role'>) => Paint) | null {
  if (!surface || (!surface.base && !Object.keys(surface.parts).length)) return null;
  const cache = new Map<string, Paint>();
  return (shape) => {
    const part = shapePart(shape);
    const s = (part ? surface.parts[part] : undefined) ?? surface.base ?? null;
    const key = part && surface.parts[part] ? part : 'base';
    if (!cache.has(key)) cache.set(key, paintFor(s, imageUrl));
    return cache.get(key)!;
  };
}

function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const attr = (a: Record<string, string | number>) =>
  Object.entries(a)
    .map(([k, v]) => `${k}="${String(v).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`)
    .join(' ');

/** `<pattern>` element of a paint (SVG string), or '' for none / solid. */
export function paintDefs(p: Paint): string {
  if (p.kind !== 'pattern') return '';
  const marks = p.marks.map((m) => `<${m.tag} ${attr(m.attrs)}/>`).join('');
  const height = p.height ?? p.size;
  return `<pattern id="${p.id}" stroke="none" patternUnits="userSpaceOnUse" width="${p.size}" height="${height}"${p.rotate ? ` patternTransform="rotate(${p.rotate})"` : ''}><rect width="${p.size}" height="${height}" fill="${p.background}"/>${marks}</pattern>`;
}

/** The `fill` value of a paint. */
export const paintFill = (p: Paint): string =>
  p.kind === 'pattern' ? `url(#${p.id})` : p.kind === 'solid' ? p.color : '#fff';
