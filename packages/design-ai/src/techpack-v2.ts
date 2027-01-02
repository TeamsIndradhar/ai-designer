import {
  DEFAULT_CURRENCY,
  DEFAULT_VERIFIED_NAME,
  type GarmentDesignState,
  type Material,
  type PatternPiece,
  type ProductionOrder,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import {
  buildMarker,
  gradeDesign,
  metresToBuy,
  markerSvg,
  PART_TITLES,
  type PartId,
  partOfTemplate,
  specForSize,
  templateOf,
  trimStripPieces,
  trimUses,
  buttonCopies,
} from '@ai-designer/pattern-model';

import { type BomBySize, trimKey as trimBomKey } from './techpack-bom.js';
import type { TechPackSizing } from './techpack-sizes.js';
import { buildTechPack, type TechPackDocument, type TechPackInput } from './techpack.js';

/**
 * The build-only tech pack (owner request R7, ADR-098): what is needed to make the garment, from
 * the design's materials (R5) — which fabric each piece is cut from, a cutting layout per fabric
 * with metres per size, a bill of materials with pictures, and the materials it still needs
 * (asked for when generating; skipped ones are "to be specified"). Pure.
 */

/** Materials a garment is expected to have; `need` when the pattern asks for it. */
export interface NeededMaterial {
  key: string;
  label: string;
  type: Material['type'];
  /** Present in the materials (or named by a part surface without a material). */
  found: boolean;
}

const labelKinds = [
  { key: 'main_label', label: 'Main label', test: (n: string) => !/size|care/i.test(n) },
  { key: 'size_label', label: 'Size label', test: (n: string) => /size/i.test(n) },
  { key: 'care_label', label: 'Care label', test: (n: string) => /care|wash/i.test(n) },
] as const;

/** What the garment needs from the materials, and whether each is there. */
export function neededMaterials(
  state: Pick<GarmentDesignState, 'materials' | 'patternPieces' | 'patternSpec'>,
): NeededMaterial[] {
  const mats = state.materials ?? [];
  const has = (t: Material['type'], test?: (name: string) => boolean) =>
    mats.some((m) => m.type === t && (!test || test(m.name)));
  const marks = (state.patternPieces ?? []).flatMap((p) => p.markings ?? []);
  const out: NeededMaterial[] = [
    { key: 'main_fabric', label: 'Main fabric', type: 'fabric', found: has('fabric') },
  ];
  // A part coloured with a named fabric that is not in the materials.
  for (const [garment, s] of Object.entries(state.patternSpec?.surface ?? {}))
    for (const [part, p] of Object.entries(s.parts))
      if (p.fabricName && !p.materialId)
        out.push({
          key: `fabric_${garment}_${part}`,
          label: `${p.fabricName} (${part})`,
          type: 'fabric',
          found: mats.some((m) => m.type === 'fabric' && m.name === p.fabricName),
        });
  // Snaps and hooks (ADR-134) are marked like buttons, with a material of their own.
  const known = new Set(mats.map((m) => m.id));
  const buttons = marks.filter((m) => m.kind === 'button');
  if (
    buttons.some((m) => !(m.materialId && known.has(m.materialId))) ||
    (!buttons.length && marks.some((m) => m.kind === 'buttonhole')) ||
    (has('button') && buttons.length)
  )
    out.push({ key: 'buttons', label: 'Buttons', type: 'button', found: has('button') });
  if (marks.some((m) => m.kind === 'zip'))
    out.push({ key: 'zip', label: 'Zip', type: 'zip', found: has('zip') });
  for (const l of labelKinds)
    out.push({ key: l.key, label: l.label, type: 'label', found: has('label', l.test) });
  return out;
}

/** The material a piece is cut from: its part's fabric, else the garment's (R5 surfaces). */
export function pieceMaterialId(state: GarmentDesignState, piece: PatternPiece): string | null {
  if (piece.fabricRole && piece.fabricRole !== 'main') return null;
  const t = templateOf(piece);
  const part = t ? partOfTemplate(t) : null;
  const surf = state.patternSpec?.surface ?? {};
  const g = surf[part?.garment ?? 'main'] ?? surf['main'];
  return (part ? g?.parts[part.id]?.materialId : null) ?? g?.base?.materialId ?? null;
}

/** A bought trim on the pattern (lace, piping…): metres per size and its price (ADR-128). */
export interface TrimCost {
  /** Where its verified amount is kept (ADR-131). */
  key?: string;
  name: string;
  metres: (number | null)[];
  price: number | null;
  currency: string;
  /** The design's material it is made of: counted and priced there instead (ADR-133). */
  materialId?: string;
}

export interface Layouts {
  sizes: string[];
  markers: FabricMarker[];
  trims?: TrimCost[];
}

export interface FabricMarker {
  /** Material id, or the fabric role (`main`, `lining`, `interfacing`) without one. */
  key: string;
  name: string;
  pictureAssetId: string | null;
  fabricWidthMm: number;
  pieceCount: number;
  efficiency: number;
  /** Metres per size (+5 %), in the order of `sizes`; null where a size could not be graded. */
  metres: (number | null)[];
  /** The metres a person verified instead (ADR-131). */
  verified?: (number | null)[];
  /** Base-size layout. */
  svg: string;
}

const ROLE_NAMES: Record<string, string> = {
  main: 'Main fabric',
  lining: 'Lining',
  interfacing: 'Interfacing',
};

/** One cutting layout per fabric: pieces grouped by the material they are cut from. */
export function fabricMarkers(
  state: GarmentDesignState,
  sizing: TechPackSizing | null | undefined,
): Layouts {
  const pieces = state.patternPieces ?? [];
  if (!pieces.length || !state.patternSpec) return { sizes: [], markers: [] };
  const drawn = patternSpecSchema.parse(state.patternSpec);
  const baseSize = sizing?.baseSize || drawn.size;
  const sizes = sizing?.sizes.length
    ? sizing.sizes.includes(baseSize)
      ? sizing.sizes
      : [baseSize, ...sizing.sizes]
    : [baseSize];
  const chart = {
    ...drawn,
    ...(sizing ? { sizeSystem: sizing.system } : {}),
    ...(sizing?.customChart ? { customChart: sizing.customChart } : {}),
  };
  const mats = new Map((state.materials ?? []).map((m) => [m.id, m]));
  const keyOf = (p: PatternPiece) =>
    pieceMaterialId(state, p) ?? (p.fabricRole && p.fabricRole !== 'main' ? p.fabricRole : 'main');
  const groupsFor = (list: readonly PatternPiece[], trims: GarmentDesignState['trims']) => {
    const all = [...list, ...trimStripPieces(list, trims).map((x) => x.piece)];
    const groups = new Map<string, PatternPiece[]>();
    for (const p of all) groups.set(keyOf(p), [...(groups.get(keyOf(p)) ?? []), p]);
    return groups;
  };
  const widthOf = (key: string) =>
    key === 'interfacing' ? 900 : (mats.get(key)?.widthCm ?? 150) * 10;
  const usesOf = (list: readonly PatternPiece[], trims: GarmentDesignState['trims']) =>
    trimUses(list, trims ?? []).filter((u) => u.source !== 'self');
  const uses: (ReturnType<typeof usesOf> | null)[] = sizes.map(() => null);
  const perSize = sizes.map((size, i) => {
    if (size === baseSize) {
      uses[i] = usesOf(pieces, state.trims);
      return groupsFor(pieces, state.trims);
    }
    try {
      const g = gradeDesign(pieces, state.trims, drawn, specForSize(chart, size));
      uses[i] = usesOf(g.pieces, g.trims);
      return groupsFor(g.pieces, g.trims);
    } catch {
      return null;
    }
  });
  const base = perSize[sizes.indexOf(baseSize)]!;
  const order = [...base.keys()].sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : 0));
  const markers = order.map((key): FabricMarker => {
    const m = mats.get(key);
    const layout = buildMarker(base.get(key)!, { fabricWidthMm: widthOf(key), fabricRole: key });
    return {
      key,
      name: m?.name ?? ROLE_NAMES[key] ?? key,
      pictureAssetId: m?.assetIds[0] ?? null,
      fabricWidthMm: layout.fabricWidthMm,
      pieceCount: layout.pieceCount,
      efficiency: layout.efficiency,
      metres: perSize.map((g) => {
        const list = g?.get(key);
        if (!list) return null;
        const mk = buildMarker(list, { fabricWidthMm: widthOf(key), fabricRole: key });
        return Math.round(((mk.lengthMm * 1.05) / 1000) * 100) / 100;
      }),
      svg: markerSvg({ ...layout, fabricRole: m?.name ?? ROLE_NAMES[key] ?? key }),
    };
  });
  // The same trim (kind, colour, width, article, price) is one row, as in the bill of materials.
  const trimKey = (u: ReturnType<typeof usesOf>[number]) =>
    [
      u.kind,
      u.color,
      Math.round(u.widthMm),
      u.name,
      u.supplier,
      u.article,
      u.pricePerMetre,
      u.currency,
      u.materialId ?? '',
    ].join('|');
  const trims = (uses[sizes.indexOf(baseSize)] ?? []).map((u): TrimCost => ({
    key: trimBomKey(u),
    name: u.name ? `${u.label} — ${u.name}` : u.label,
    metres: uses.map((list) => {
      const v = list?.find((x) => trimKey(x) === trimKey(u));
      return v ? metresToBuy(v.lengthMm) : null;
    }),
    price: u.pricePerMetre,
    currency: u.currency,
    ...(u.materialId ? { materialId: u.materialId } : {}),
  }));
  return { sizes, markers, trims };
}

