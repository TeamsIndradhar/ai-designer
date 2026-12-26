import { pieceMaterialId } from '@ai-designer/design-ai';
import type { GarmentDesignState, Material, PatternPiece } from '@ai-designer/garment-model';
import { partOfTemplate, templateOf } from '@ai-designer/pattern-model';

/**
 * What a piece is made with, and what it still needs (owner request 2026-12-22, ADR-125): its fabric, the closures
 * marked on it, its interfacing, and the materials put on its part. Shown as badges on the canvas
 * and in the sidebar. Pure.
 */
export interface PieceNeed {
  key: string;
  type: Material['type'];
  /** What is there or missing: "Fabric", "Buttons"… */
  label: string;
  /** Null: missing. */
  material: Material | null;
}

export const partKeyOf = (p: PatternPiece): string | null => {
  const t = templateOf(p);
  const part = t ? partOfTemplate(t) : null;
  return part ? `${part.garment}:${part.id}` : null;
};

export function pieceNeeds(state: GarmentDesignState, piece: PatternPiece): PieceNeed[] {
  const mats = state.materials ?? [];
  const byId = (id: string | null | undefined) => mats.find((m) => m.id === id) ?? null;
  const out: PieceNeed[] = [];
  const role = piece.fabricRole ?? 'main';
  if (role === 'main')
    out.push({
      key: 'fabric',
      type: 'fabric',
      label: 'Fabric',
      material: byId(pieceMaterialId(state, piece)),
    });
  if (role === 'interfacing')
    out.push({
      key: 'interfacing',
      type: 'interfacing',
      label: 'Interfacing',
      material: mats.find((m) => m.type === 'interfacing') ?? null,
    });
  const marks = new Set((piece.markings ?? []).map((m) => m.kind));
  const closure = (type: 'button' | 'zip', label: string, chosen: string | null | undefined) =>
    out.push({
      key: type,
      type,
      label,
      material: byId(chosen) ?? mats.find((m) => m.type === type) ?? null,
    });
  if (marks.has('button') || marks.has('buttonhole'))
    closure('button', 'Buttons', state.materialChoice?.buttons);
  if (marks.has('zip')) closure('zip', 'Zip', state.materialChoice?.zip);
  const part = partKeyOf(piece);
  if (part)
    for (const m of mats)
      if (
        m.type !== 'fabric' &&
        m.parts?.includes(part) &&
        !out.some((n) => n.material?.id === m.id)
      )
        out.push({ key: m.id, type: m.type, label: m.name, material: m });
  return out;
}
