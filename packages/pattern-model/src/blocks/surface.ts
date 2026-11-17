import {
  garmentSpec,
  garmentsOf,
  type GarmentSurface,
  garmentSurfaceSchema,
  type PartSurface,
  type PartSurfaceInput,
  partSurfaceSchema,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';

import { PART_TITLES, type PartId } from './part-library.js';
import { garmentName } from './resolve.js';

/**
 * Colours, prints and fabrics in the pattern spec (ADR-079): changing them, naming them and putting
 * them into words for the tech pack and the "on a model" looks. Pure.
 */

/** Colours offered first (the user can pick any other). */
export const PALETTE: readonly { hex: string; name: string }[] = [
  { hex: '#ffffff', name: 'White' },
  { hex: '#f5f0e6', name: 'Ivory' },
  { hex: '#d6c3a5', name: 'Beige' },
  { hex: '#c19a6b', name: 'Camel' },
  { hex: '#7b5539', name: 'Brown' },
  { hex: '#9ca3af', name: 'Grey' },
  { hex: '#4b5563', name: 'Charcoal' },
  { hex: '#111827', name: 'Black' },
  { hex: '#1e3a8a', name: 'Navy' },
  { hex: '#2563eb', name: 'Royal blue' },
  { hex: '#93c5fd', name: 'Sky blue' },
  { hex: '#0f766e', name: 'Teal' },
  { hex: '#166534', name: 'Bottle green' },
  { hex: '#4d5d3a', name: 'Olive' },
  { hex: '#a3e635', name: 'Lime' },
  { hex: '#facc15', name: 'Mustard' },
  { hex: '#f97316', name: 'Orange' },
  { hex: '#b91c1c', name: 'Red' },
  { hex: '#7f1d1d', name: 'Maroon' },
  { hex: '#ec4899', name: 'Pink' },
  { hex: '#fbcfe8', name: 'Blush' },
  { hex: '#7c3aed', name: 'Purple' },
  { hex: '#c4b5fd', name: 'Lavender' },
];

export const PRINT_LABELS: Record<string, string> = {
  solid: 'Solid',
  stripes: 'Stripes',
  checks: 'Checks',
  dots: 'Polka dots',
  floral: 'Floral',
  geometric: 'Geometric',
  animal: 'Animal',
  camouflage: 'Camouflage',
  custom: 'Own print',
};

/** Nearest palette name of a colour ("Navy"), for a colour picked without a name. */
export function colorName(hex: string): string {
  const rgb = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255] as const;
  };
  const [r, g, b] = rgb(hex.toLowerCase());
  let best = PALETTE[0]!;
  let dist = Infinity;
  for (const p of PALETTE) {
    const [pr, pg, pb] = rgb(p.hex);
    const d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
    if (d < dist) {
      dist = d;
      best = p;
    }
  }
  return best.name;
}

const empty = (s: PartSurface | null | undefined) =>
  !s || (!s.color && !s.print && !s.fabricAssetId && !s.fabricName && !s.colorName);

/**
 * The spec with one garment's surface changed: `part` null is the whole garment (base), else that
 * part's override; `surface` null removes it ("same as the garment").
 */
export function withSurface(
  spec: PatternSpec,
  garment: string,
  part: string | null,
  surface: PartSurfaceInput | null,
): PatternSpec {
  const s = patternSpecSchema.parse(spec);
  const all: Record<string, GarmentSurface> = { ...(s.surface ?? {}) };
  const g = garmentSurfaceSchema.parse(all[garment] ?? {});
  const value = surface ? partSurfaceSchema.parse(surface) : null;
  const next: GarmentSurface = part
    ? {
        base: g.base,
        parts: Object.fromEntries(
          Object.entries({ ...g.parts, [part]: value }).filter(([, v]) => !empty(v)),
        ) as Record<string, PartSurface>,
      }
    : { base: empty(value) ? null : value, parts: g.parts };
  if (!next.base && !Object.keys(next.parts).length) delete all[garment];
  else all[garment] = next;
  const { surface: _old, ...rest } = s;
  return patternSpecSchema.parse(Object.keys(all).length ? { ...rest, surface: all } : rest);
}