export interface MaterialBomRow {
  materialId: string | null;
  type: Material['type'];
  name: string;
  pictureAssetId: string | null;
  placement: string;
  /** Quantity per size, in the order of `sizes`. */
  perSize: string[];
  supplier: string;
  price: string;
  status: 'specified' | 'to_be_specified';
  notes: string;
  /** The notes without the single garment's layout figures, for the production list. */
  buyNotes?: string;
  /** Where a verified amount is kept; absent when the row cannot have one (ADR-131). */
  key?: string;
  unit?: string;
  /** What the system worked out for each size, whether or not `perSize` was verified. */
  system?: (number | null)[];
  /** A person verified the amount shown in `perSize`. */
  verified?: boolean;
  /** Quality or remark entered with the verified amount. */
  remark?: string;
}

/** "1.25 m", "8", "2 pair", "—". */
export const amountText = (q: number | null | undefined, unit: string): string =>
  q === null || q === undefined
    ? '—'
    : unit === 'm'
      ? `${q.toFixed(2)} m`
      : unit === 'pair'
        ? `${q} pair`
        : String(q);

/** The row with what a person verified for it (ADR-131). */
function withVerified(
  state: GarmentDesignState,
  sizes: readonly string[],
  row: MaterialBomRow & { key: string; unit: string; system: (number | null)[] },
): MaterialBomRow {
  const amounts = verifiedQuantities(state, row.key, sizes, row.unit, row.system);
  const remark = state.materialChoice?.bom?.rows?.[row.key]?.note?.trim();
  return {
    ...row,
    ...(amounts ? { verified: true, perSize: amounts.map((q) => amountText(q, row.unit)) } : {}),
    ...(remark ? { remark } : {}),
  };
}

/**
 * The trims, notions and textiles the pattern itself asks for (lace, elastic, hooks…), as rows of
 * the bill of materials. Buttons, zips and labels come from the materials instead.
 */
