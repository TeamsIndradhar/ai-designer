import {
  type PatternPiece,
  type Trim,
  TRIM_CATALOG,
  type TrimInfo,
  trimSource,
} from '@ai-designer/garment-model';

import { trimHalves, trimLength } from './trim.js';

/**
 * Trims cut from the garment fabric (ADR-084): a ruffle, a bias binding or a self-covered piping
 * becomes strips to cut — in the cutting list, the cutting layout (so the fabric metres include
 * them) and on the pattern sheet. Long strips are split into lengths that are joined (bias strips
 * at most 60 cm, straight ones 140 cm); the strip includes its allowances. Pure; the strips are
 * derived, never stored in the design.
 */

type Pt = { x: number; y: number };

export interface TrimStripPiece {
  piece: PatternPiece;
  trimId: string;
  grain: 'bias' | 'straight';
  /** Cut size of one strip (mm). */
  widthMm: number;
  lengthMm: number;
  /** Strips per garment (joined end to end). */
  count: number;
}

const MAX_LEN = { bias: 600, straight: 1400 } as const;

const id = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36).padStart(8, '0').slice(0, 12);
};

const rect = (w: number, l: number, bias: boolean): Pt[] => {
  const r: Pt[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: l },
    { x: 0, y: l },
  ];
  if (!bias) return r;
  // Cut at 45° to the grain (the grain runs along y).
  const c = Math.SQRT1_2;
  return r.map((p) => ({
    x: Math.round((p.x - p.y) * c * 10) / 10,
    y: Math.round((p.x + p.y) * c * 10) / 10,
  }));
};

export function trimStripPieces(
  pieces: readonly PatternPiece[],
  trims: readonly Trim[] | undefined,
): TrimStripPiece[] {
  const out: TrimStripPiece[] = [];
  for (const t of trims ?? []) {
    if (trimSource(t) !== 'self') continue;
    const strip = (TRIM_CATALOG[t.kind] as TrimInfo).strip;
    const from = pieces.find((p) => p.pieceId === t.pieceId);
    if (!strip || !from) continue;
    const total = trimLength(from, t) * trimHalves(from, t) * strip.lengthFactor + 20; // + joins / ends
    const width = Math.round(t.widthMm * strip.widthFactor + strip.extraMm);
    const cut = Math.max(1, from.cutQuantity);
    let max: number = MAX_LEN[strip.grain];
    let count = Math.max(1, Math.ceil(total / max));
    // A piece is cut at most 12 times: fewer, longer strips.
    while (count * cut > 12 && count > 1) {
      max *= 1.25;
      count = Math.ceil(total / max);
    }
    const length = Math.round(total / count);
    const bias = strip.grain === 'bias';
    const label = TRIM_CATALOG[t.kind].label;
    const where = t.edge ? t.edge.replace(/_/g, ' ') : 'as drawn';
    const piece: PatternPiece = {
      pieceId: `pat_strip${id(t.id)}`,
      componentId: from.componentId,
      name: `${label} strip — ${from.name} ${where}`,
      outline: rect(width, length, bias),
      seamAllowanceMm: 0,
      grainline: null,
      foldLine: null,
      notches: [],
      cutQuantity: Math.min(12, count * cut),
      mirrored: false,
      fabricRole: from.fabricRole ?? 'main',
      source: 'generated',
      status: 'provisional',
      notes: [
        `${bias ? 'Bias' : 'Straight-grain'} strip ${width} × ${length} mm${count > 1 ? `, ${count} joined end to end` : ''}; allowances included.`,
      ],
    } as unknown as PatternPiece;
    out.push({ piece, trimId: t.id, grain: strip.grain, widthMm: width, lengthMm: length, count });
  }
  return out;
}
