import {
  type GarmentDesignState,
  type Material,
  type PatternPiece,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import {
  buildMarker,
  gradeDesign,
  markerSvg,
  partOfTemplate,
  specForSize,
  templateOf,
  trimStripPieces,
} from '@ai-designer/pattern-model';

import { techPackBrief } from './brief-pieces.js';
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
  if (marks.some((m) => m.kind === 'button' || m.kind === 'buttonhole'))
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
): { sizes: string[]; markers: FabricMarker[] } {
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
  const perSize = sizes.map((size) => {
    if (size === baseSize) return groupsFor(pieces, state.trims);
    try {
      const g = gradeDesign(pieces, state.trims, drawn, specForSize(chart, size));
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
  return { sizes, markers };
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
}

const PER: Partial<Record<Material['type'], string>> = { fabric: 'm', trim: 'm' };

/**
 * The materials the garment actually uses (owner request S6), not every one added to the design:
 * fabrics cut for at least one piece; the buttons / zip chosen in the configuration (else the only
 * one, when the pattern has buttons / a zip); labels, thread, interfacing, trims and other items as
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
  const buttons = closure('button', hasButtons, choice?.buttons);
  const zips = closure('zip', hasZip || !!choice?.zip, choice?.zip);
  return mats.filter((m) =>
    m.type === 'fabric'
      ? cut.has(m.id)
      : m.type === 'button'
        ? buttons.has(m.id)
        : m.type === 'zip'
          ? zips.has(m.id)
          : !choice?.extras || choice.extras.includes(m.id),
  );
}

export interface CostingRow {
  name: string;
  type: Material['type'];
  /** What one unit is (m, piece). */
  unit: string;
  /** Quantity per garment, per size (null: unknown). */
  qty: (number | null)[];
  rate: number | null;
  cost: (number | null)[];
}

export interface Costing {
  currency: string | null;
  sizes: string[];
  rows: CostingRow[];
  /** Cost of one garment per size (null when a quantity is unknown). */
  unitCost: (number | null)[];
  /** Garments to produce per size (configuration). */
  production: number[];
  /** Unit cost × production, summed over the sizes (null when nothing is to be produced). */
  total: number | null;
  /** Materials without a rate (left out of the totals). */
  noRate: string[];
}

/**
 * The costing table (S6): each used material's quantity per garment and its rate, the unit cost
 * per size and the production cost from the configuration's quantities per size.
 */
export function costing(
  state: GarmentDesignState,
  layouts: { sizes: string[]; markers: FabricMarker[] },
): Costing {
  const sizes = layouts.sizes.length
    ? layouts.sizes
    : [state.patternSpec ? patternSpecSchema.parse(state.patternSpec).size : '—'];
  const marks = (state.patternPieces ?? []).flatMap((p) => p.markings ?? []);
  const buttons = marks.filter((m) => m.kind === 'button').length;
  const used = usedMaterials(state);
  const currencies = [...new Set(used.map((m) => m.currency).filter(Boolean))] as string[];
  const rows: CostingRow[] = used.map((m) => {
    const layout = layouts.markers.find((x) => x.key === m.id);
    const qty: (number | null)[] =
      m.type === 'fabric'
        ? sizes.map((_, i) => layout?.metres[i] ?? null)
        : m.type === 'button'
          ? sizes.map(() => (buttons ? buttons : null))
          : m.type === 'zip' || m.type === 'label'
            ? sizes.map(() => 1)
            : sizes.map(() => null);
    return {
      name: m.name,
      type: m.type,
      unit: PER[m.type] ?? 'pc',
      qty,
      rate: m.price,
      cost: qty.map((q) => (q !== null && m.price !== null ? round2(q * m.price) : null)),
    };
  });
  // Unit cost = the sum of the costs that are known (a material without a rate or a quantity for
  // a size is left out and listed under the table).
  const unitCost = sizes.map((_, i) => {
    const known = rows.filter((r) => r.cost[i] !== null && r.cost[i] !== undefined);
    return known.length ? round2(known.reduce((a, r) => a + r.cost[i]!, 0)) : null;
  });
  const prod = state.materialChoice?.production ?? {};
  const production = sizes.map((s) => prod[s] ?? 0);
  const total = production.some((n) => n > 0)
    ? unitCost.every((u, i) => u !== null || production[i] === 0)
      ? round2(unitCost.reduce<number>((a, u, i) => a + (u ?? 0) * production[i]!, 0))
      : null
    : null;
  return {
    currency: currencies.length === 1 ? currencies[0]! : null,
    sizes,
    rows,
    unitCost,
    production,
    total,
    noRate: rows
      .filter((r) => r.rate === null || r.qty.every((q) => q === null))
      .map((r) => r.name),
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
  layouts: { sizes: string[]; markers: FabricMarker[] },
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
    const each = (q: string) => sizes.map(() => q);
    const perSize =
      m.type === 'fabric'
        ? layout
          ? layout.metres.map((x) => (x === null ? '—' : `${x.toFixed(2)} m`))
          : each('—')
        : m.type === 'button'
          ? each(buttons.length ? String(buttons.length) : '—')
          : m.type === 'zip'
            ? each(zips.length ? String(zips.length) : '1')
            : m.type === 'label'
              ? each('1')
              : each('—');
    const placement =
      m.type === 'fabric'
        ? used.length
          ? [...new Set(used)].join(', ')
          : 'Not assigned to a part'
        : m.type === 'button'
          ? [...new Set(buttons.map((x) => x.p.name))].join(', ') || '—'
          : m.type === 'zip'
            ? [...new Set(zips.map((x) => x.p.name))].join(', ') || '—'
            : m.type === 'label'
              ? /care|wash/i.test(m.name)
                ? 'Left side seam'
                : /size/i.test(m.name)
                  ? 'Centre back, under the main label'
                  : 'Centre back neck'
              : '—';
    return {
      materialId: m.id,
      type: m.type,
      name: m.name,
      pictureAssetId: m.assetIds[0] ?? null,
      placement,
      perSize,
      supplier: [m.supplier, m.article].filter(Boolean).join(', '),
      price:
        m.price !== null
          ? `${m.currency ?? ''} ${m.price.toFixed(2)}${PER[m.type] ? `/${PER[m.type]}` : ''}`.trim()
          : '',
      status: 'specified',
      notes: [
        m.composition,
        m.widthCm ? `${m.widthCm} cm wide` : null,
        m.size,
        m.type === 'zip' && state.materialChoice?.zipLengthCm
          ? `${state.materialChoice.zipLengthCm} cm long`
          : null,
        m.colorName,
        layout
          ? `${layout.pieceCount} pieces, ${Math.round(layout.efficiency * 100)} % used`
          : null,
        m.note,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  });
  // Layouts of pieces with no material chosen (main fabric, lining, interfacing): their metres.
  const known = new Set((state.materials ?? []).map((m) => m.id));
  const unchosen = layouts.markers.filter((l) => !known.has(l.key));
  for (const l of unchosen)
    rows.push({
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
    });
  const needed = neededMaterials(state);
  for (const key of toBeSpecified) {
    const n = needed.find((x) => x.key === key);
    if (!n || n.found) continue;
    // The main fabric already has its row from the layout.
    if (key === 'main_fabric' && unchosen.some((l) => l.key === 'main')) continue;
    rows.push({
      materialId: null,
      type: n.type,
      name: n.label,
      pictureAssetId: null,
      placement: '—',
      perSize: sizes.map(() => '—'),
      supplier: '',
      price: '',
      status: 'to_be_specified',
      notes: 'To be specified before production.',
    });
  }
  return { sizes, rows };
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
  /** The look on the cover (asset id of its front view) and its name. */
  look?: { assetId: string; title: string } | null;
  /** No look: the coloured flat on the cover. */
  flatSvg?: string | null;
  designerName?: string | null;
  /** The organization's name and logo (S6), at the top of page 1. */
  company?: { name: string; logoAssetId: string | null } | null;
}

/** A build-only document (R7) from the full tech pack data. */
export function buildDocumentV2(input: TechPackInput, opts: TechPackV2Options): TechPackDocument {
  const base = buildTechPack(input);
  const { state } = input;
  if (opts.kind !== 'techpack') return { ...base, layout: 2, kind: opts.kind };
  const layouts =
    opts.cuttingLayout === false ? { sizes: [], markers: [] } : fabricMarkers(state, input.sizing);
  const names = new Map((state.materials ?? []).map((m) => [m.id, m.name]));
  const byPiece = new Map(
    (state.patternPieces ?? []).map((p) => [p.pieceId, pieceMaterialId(state, p)] as const),
  );
  const sz = base.sizing ?? null;
  const pt = base.pattern ?? null;
  const fabrics = [
    ...new Set((state.materials ?? []).filter((m) => m.type === 'fabric').map((m) => m.name)),
  ];
  const facts = [
    { label: 'Style no.', value: input.header.designDisplayId || '—' },
    { label: 'Garment', value: base.header.garmentLabel },
    { label: 'Season', value: '—' },
    { label: 'Revision', value: input.header.revisionLabel || '—' },
    {
      label: 'Base size',
      value: sz ? `${sz.standard} ${sz.baseSize}` : (pt?.size ?? '—'),
    },
    { label: 'Sizes', value: sz ? sz.sizes.join(', ') : (pt?.size ?? '—') },
    { label: 'Fabric', value: fabrics.join(', ') || 'To be specified' },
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
  // (Buttons, zips and labels come from the materials instead.)
  for (const r of base.bomBySize?.rows ?? [])
    if (r.type === 'trim' && !/^(buttons?|zip|thread)\b|label/i.test(r.item))
      bom.rows.push({
        materialId: null,
        type: 'trim',
        name: r.item,
        pictureAssetId: null,
        placement: r.placement,
        perSize: r.perSize,
        supplier: '',
        price: '',
        status: 'specified',
        notes: r.notes,
      });
  return {
    ...base,
    layout: 2,
    kind: 'techpack',
    cover: {
      lookAssetId: opts.look?.assetId ?? null,
      lookTitle: opts.look?.title ?? null,
      flatSvg: opts.look ? null : (opts.flatSvg ?? null),
      facts,
    },
    patterns: {
      ...base.patterns,
      pieces: base.patterns.pieces.map((p) => {
        const id = byPiece.get(p.pieceId) ?? null;
        return { ...p, fabric: id ? (names.get(id) ?? 'Main fabric') : undefined };
      }),
    },
    materialsBom: bom,
    fabricMarkers: layouts,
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
    brief: techPackBrief(state),
  };
}