export function patternBomRows(
  state: GarmentDesignState,
  bySize: BomBySize | null | undefined,
): MaterialBomRow[] {
  const own = new Set((state.materials ?? []).map((m) => m.id));
  return (bySize?.rows ?? [])
    .filter(
      (r) =>
        r.type === 'trim' &&
        // A trim made of one of the materials is in that material's row.
        !(r.materialId && own.has(r.materialId)) &&
        !/^(buttons?|zip|thread)\b|label|estimated cost/i.test(r.item),
    )
    .map((r) => {
      const row: MaterialBomRow = {
        materialId: null,
        type: 'trim',
        name: r.item,
        pictureAssetId: null,
        placement: r.placement,
        perSize: r.perSize,
        supplier: '',
        price: '',
        status: 'specified',
        // Prices belong to the costing only.
        notes: r.notes.replace(/ [A-Z]{3} [\d.]+\/m\./, ''),
      };
      const parsed = r.perSize.map(parseQty);
      const unit = parsed.find((q) => q)?.unit;
      // Strips cut from the garment's own fabric have no amount of their own.
      if (!unit) return row;
      return withVerified(state, bySize!.sizes, {
        ...row,
        key: r.key ?? `item:${r.item}`,
        unit,
        system: parsed.map((q) => q?.n ?? null),
      });
    });
}

/** "Front (6), Sleeve (2)": the parts a material was put on (ADR-125), with typed quantities. */
const partNames = (m: Material) =>
  (m.parts ?? [])
    .flatMap((k) => {
      const title = PART_TITLES[k.slice(k.indexOf(':') + 1) as PartId];
      if (!title) return [];
      const n = typeof m.quantity === 'number' ? undefined : m.partQuantities?.[k];
      return [
        n === undefined ? title : `${title} (${n}${materialUnit(m.type) === 'm' ? ' m' : ''})`,
      ];
    })
    .join(', ');

/** "Front — hem; Back — hem", "Sleeve": where the pattern shows a material (ADR-133). */
const markedPlaces = (state: GarmentDesignState, materialId: string): string =>
  [
    ...new Set([
      ...trimUses(
        state.patternPieces ?? [],
        (state.trims ?? []).filter((t) => t.materialId === materialId),
      ).flatMap((u) => u.placements),
      ...(state.patternPieces ?? [])
        .filter((p) => p.markings?.some((m) => m.materialId === materialId))
        .map((p) => p.name),
    ]),
  ].join('; ');

const PER: Partial<Record<Material['type'], string>> = { fabric: 'm', trim: 'm', interfacing: 'm' };

/** What a material is counted and priced in. */
export const materialUnit = (type: Material['type']): 'm' | 'pc' =>
  PER[type] === 'm' ? 'm' : 'pc';

const partKey = (p: PatternPiece): string | null => {
  const t = templateOf(p);
  const part = t ? partOfTemplate(t) : null;
  return part ? `${part.garment}:${part.id}` : null;
};

/** Where a quantity comes from: typed, counted on the pattern, one by default, or not known. */
export type QuantitySource = 'entered' | 'pattern' | 'assumed' | 'unknown';

/**
 * How much of a material one garment needs (ADR-128; fabrics come from their cutting layout). A
 * typed total wins, then the typed quantities per part; else the button and zip marks of the
 * pattern, one piece for labels and per part, and unknown for metres and thread.
 */
export function materialQuantity(
  state: Pick<GarmentDesignState, 'materials' | 'patternPieces' | 'materialChoice' | 'trims'>,
  m: Material,
): { n: number | null; source: QuantitySource } {
  if (typeof m.quantity === 'number') return { n: m.quantity, source: 'entered' };
  const known = new Set((state.materials ?? []).map((x) => x.id));
  // Marks given to a material of their own are not this one's (ADR-133).
  const marks = (part?: string) =>
    (state.patternPieces ?? [])
      .filter((p) => !part || partKey(p) === part)
      .reduce(
        (a, p) =>
          a +
          (p.markings ?? []).filter(
            (x) => x.kind === m.type && !(x.materialId && known.has(x.materialId)),
          ).length,
        0,
      );
  const parts = m.parts ?? [];
  const typed = m.partQuantities ?? {};
  if (parts.some((k) => typed[k] !== undefined)) {
    const each = parts.map(
      (k) =>
        typed[k] ??
        (m.type === 'button' || m.type === 'zip'
          ? marks(k)
          : materialUnit(m.type) === 'm' || m.type === 'thread'
            ? 0
            : 1),
    );
    return { n: round2(each.reduce((a, b) => a + b, 0)), source: 'entered' };
  }
  const given = markedCount(state.patternPieces ?? [], m.id);
  if (m.type === 'button' || m.type === 'zip') {
    const main = closureId(state, m.type);
    // Marked for this button itself; the marks nobody else has belong to the closure.
    if (given && main && main !== m.id) return { n: given, source: 'pattern' };
    if (main && main !== m.id && parts.length) return { n: parts.length, source: 'assumed' };
    // The closure takes every mark, except those on parts another button or zip was put on.
    const elsewhere = new Set(
      (state.materials ?? [])
        .filter((x) => x.type === m.type && x.id !== m.id)
        .flatMap((x) => x.parts ?? []),
    );
    const n = given + marks() - [...elsewhere].reduce((a, k) => a + marks(k), 0);
    if (n > 0) return { n, source: 'pattern' };
    return m.type === 'zip' ? { n: 1, source: 'assumed' } : { n: null, source: 'unknown' };
  }
  if (materialUnit(m.type) === 'm') {
    const laid = trimMetres(state, m.id);
    if (laid !== null) return { n: laid, source: 'pattern' };
  }
  if (given) return { n: given, source: 'pattern' };
  if (m.type === 'label' || (m.type === 'other' && parts.length))
    return { n: Math.max(1, parts.length), source: 'assumed' };
  return { n: null, source: 'unknown' };
}

/**
 * How often a material is marked on the pattern for one garment (ADR-133). Buttons and zips are
 * marked where they are sewn on; anything else is on every piece cut, and on both halves of a piece
 * drawn as a half unless it sits on the fold.
 */
export function markedCount(pieces: readonly PatternPiece[], materialId: string): number {
  let n = 0;
  for (const p of pieces)
    for (const x of p.markings ?? [])
      if (x.materialId === materialId)
        n +=
          x.kind === 'button'
            ? buttonCopies(p, x)
            : x.kind === 'zip'
              ? 1
              : x.kind === 'buttonhole'
                ? 0
                : x.oneSide
                  ? 1
                  : Math.max(1, p.cutQuantity) *
                    (p.foldLine && !onFold(p.foldLine, x.points) ? 2 : 1);
  return n;
}

