import {
  materialQuantity,
  materialUnit,
  pieceMaterialId,
  usedMaterials,
} from '@ai-designer/design-ai';
import type { GarmentDesignState, Material, PatternPiece } from '@ai-designer/garment-model';
import { buttonCopies, partOfTemplate, templateOf } from '@ai-designer/pattern-model';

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
  /** Added, but fewer than the pattern needs: what to say about it. */
  short?: string;
}

/**
 * “8 needed, only 5 added”: a material with a typed quantity below what is marked on the pattern.
 * Buttons (and zips) are counted together, as several kinds can share the marks. Null: enough.
 */
export function materialShort(state: GarmentDesignState, m: Material): string | null {
  const own = materialQuantity(state, m);
  if (own.source !== 'entered' || own.n === null) return null;
  const say = (need: number, have: number) => {
    const unit = materialUnit(m.type) === 'm' ? ' m' : '';
    return need - have > 0.01
      ? `${Math.round(need * 100) / 100}${unit} needed, only ${Math.round(have * 100) / 100}${unit} added`
      : null;
  };
  if (m.type === 'button' || m.type === 'zip') {
    const typeOf = new Map((state.materials ?? []).map((x) => [x.id, x.type]));
    const need = (state.patternPieces ?? []).reduce(
      (a, p) =>
        a +
        (p.markings ?? [])
          .filter((x) => x.kind === m.type && (typeOf.get(x.materialId ?? '') ?? m.type) === m.type)
          .reduce((n, x) => n + buttonCopies(p, x), 0),
      0,
    );
    const same = usedMaterials(state).filter((x) => x.type === m.type);
    const all = same.some((x) => x.id === m.id) ? same : [...same, m];
    return say(
      need,
      all.reduce((a, x) => a + (materialQuantity(state, x).n ?? 0), 0),
    );
  }
  const { quantity: _q, partQuantities: _p, ...plain } = m;
  const auto = materialQuantity(state, plain);
  return auto.source === 'pattern' && auto.n !== null ? say(auto.n, own.n) : null;
}

/** What an icon says: the material, what is short of it, or that it is missing. */
export const needLabel = (n: PieceNeed): string =>
  n.material ? [n.material.name, n.short].filter(Boolean).join(': ') : `${n.label} missing`;

/** The Fabric tab is about the fabric only, the Material tab about everything else. */
export const needsOnTab = (needs: readonly PieceNeed[], tab: string): PieceNeed[] =>
  needs.filter((n) =>
    tab === 'fabric' ? n.type === 'fabric' : tab === 'materials' ? n.type !== 'fabric' : true,
  );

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
  // Only the fabric is asked for; another material is warned about once it is added but too few.
  return out.flatMap((n) => {
    if (n.type === 'fabric') return [n];
    if (!n.material) return [];
    const short = materialShort(state, n.material);
    return [short ? { ...n, short } : n];
  });
}