/** "navy (#1e3a8a) with white 8 mm vertical stripes, in Cotton poplin" */
export function describePartSurface(s: PartSurface): string {
  const out: string[] = [];
  const name = (hex: string) => `${colorName(hex).toLowerCase()} (${hex})`;
  const ground = s.color
    ? s.colorName
      ? `${s.colorName} (${s.color})`
      : name(s.color)
    : s.colorName;
  const p = s.print && s.print.kind !== 'solid' ? s.print : null;
  if (p) {
    const colours = p.colors.map(name).join(' and ');
    const kind = (PRINT_LABELS[p.kind] ?? p.kind).toLowerCase();
    const dir = p.kind === 'stripes' || p.kind === 'checks' ? `${p.direction} ` : '';
    out.push(
      `${ground ? `${ground} ground with ` : ''}${colours ? `${colours} ` : ''}${dir}${kind} print, repeat about ${p.scaleMm} mm`,
    );
  } else if (ground) out.push(`solid ${ground}`);
  if (s.fabricName) out.push(`fabric: ${s.fabricName}`);
  if (s.fabricAssetId) out.push('fabric as in the attached fabric picture');
  return out.join('; ');
}

/**
 * The colours, prints and fabrics of a design in words, one line per garment and part — for the
 * tech pack text and the prompts of the AI images. Empty when nothing is set.
 */
export function describeSurface(spec: PatternSpec): string[] {
  const s = patternSpecSchema.parse(spec);
  if (!s.surface) return [];
  const lines: string[] = [];
  const multi = garmentsOf(s).length > 1;
  for (const g of garmentsOf(s)) {
    const surf = s.surface[g.key];
    if (!surf) continue;
    const who = multi ? `${garmentName(garmentSpec(s, g.key))}: ` : '';
    if (surf.base) lines.push(`${who}whole garment — ${describePartSurface(surf.base)}`);
    for (const [part, ps] of Object.entries(surf.parts))
      lines.push(
        `${who}${(PART_TITLES[part as PartId] ?? part).toLowerCase()} — ${describePartSurface(ps)}`,
      );
  }
  return lines;
}

/** What a fabric reading says (the fabric start's AI reading, ADR-066). */
export interface FabricLook {
  colors?: readonly string[];
  pattern?: string;
  motif?: string;
  texture?: string;
  likelyMaterial?: string | null;
  weight?: string;
}

const PRINT_OF: Record<string, PartSurfaceInput['print']> = {
  stripe: { kind: 'stripes' },
  stripes: { kind: 'stripes' },
  striped: { kind: 'stripes' },
  check: { kind: 'checks' },
  checks: { kind: 'checks' },
  plaid: { kind: 'checks' },
  gingham: { kind: 'checks' },
  floral: { kind: 'floral' },
  geometric: { kind: 'geometric' },
  dots: { kind: 'dots' },
  polka: { kind: 'dots' },
  animal: { kind: 'animal' },
  camouflage: { kind: 'camouflage' },
};

/** A palette colour for a colour word ("navy", "light blue") — null when unknown. */
export function colorFromName(name: string): string | null {
  const n = name.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(n)) return n;
  const exact = PALETTE.find((p) => p.name.toLowerCase() === n);
  if (exact) return exact.hex;
  const part = PALETTE.find((p) => n.includes(p.name.toLowerCase()));
  if (part) return part.hex;
  const word = PALETTE.find((p) =>
    p.name
      .toLowerCase()
      .split(' ')
      .some((w) => n.includes(w)),
  );
  return word?.hex ?? null;
}

/**
 * The colours of a design started from a fabric: every garment is made of that fabric — its
 * picture, its colours and print, its name ("Cotton lawn, small white daisies").
 */
export function withFabricSurface(
  spec: PatternSpec,
  fabric: FabricLook,
  fabricAssetId: string | null,
): PatternSpec {
  let s = patternSpecSchema.parse(spec);
  const colors = (fabric.colors ?? []).map(colorFromName);
  const ground = colors[0] ?? null;
  const pattern = (fabric.pattern ?? 'solid').toLowerCase();
  const kind = Object.entries(PRINT_OF).find(([k]) => pattern.includes(k))?.[1];
  const print =
    kind ?? (pattern !== 'solid' && pattern !== 'plain' ? { kind: 'custom' as const } : null);
  const name = [fabric.likelyMaterial, fabric.motif || fabric.texture]
    .filter((x): x is string => !!x && !!x.trim())
    .join(', ')
    .slice(0, 120);
  const surface: PartSurfaceInput = {
    color: ground,
    colorName: fabric.colors?.[0]?.slice(0, 60) ?? null,
    print: print
      ? {
          ...print,
          colors: colors
            .slice(1)
            .filter((c): c is string => !!c)
            .slice(0, 3),
        }
      : null,
    fabricAssetId,
    fabricName: name || null,
  };
  for (const g of garmentsOf(s))
    if (!s.surface?.[g.key]?.base) s = withSurface(s, g.key, null, surface);
  return s;
}