/** The mark lies across the fold or has its middle on it: one whole mark, not one per half. */
function onFold(
  fold: NonNullable<PatternPiece['foldLine']>,
  points: readonly { x: number; y: number }[],
): boolean {
  const dx = fold.to.x - fold.from.x;
  const dy = fold.to.y - fold.from.y;
  const L = Math.hypot(dx, dy) || 1;
  const d = points.map((p) => ((p.x - fold.from.x) * dy - (p.y - fold.from.y) * dx) / L);
  const lo = Math.min(...d);
  const hi = Math.max(...d);
  return Math.abs((lo + hi) / 2) < 2 || (lo < -2 && hi > 2);
}

/** Metres to buy of a material sewn on as a trim; null when no trim is made of it. */
function trimMetres(
  state: Pick<GarmentDesignState, 'patternPieces' | 'trims'>,
  materialId: string,
): number | null {
  const own = trimUses(
    state.patternPieces ?? [],
    (state.trims ?? []).filter((t) => t.materialId === materialId),
  ).filter((u) => u.source !== 'self');
  return own.length ? metresToBuy(own.reduce((a, u) => a + u.lengthMm, 0)) : null;
}

/** The button or zip that closes the garment: the chosen one, else the first. */
function closureId(
  state: Pick<GarmentDesignState, 'materials' | 'materialChoice'>,
  type: 'button' | 'zip',
): string | null {
  const all = (state.materials ?? []).filter((m) => m.type === type);
  const chosen = type === 'button' ? state.materialChoice?.buttons : state.materialChoice?.zip;
  return (all.find((m) => m.id === chosen) ?? all[0])?.id ?? null;
}

/** The verified column's name (ADR-131). */
export const verifiedName = (state: Pick<GarmentDesignState, 'materialChoice'>): string =>
  state.materialChoice?.bom?.columnName?.trim() || DEFAULT_VERIFIED_NAME;

const sizeOf = (state: GarmentDesignState) =>
  state.patternSpec ? patternSpecSchema.parse(state.patternSpec).size : '—';

/**
 * The amounts a person verified for a row, one per size; null when the row has none (ADR-131). A
 * size without its own amount follows the base size (else the first size entered): metres in the
 * proportion the system found between the two sizes, counted things the same number.
 */
export function verifiedQuantities(
  state: GarmentDesignState,
  key: string,
  sizes: readonly string[],
  unit: string,
  system: readonly (number | null)[],
): (number | null)[] | null {
  const typed = state.materialChoice?.bom?.rows?.[key]?.perSize;
  if (!typed) return null;
  const base = sizeOf(state);
  const ref =
    typed[base] !== undefined && sizes.includes(base)
      ? base
      : sizes.find((s) => typed[s] !== undefined);
  if (ref === undefined) return null;
  const from = system[sizes.indexOf(ref)];
  return sizes.map((s, i) => {
    const own = typed[s];
    if (own !== undefined) return own;
    const here = system[i];
    return unit === 'm' && from && here !== null && here !== undefined
      ? round2((here * typed[ref]!) / from)
      : typed[ref]!;
  });
}

/** Whether a person entered an amount for the row. */
const isVerified = (state: GarmentDesignState, key: string) =>
  Object.keys(state.materialChoice?.bom?.rows?.[key]?.perSize ?? {}).length > 0;

/** What the garment needs of a material in every size: verified, else worked out by the system. */
function quantities(state: GarmentDesignState, m: Material, layouts: Layouts): (number | null)[] {
  const system = systemQuantities(state, m, layouts);
  const sizes = layouts.sizes.length ? layouts.sizes : [sizeOf(state)];
  return verifiedQuantities(state, m.id, sizes, materialUnit(m.type), system) ?? system;
}

/** The quantity of a material in every size: fabric and interfacing from the layouts. */
function systemQuantities(
  state: GarmentDesignState,
  m: Material,
  layouts: Layouts,
): (number | null)[] {
  const n = Math.max(1, layouts.sizes.length);
  const metres = (key: string) => {
    const x = layouts.markers.find((l) => l.key === key);
    return x ? Array.from({ length: n }, (_, i) => x.metres[i] ?? null) : null;
  };
  if (m.type === 'fabric') return metres(m.id) ?? Array.from({ length: n }, () => null);
  const q = materialQuantity(state, m);
  // Sewn on as a trim: every size has its own length (ADR-133).
  const sewn = (layouts.trims ?? []).filter((t) => t.materialId === m.id);
  if (q.source === 'pattern' && sewn.length)
    return Array.from({ length: n }, (_, i) =>
      sewn.reduce<number | null>((a, t) => {
        const v = t.metres[i] ?? null;
        return a === null || v === null ? null : round2(a + v);
      }, 0),
    );
  if (q.n === null && m.type === 'interfacing' && firstInterfacing(state)?.id === m.id) {
    const laid = metres('interfacing');
    if (laid) return laid;
  }
  return Array.from({ length: n }, () => q.n);
}

/** The interfacing the interfacing pieces are cut from. */
const firstInterfacing = (state: GarmentDesignState) =>
  usedMaterials(state).find((m) => m.type === 'interfacing') ?? null;

/**
 * The materials the garment actually uses (owner request S6), not every one added to the design:
 * fabrics cut for at least one piece; the buttons / zip chosen in the configuration (else the only
 * one, when the pattern has buttons / a zip) and any other put on a part or given a quantity; labels, thread, interfacing, trims and other items as
 * they are listed.
 */
export function usedMaterials(state: GarmentDesignState): Material[] {
  const mats = state.materials ?? [];
  const marks = (state.patternPieces ?? []).flatMap((p) => p.markings ?? []);
  const hasButtons = marks.some((m) => m.kind === 'button' || m.kind === 'buttonhole');
  const hasZip = marks.some((m) => m.kind === 'zip');
  const choice = state.materialChoice;
  const cut = new Set(
    (state.patternPieces ?? []).map((p) => pieceMaterialId(state, p)).filter(Boolean),
  );
  const closure = (type: 'button' | 'zip', needed: boolean, chosen: string | null | undefined) => {
    const all = mats.filter((m) => m.type === type);
    if (chosen && all.some((m) => m.id === chosen)) return new Set([chosen]);
    return new Set(needed && all.length ? [all[0]!.id] : []);
  };
  // Other buttons and zips count when they are put on a part or have a quantity (ADR-128).
  const marked = new Set([
    ...marks.map((m) => m.materialId),
    ...(state.trims ?? []).map((t) => t.materialId),
  ]);
  const placed = (m: Material) =>
    !!m.parts?.length || (typeof m.quantity === 'number' && m.quantity > 0) || marked.has(m.id);
  const buttons = closure('button', hasButtons, choice?.buttons);
  const zips = closure('zip', hasZip || !!choice?.zip, choice?.zip);
  const list = mats.filter((m) =>
    m.type === 'fabric'
      ? cut.has(m.id)
      : m.type === 'button'
        ? buttons.has(m.id) || placed(m)
        : m.type === 'zip'
          ? zips.has(m.id) || placed(m)
          : !choice?.extras || choice.extras.includes(m.id) || marked.has(m.id),
  );
  return groupMaterials(list);
}

/** Order of the bill of materials and the costing: every fabric, then every button, and so on. */
const GROUPS: readonly Material['type'][] = [
  'fabric',
  'interfacing',
  'button',
  'zip',
  'thread',
  'trim',
  'label',
  'other',
];

/** The same kind of material together (ADR-129), in the order they were added within a kind. */
export const groupMaterials = <T extends { type: Material['type'] }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => GROUPS.indexOf(a.type) - GROUPS.indexOf(b.type));

/** The headings of the groups. */
export const MATERIAL_GROUP_TITLES: Record<Material['type'], string> = {
  fabric: 'Fabrics',
  interfacing: 'Interfacing',
  button: 'Buttons',
  zip: 'Zips',
  thread: 'Threads',
  trim: 'Trims',
  label: 'Labels',
  other: 'Other',
};

/**
 * The design with only some sizes on order (ADR-129): the tech pack, the production order and the
 * costing all count the sizes chosen for the tech pack and no others.
 */
export function withOnlySizes<T extends Pick<GarmentDesignState, 'materialChoice'>>(
  state: T,
  sizes: readonly string[] | null | undefined,
): T {
  const choice = state.materialChoice;
  if (!sizes?.length || !choice) return state;
  return {
    ...state,
    materialChoice: {
      ...choice,
      production: Object.fromEntries(
        Object.entries(choice.production ?? {}).filter(([s]) => sizes.includes(s)),
      ),
    },
  };
}

/** The sizes of the tech pack: the base, and the chosen ones — else those with a quantity. */
export function chosenSizes(
  choice:
    | Pick<NonNullable<GarmentDesignState['materialChoice']>, 'techpackSizes' | 'production'>
    | null
    | undefined,
  all: readonly string[],
  baseSize: string,
): string[] {
  const wanted = new Set(
    choice?.techpackSizes ??
      Object.entries(choice?.production ?? {})
        .filter(([, n]) => n > 0)
        .map(([s]) => s),
  );
  return all.filter((s) => s === baseSize || wanted.has(s));
}

export interface CostingRow {
  /** The design's material; null for a trim drawn on the pattern. */
  materialId?: string | null;
  /** The row of the bill of materials it prices (ADR-131). */
  key?: string;
  /** The quantity was verified by a person (ADR-131). */
  verified?: boolean;
  name: string;
  type: Material['type'];
  /** What one unit is (m, piece). */
  unit: string;
  /** Quantity per garment, per size (null: unknown). */
  qty: (number | null)[];
  rate: number | null;
  cost: (number | null)[];
}

/** The cost of one garment of a size, line by line (ADR-126). */
export interface CostBreakdown {
  materials: number;
  /** Extra material for cutting loss and defects. */
  wastage: number;
  /** Cutting, stitching, finishing, packing, other and the named extra costs. */
  making: number;
  overhead: number;
  /** Everything above: what one garment costs to make. */
  cost: number;
  margin: number;
  /** Cost + margin. */
  price: number;
}

export interface Costing {
  currency: string | null;
  sizes: string[];
  rows: CostingRow[];
  /** Cost of one garment per size (null when nothing is known about it). */
  unitCost: (number | null)[];
  /** Garments to produce per size (production order). */
  production: number[];
  /** Unit cost × production, summed over the sizes (null when nothing is to be produced). */
  total: number | null;
  /** Materials without a rate (left out of the totals). */
  noRate: string[];
  /** ADR-126 (absent on older tech packs): the drawn size, the making costs and each size's lines. */
  baseSize?: string;
  making?: { label: string; amount: number }[];
  wastagePct?: number;
  overheadPct?: number;
  marginPct?: number;
  breakdown?: (CostBreakdown | null)[];
  /** Materials priced in another currency (left out of the totals). */
  otherCurrency?: string[];
}

const MAKING: readonly [keyof ProductionOrder, string][] = [
  ['cutting', 'Cutting'],
  ['stitching', 'Stitching'],
  ['finishing', 'Finishing'],
  ['packing', 'Packing'],
  ['other', 'Decorations and other'],
];

/**
 * The costing (S6, ADR-126): each used material's quantity per garment and its rate, then the
 * production order's making costs and percentages — for one garment of every size, and for the
 * quantities to produce. The currency is the order's, else the materials' own, else INR.
 */
export function costing(state: GarmentDesignState, layouts: Layouts): Costing {
  const base = state.patternSpec ? patternSpecSchema.parse(state.patternSpec).size : '—';
  const sizes = layouts.sizes.length ? layouts.sizes : [base];
  const used = usedMaterials(state);
  const own = new Set(used.map((m) => m.id));
  // A trim made of one of the materials is counted and priced in that material's row (ADR-133).
  const trims = (layouts.trims ?? []).filter((t) => !(t.materialId && own.has(t.materialId)));
  const order = state.materialChoice?.order ?? {};
  const currencies = [
    ...new Set(
      [...used, ...trims.filter((t) => t.price !== null)].map((m) => m.currency).filter(Boolean),
    ),
  ] as string[];
  const currency = order.currency ?? (currencies.length === 1 ? currencies[0]! : DEFAULT_CURRENCY);
  const foreign = (m: { price: number | null; currency: string | null }) =>
    m.price !== null && !!m.currency && m.currency !== currency;
  const rows: CostingRow[] = used.map((m) => {
    const qty = quantities(state, m, layouts);
    const rate = foreign(m) ? null : m.price;
    return {
      materialId: m.id,
      key: m.id,
      ...(isVerified(state, m.id) ? { verified: true } : {}),
      name: m.name,
      type: m.type,
      unit: PER[m.type] ?? 'pc',
      qty,
      rate,
      cost: qty.map((q) => (q !== null && rate !== null ? round2(q * rate) : null)),
    };
  });
  for (const t of trims) {
    const rate = foreign(t) ? null : t.price;
    const qty = (t.key ? verifiedQuantities(state, t.key, sizes, 'm', t.metres) : null) ?? t.metres;
    rows.push({
      materialId: null,
      ...(t.key ? { key: t.key } : {}),
      ...(t.key && isVerified(state, t.key) ? { verified: true } : {}),
      name: t.name,
      type: 'trim',
      unit: 'm',
      qty,
      rate,
      cost: qty.map((q) => (q !== null && rate !== null ? round2(q * rate) : null)),
    });
  }
  const making = MAKING.flatMap(([k, label]) => {
    const amount = order[k];
    return typeof amount === 'number' && amount > 0 ? [{ label, amount }] : [];
  });
  for (const x of order.extra ?? [])
    if (x.amount > 0) making.push({ label: x.name, amount: x.amount });
  const makingSum = round2(making.reduce((a, x) => a + x.amount, 0));
  const wastagePct = order.wastagePct ?? 0;
  const overheadPct = order.overheadPct ?? 0;
  const marginPct = order.marginPct ?? 0;
  // The sum of the costs that are known (a material without a rate or a quantity for a size is
  // left out and listed under the table).
  const breakdown = sizes.map((_, i): CostBreakdown | null => {
    const known = rows.filter((r) => r.cost[i] !== null && r.cost[i] !== undefined);
    if (!known.length && !makingSum) return null;
    const materials = round2(known.reduce((a, r) => a + r.cost[i]!, 0));
    const wastage = round2((materials * wastagePct) / 100);
    const overhead = round2(((materials + wastage + makingSum) * overheadPct) / 100);
    const cost = round2(materials + wastage + makingSum + overhead);
    const margin = round2((cost * marginPct) / 100);
    return {
      materials,
      wastage,
      making: makingSum,
      overhead,
      cost,
      margin,
      price: round2(cost + margin),
    };
  });
  const unitCost = breakdown.map((b) => b?.cost ?? null);
  const prod = state.materialChoice?.production ?? {};
  const production = sizes.map((s) => prod[s] ?? 0);
  const total = production.some((n) => n > 0)
    ? unitCost.every((u, i) => u !== null || production[i] === 0)
      ? round2(unitCost.reduce<number>((a, u, i) => a + (u ?? 0) * production[i]!, 0))
      : null
    : null;
  const priced = [...used, ...trims];
  const others = priced.filter(foreign).map((m) => `${m.name} (${m.currency})`);
  return {
    currency,
    sizes,
    rows: groupMaterials(rows),
    unitCost,
    production,
    total,
    noRate: rows
      .filter((r, i) => !foreign(priced[i]!) && (r.rate === null || r.qty.every((q) => q === null)))
      .map((r) => r.name),
    baseSize: sizes.includes(base) ? base : sizes[0]!,
    making,
    wastagePct,
    overheadPct,
    marginPct,
    breakdown,
    otherCurrency: others,
  };
}

export interface ProductionBomRow {
  /** The row of the bill of materials it buys (ADR-131). */
  key?: string;
  materialId?: string | null;
  type: Material['type'];
  name: string;
  /** Colour, composition, width, size: what the buyer must match. */
  details: string;
  supplier: string;
  unit: string;
  /** Quantity for all garments of each size (null: not known from the pattern). */
  perSize: (number | null)[];
  /** The amount per garment was verified by a person (ADR-131). */
  verified?: boolean;
  /** All sizes, before wastage. */
  needed: number | null;
  /** With wastage, rounded up to what can be bought. */
  toBuy: number | null;
  status: 'specified' | 'to_be_specified';
}

/** What to buy for the whole production order (ADR-126). */
export interface ProductionBom {
  sizes: string[];
  quantities: number[];
  garments: number;
  wastagePct: number;
  rows: ProductionBomRow[];
  /** Ordered sizes that are not in this tech pack (nothing is counted for them). */
  notCounted: string[];
  /** Order number, buyer, factory, dates, notes. */
  facts: { label: string; value: string }[];
}

/** "1.25 m" → 1.25 m; "8 pcs" → 8 pc; "1 × 18 cm" → 1 pc; "—", "cut" → unknown. */
function parseQty(text: string): { n: number; unit: string } | null {
  const m = /^([\d.]+)\s*(×|m\b|pcs?\b|pair\b)?/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return { n, unit: m[2] === 'm' ? 'm' : m[2] === 'pair' ? 'pair' : 'pc' };
}

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The bill of materials of the production order, from the single-garment one. */
export function productionBom(
  state: GarmentDesignState,
  bom: { sizes: string[]; rows: MaterialBomRow[] },
): ProductionBom {
  const prod = state.materialChoice?.production ?? {};
  const order = state.materialChoice?.order ?? {};
  const wastagePct = order.wastagePct ?? 0;
  const quantities = bom.sizes.map((s) => prod[s] ?? 0);
  const rows = bom.rows.map((r): ProductionBomRow => {
    const one = r.perSize.map(parseQty);
    const unit = one.find((q) => q)?.unit ?? '';
    const perSize = one.map((q, i) =>
      quantities[i] === 0 ? 0 : q ? round2(q.n * quantities[i]!) : null,
    );
    const known = !!unit && perSize.every((q) => q !== null);
    const needed = known ? round2(perSize.reduce<number>((a, q) => a + q!, 0)) : null;
    const extra = needed === null ? null : needed * (1 + wastagePct / 100);
    return {
      ...(r.key ? { key: r.key } : {}),
      ...(r.materialId ? { materialId: r.materialId } : {}),
      type: r.type,
      name: r.name,
      details: [r.buyNotes ?? r.notes, r.remark].filter(Boolean).join(' · '),
      supplier: r.supplier,
      unit,
      perSize,
      ...(r.verified ? { verified: true } : {}),
      needed,
      // Fabric and trims to the next 10 cm, counted items to the next whole one.
      toBuy:
        extra === null
          ? null
          : unit === 'm'
            ? Math.ceil(round2(extra) * 10 - 1e-6) / 10
            : Math.ceil(round2(extra)),
      status: r.status,
    };
  });
  return {
    sizes: bom.sizes,
    quantities,
    garments: quantities.reduce((a, b) => a + b, 0),
    wastagePct,
    rows,
    notCounted: Object.entries(prod)
      .filter(([s, n]) => n > 0 && !bom.sizes.includes(s))
      .map(([s]) => s),
    facts: [
      { label: 'Order no.', value: order.orderNo },
      { label: 'Buyer', value: order.buyer },
      { label: 'Factory', value: order.factory },
      { label: 'Order date', value: order.orderDate ? day(order.orderDate) : null },
      { label: 'Delivery date', value: order.deliveryDate ? day(order.deliveryDate) : null },
      { label: 'Notes', value: order.notes },
    ].flatMap((f) => (f.value ? [{ label: f.label, value: f.value }] : [])),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One row per material: picture, placement, quantity per size (fabric from its layout, buttons
 * counted, one zip and one of each label), supplier / article and price; then the needed materials
 * that were skipped, as "to be specified".
 */
export function materialsBom(
  state: GarmentDesignState,
  layouts: Layouts,
  toBeSpecified: readonly string[] = [],
): { sizes: string[]; rows: MaterialBomRow[] } {
  const sizes = layouts.sizes.length
    ? layouts.sizes
    : [state.patternSpec ? patternSpecSchema.parse(state.patternSpec).size : '—'];
  const marks = (state.patternPieces ?? []).flatMap((p) =>
    (p.markings ?? []).map((m) => ({ m, p })),
  );
  const buttons = marks.filter((x) => x.m.kind === 'button');
  const zips = marks.filter((x) => x.m.kind === 'zip');
  const piecesOf = (id: string) =>
    (state.patternPieces ?? []).filter((p) => pieceMaterialId(state, p) === id).map((p) => p.name);
  const rows: MaterialBomRow[] = usedMaterials(state).map((m) => {
    const layout = layouts.markers.find((x) => x.key === m.id);
    const used = m.type === 'fabric' ? piecesOf(m.id) : [];
    const unit = materialUnit(m.type);
    const system = systemQuantities(state, m, layouts);
    const placement =
      m.type === 'fabric'
        ? used.length
          ? [...new Set(used)].join(', ')
          : 'Not assigned to a part'
        : m.parts?.length && m.type !== 'label'
          ? partNames(m)
          : m.type === 'button'
            ? markedPlaces(state, m.id) ||
              [...new Set(buttons.filter((x) => !x.m.materialId).map((x) => x.p.name))].join(
                ', ',
              ) ||
              '—'
            : m.type === 'zip'
              ? [...new Set(zips.map((x) => x.p.name))].join(', ') || '—'
              : m.type === 'label'
                ? /care|wash/i.test(m.name)
                  ? 'Left side seam'
                  : /size/i.test(m.name)
                    ? 'Centre back, under the main label'
                    : 'Centre back neck'
                : partNames(m) || markedPlaces(state, m.id) || '—';
    const what = [
      m.composition,
      m.widthCm ? `${m.widthCm} cm wide` : null,
      m.size,
      m.type === 'zip' && state.materialChoice?.zipLengthCm
        ? `${state.materialChoice.zipLengthCm} cm long`
        : null,
      m.colorName,
    ].filter(Boolean);
    return withVerified(state, sizes, {
      key: m.id,
      unit,
      system,
      materialId: m.id,
      type: m.type,
      name: m.name,
      pictureAssetId: m.assetIds[0] ?? null,
      placement,
      perSize: system.map((q) => amountText(q, unit)),
      supplier: [m.supplier, m.article].filter(Boolean).join(', '),
      price:
        m.price !== null
          ? `${m.currency ?? DEFAULT_CURRENCY} ${m.price.toFixed(2)}${PER[m.type] ? `/${PER[m.type]}` : ''}`
          : '',
      status: 'specified',
      notes: [
        ...what,
        layout
          ? `${layout.pieceCount} pieces, ${Math.round(layout.efficiency * 100)} % used`
          : null,
        m.note,
      ]
        .filter(Boolean)
        .join(' · '),
      buyNotes: [...what, m.note].filter(Boolean).join(' · '),
    });
  });
  // Layouts of pieces with no material chosen (main fabric, lining, interfacing): their metres.
  const known = new Set((state.materials ?? []).map((m) => m.id));
  const cutsInterfacing = !!firstInterfacing(state);
  const unchosen = layouts.markers.filter(
    (l) => !known.has(l.key) && !(l.key === 'interfacing' && cutsInterfacing),
  );
  for (const l of unchosen)
    rows.push(
      withVerified(state, sizes, {
        key: `role:${l.key}`,
        unit: 'm',
        system: l.metres,
        materialId: null,
        type: l.key === 'interfacing' ? 'interfacing' : 'fabric',
        name: l.name,
        pictureAssetId: null,
        placement: `${l.pieceCount} pieces — see cutting layout`,
        perSize: l.metres.map((x) => (x === null ? '—' : `${x.toFixed(2)} m`)),
        supplier: '',
        price: '',
        status: 'to_be_specified',
        notes: `Fabric to be chosen · at ${l.fabricWidthMm / 10} cm width.`,
      }),
    );
  const needed = neededMaterials(state);
  for (const key of toBeSpecified) {
    const n = needed.find((x) => x.key === key);
    if (!n || n.found) continue;
    // The main fabric already has its row from the layout.
    if (key === 'main_fabric' && unchosen.some((l) => l.key === 'main')) continue;
    rows.push(
      withVerified(state, sizes, {
        key: `need:${n.key}`,
        unit: materialUnit(n.type),
        // Buttons and zips are marked on the pattern even before one is chosen.
        system: sizes.map(
          () => (n.type === 'button' ? buttons.length : n.type === 'zip' ? zips.length : 0) || null,
        ),
        materialId: null,
        type: n.type,
        name: n.label,
        pictureAssetId: null,
        placement: '—',
        perSize: sizes.map(() =>
          n.type === 'button' && buttons.length
            ? String(buttons.length)
            : n.type === 'zip' && zips.length
              ? String(zips.length)
              : '—',
        ),
        supplier: '',
        price: '',
        status: 'to_be_specified',
        notes: 'To be specified before production.',
        buyNotes: '',
      }),
    );
  }
  return { sizes, rows: groupMaterials(rows) };
}

/** Production tolerance of a finished measurement (± mm). */
export const tolerance = (valueMm: number | null): number =>
  valueMm === null ? 0 : valueMm >= 400 ? 10 : valueMm >= 150 ? 5 : 3;

export interface TechPackV2Options {
  kind: 'techpack' | 'body' | 'details';
  /** Needed materials skipped when generating (keys of `neededMaterials`). */
  toBeSpecified?: readonly string[];
  cuttingLayout?: boolean;
  /** Include the costing table (default: yes). */
  withCosting?: boolean;
  /** Add the body measurements of every size (ADR-126). */
  bodyMeasurements?: boolean;
  /** Add the garment details & sewing instructions (ADR-128). */
  sewingInstructions?: boolean;
  /** The look on the cover (asset id of its front view) and its name. */
  look?: { assetId: string; title: string } | null;
  /** Something to know about the cover's picture: why it is missing, or that it is older (ADR-130). */
  lookNote?: string | null;
  /** No look: the coloured flat on the cover. */
  flatSvg?: string | null;
  designerName?: string | null;
  /** The organization's name and logo (S6), at the top of page 1. */
  company?: { name: string; logoAssetId: string | null } | null;
}

/** A build-only document (R7) from the full tech pack data. */
export function buildDocumentV2(input: TechPackInput, opts: TechPackV2Options): TechPackDocument {
  const base = buildTechPack(input);
  const state = withOnlySizes(input.state, input.sizing?.sizes);
  if (opts.kind !== 'techpack') return { ...base, layout: 2, kind: opts.kind };
  const layouts =
    opts.cuttingLayout === false ? { sizes: [], markers: [] } : fabricMarkers(state, input.sizing);
  const names = new Map((state.materials ?? []).map((m) => [m.id, m.name]));
  const byPiece = new Map(
    (state.patternPieces ?? []).map((p) => [p.pieceId, pieceMaterialId(state, p)] as const),
  );
  const sz = base.sizing ?? null;
  const pt = base.pattern ?? null;
  const facts = [
    { label: 'Style no.', value: input.header.designDisplayId || '—' },
    { label: 'Garment', value: base.header.garmentLabel },
    { label: 'Season', value: '—' },
    {
      label: 'Base size',
      value: sz ? `${sz.standard} ${sz.baseSize}` : (pt?.size ?? '—'),
    },
    { label: 'Sizes', value: sz ? sz.sizes.join(', ') : (pt?.size ?? '—') },
    { label: 'Designer', value: opts.designerName || '—' },
    {
      label: 'Date',
      value: new Date(input.header.generatedAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    },
  ];
  const bom = materialsBom(
    state,
    layouts.sizes.length ? layouts : fabricMarkers(state, input.sizing),
    opts.toBeSpecified ?? [],
  );
  // Trims on the pattern (lace, piping…) with their metres per size and prices (ADR-084/085).
  bom.rows.push(...patternBomRows(state, base.bomBySize));
  bom.rows = groupMaterials(bom.rows);
  return {
    ...base,
    layout: 2,
    kind: 'techpack',
    cover: {
      lookAssetId: opts.look?.assetId ?? null,
      lookTitle: opts.look?.title ?? null,
      flatSvg: opts.look ? null : (opts.flatSvg ?? null),
      ...(opts.lookNote ? { note: opts.lookNote } : {}),
      facts,
    },
    patterns: {
      ...base.patterns,
      pieces: base.patterns.pieces.map((p) => {
        const id = byPiece.get(p.pieceId) ?? null;
        return { ...p, fabric: id ? (names.get(id) ?? 'Main fabric') : undefined };
      }),
    },
    materialsBom: {
      ...bom,
      verified: {
        name: verifiedName(state),
        by: state.materialChoice?.bom?.verifiedBy?.trim() || null,
      },
    },
    productionBom: productionBom(state, bom),
    bodyMeasurements: opts.bodyMeasurements === true,
    sewingInstructions: opts.sewingInstructions === true,
    fabricMarkers: {
      ...layouts,
      markers: layouts.markers.map((m) => {
        const key = names.has(m.key)
          ? m.key
          : m.key === 'interfacing' && firstInterfacing(state)
            ? firstInterfacing(state)!.id
            : `role:${m.key}`;
        const verified = verifiedQuantities(state, key, layouts.sizes, 'm', m.metres);
        return verified ? { ...m, verified } : m;
      }),
    },
    ...(opts.withCosting !== false
      ? {
          costing: costing(
            state,
            layouts.sizes.length ? layouts : fabricMarkers(state, input.sizing),
          ),
        }
      : {}),
    company: opts.company ?? null,
    specifications: state.materialChoice?.notes ?? null,
  };
}
