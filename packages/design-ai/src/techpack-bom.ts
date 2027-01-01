import {
  type GarmentDesignState,
  type PatternPiece,
  patternSpecSchema,
  TRIM_CATALOG,
} from '@ai-designer/garment-model';
import {
  buildMarkers,
  gradeDesign,
  metresToBuy,
  specForSize,
  textileSize,
  trimStripPieces,
  trimUses,
} from '@ai-designer/pattern-model';

import type { TechPackSizing } from './techpack-sizes.js';
import { surfaceLines } from './techpack-surface.js';

/**
 * The bill of materials per size (ADR-085): every size of the size chart is graded from the drawn
 * patterns (hand edits and trims kept), laid out on the fabric and measured — fabric metres from
 * each size's cutting layout (self-fabric trim strips included), trim metres from each size's
 * seams, buttons, zips and labels. Quantities are planning estimates (+5 % on fabric and trims),
 * never purchase orders; prices come from the trim library and are estimates too.
 */

export interface BomBySizeRow {
  item: string;
  type: 'fabric' | 'trim' | 'thread' | 'label' | 'interfacing';
  placement: string;
  /** One quantity per size, in the order of `sizes`. */
  perSize: string[];
  status: 'specified' | 'estimate' | 'missing';
  notes: string;
  /** A bought trim of the pattern: the key its verified amount is kept under (ADR-131). */
  key?: string;
  /** Made of one of the design's materials, which has its own row (ADR-133). */
  materialId?: string;
}

/** What makes two trims the same row, and the key of a verified amount. */
export const trimKey = (u: {
  kind: string;
  color: string;
  widthMm: number;
  name: string;
}): string => `trim:${u.kind}|${u.color}|${Math.round(u.widthMm)}|${u.name}`;

export interface BomBySize {
  sizes: string[];
  baseSize: string;
  rows: BomBySizeRow[];
  notes: string[];
}

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const len = (pts: readonly { x: number; y: number }[]) =>
  pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) : 0), 0);

interface SizeMaterials {
  markers: ReturnType<typeof buildMarkers>;
  uses: ReturnType<typeof trimUses>;
  buttons: number;
  buttonSize: string | null;
  zips: { label: string; lengthMm: number }[];
  /** G3: notions drawn as labelled lines (horsehair braid, elastic, boning), total length each. */
  notions: Map<string, number>;
  /** G4: counted notions named on the pattern ("12 hooks and eyes", "4 latkans", bust cups). */
  counted: Map<string, number>;
}

function materials(
  pieces: readonly PatternPiece[],
  trims: GarmentDesignState['trims'],
): SizeMaterials {
  const strips = trimStripPieces(pieces, trims).map((x) => x.piece);
  const marks = pieces.flatMap((p) => (p.markings ?? []).map((m) => ({ m, p })));
  const buttons = marks.filter((x) => x.m.kind === 'button');
  return {
    markers: pieces.length ? buildMarkers([...pieces, ...strips]) : [],
    uses: trimUses(pieces, trims ?? []),
    buttons: buttons.length,
    buttonSize:
      buttons
        .map((x) => x.m.label ?? '')
        .find((l) => /Ø/.test(l))
        ?.replace(/^button\s*/, '') ?? null,
    zips: marks
      .filter((x) => x.m.kind === 'zip')
      .map((x) => ({ label: x.m.label ?? 'Zip', lengthMm: len(x.m.points) })),
    notions: notionLengths(pieces),
    counted: countedNotions(pieces),
  };
}

export function bomBySize(
  state: GarmentDesignState,
  sizing: TechPackSizing | null | undefined,
): BomBySize | null {
  if (!state.patternSpec || !state.patternPieces?.length) return null;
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
  const per: (SizeMaterials | null)[] = sizes.map((size) => {
    if (size === baseSize) return materials(state.patternPieces!, state.trims);
    try {
      const g = gradeDesign(state.patternPieces!, state.trims, drawn, specForSize(chart, size));
      return materials(g.pieces, g.trims);
    } catch {
      return null;
    }
  });
  const base = per[sizes.indexOf(baseSize)]!;
  const each = (fn: (m: SizeMaterials) => string) => per.map((m) => (m ? fn(m) : '—'));
  const rows: BomBySizeRow[] = [];

  // Fabrics: one row per fabric of the cutting layouts.
  const mainLook = surfaceLines(state)
    .filter((l) => l.includes('whole garment — '))
    .map((l) => l.slice(l.indexOf('whole garment — ') + 16))
    .join('; ');
  for (const mk of base.markers) {
    const role = mk.fabricRole;
    const main = role === 'main';
    rows.push({
      item: main ? 'Main fabric' : `${human(role)} fabric`,
      type: role === 'interfacing' ? 'interfacing' : 'fabric',
      placement: `${mk.pieceCount} pieces — see cutting layout`,
      perSize: each((m) => {
        const x = m.markers.find((y) => y.fabricRole === role);
        return x ? `${((x.lengthMm * 1.05) / 1000).toFixed(2)} m` : '—';
      }),
      status: 'estimate',
      notes: `At ${mk.fabricWidthMm / 10} cm width, from each size's cutting layout + 5 %${main && mainLook ? `. ${mainLook}` : main ? '. Fabric and composition to be chosen' : ''}.`,
    });
  }
  for (const line of surfaceLines(state).filter((l) => !l.includes('whole garment — '))) {
    const [placement, what] = line.split(' — ');
    rows.push({
      item: 'Contrast fabric',
      type: 'fabric',
      placement: placement ?? '',
      perSize: sizes.map(() => 'in the layout'),
      status: 'specified',
      notes: what ?? line,
    });
  }

  // Trims: the same groups in every size (kind, colour, width, supplier, price).
  const key = (u: SizeMaterials['uses'][number]) =>
    [
      u.kind,
      u.color,
      Math.round(u.widthMm),
      u.name,
      u.source,
      u.supplier,
      u.article,
      u.pricePerMetre,
      u.currency,
      u.materialId ?? '',
    ].join('|');
  const costs = sizes.map(() => new Map<string, number>());
  for (const u of base.uses) {
    const k = key(u);
    const item = u.name ? `${u.label} — ${u.name}` : u.label;
    const size = `${Math.round(u.widthMm)} mm, colour ${u.color}`;
    if (u.source === 'self') {
      rows.push({
        item: `${item} (self fabric)`,
        type: 'trim',
        placement: u.placements.join('; '),
        perSize: sizes.map(() => 'cut'),
        status: 'estimate',
        notes: `${size}. Cut from the main fabric — strips are in the cutting list and layout.`,
      });
      continue;
    }
    const who = [u.supplier, u.article].filter(Boolean).join(', ');
    rows.push({
      ...(u.materialId ? { materialId: u.materialId } : {}),
      key: trimKey(u),
      item,
      type: 'trim',
      placement: u.placements.join('; '),
      perSize: per.map((m, i) => {
        const v = m?.uses.find((x) => key(x) === k);
        if (!v) return '—';
        const metres = metresToBuy(v.lengthMm);
        if (v.pricePerMetre !== null)
          costs[i]!.set(v.currency, (costs[i]!.get(v.currency) ?? 0) + metres * v.pricePerMetre);
        return `${metres.toFixed(1)} m`;
      }),
      status: 'estimate',
      notes: `${size}.${who ? ` ${who}.` : ''} ${TRIM_CATALOG[u.kind].note}.${u.pricePerMetre !== null ? ` ${u.currency} ${u.pricePerMetre.toFixed(2)}/m.` : ''}`,
    });
  }
  if (costs.some((c) => c.size))
    rows.push({
      item: 'Trims — estimated cost',
      type: 'trim',
      placement: 'Trims with a price',
      perSize: costs.map((c) =>
        c.size ? [...c].map(([cur, n]) => `${cur} ${n.toFixed(2)}`).join(' + ') : '—',
      ),
      status: 'estimate',
      notes:
        'Metres to buy × the price per metre from the trim library; trims without a price are not included.',
    });

  // Closures and labels.
  if (base.buttons)
    rows.push({
      item: 'Buttons',
      type: 'trim',
      placement: 'As marked on the pattern',
      perSize: each((m) => `${m.buttons} pcs`),
      status: 'estimate',
      notes: base.buttonSize
        ? `${base.buttonSize}; material and colour not specified`
        : 'Size, material and colour not specified',
    });
  base.zips.forEach((z, i) =>
    rows.push({
      item: 'Zip',
      type: 'trim',
      placement: z.label,
      perSize: each((m) => {
        const x = m.zips[i];
        return x ? `1 × ${Math.ceil(x.lengthMm / 10)} cm` : '—';
      }),
      status: 'estimate',
      notes: 'Length from the zip marking in each size; type and colour not specified',
    }),
  );
  // G3: notions marked on the pattern (per piece × pieces cut).
  for (const [name] of base.notions)
    rows.push({
      item: name[0]!.toUpperCase() + name.slice(1),
      type: 'trim',
      placement: 'As marked on the pattern',
      perSize: each((m) => {
        const v = m.notions.get(name);
        return v ? `${((v * 1.05) / 1000).toFixed(2)} m` : '—';
      }),
      status: 'estimate',
      notes: NOTION_NOTES[name] ?? 'Length from the pattern markings + 5 %',
    });
  // G4 part 2: dupattas and sarees — bought or woven to size, the same for every size.
  for (const t of drawn.textiles ?? []) {
    const { lengthMm: L, widthMm: Wd } = textileSize(t, drawn.audience);
    const m = (v: number) => (v / 1000).toFixed(2);
    const name = t.kind === 'saree' ? 'Saree' : 'Dupatta';
    rows.push({
      item: `${name} ${m(L)} × ${m(Wd)} m`,
      type: 'fabric',
      placement:
        t.kind === 'saree' ? 'Draped over the petticoat and choli' : 'Worn over the outfit',
      perSize: sizes.map(() => '1'),
      status: 'estimate',
      notes:
        t.kind === 'saree'
          ? 'Woven or cut to length; a blouse piece woven with it adds about 0.8 m. Not cut from a pattern'
          : 'Woven or cut to size; not cut from a pattern',
    });
    if (t.borderMm > 0)
      rows.push({
        item: `${name} border (${t.borderMm} mm)`,
        type: 'trim',
        placement: 'Both long edges',
        perSize: sizes.map(() => `${m(2 * L * 1.05)} m`),
        status: 'estimate',
        notes: 'Woven-in or sewn-on border (gota, lace or contrast band); +5 %',
      });
    const finish =
      t.finish === 'lace'
        ? {
            item: `${name} lace edging`,
            qty: `${m(2 * (L + Wd) * 1.05)} m`,
            note: 'All round; +5 %',
          }
        : t.finish === 'fringe'
          ? { item: `${name} fringe`, qty: `${m(2 * Wd * 1.05)} m`, note: 'Both ends; +5 %' }
          : t.finish === 'tassels'
            ? {
                item: `${name} tassels`,
                qty: `${2 * Math.max(2, Math.floor(Wd / 120))} pcs`,
                note: 'Along both ends, about every 12 cm',
              }
            : null;
    if (finish)
      rows.push({
        item: finish.item,
        type: 'trim',
        placement: 'Ends and edges',
        perSize: sizes.map(() => finish.qty),
        status: 'estimate',
        notes: finish.note,
      });
  }
  // G4: counted notions (hooks and eyes, latkans, bust cups).
  for (const [name] of base.counted)
    rows.push({
      item: name[0]!.toUpperCase() + name.slice(1),
      type: 'trim',
      placement: 'As marked on the pattern',
      perSize: each((m) => {
        const v = m.counted.get(name);
        return v ? (name === 'bust cups' ? `${v} pair` : `${v} pcs`) : '—';
      }),
      status: 'estimate',
      notes: COUNTED_NOTES[name] ?? 'Count from the pattern markings',
    });
  rows.push(
    {
      item: 'Main label',
      type: 'label',
      placement: 'Centre back neck',
      perSize: sizes.map(() => '1'),
      status: 'missing',
      notes: 'Artwork and size to be specified',
    },
    {
      item: 'Size label',
      type: 'label',
      placement: 'With the main label',
      perSize: sizes.map((s) => `1 × ${s}`),
      status: 'specified',
      notes: 'One per garment, showing its size',
    },
    {
      item: 'Care label',
      type: 'label',
      placement: 'Left side seam',
      perSize: sizes.map(() => '1'),
      status: 'missing',
      notes: 'Composition and care symbols follow the chosen fabric',
    },
  );

  return {
    sizes,
    baseSize,
    rows,
    notes: [
      `Quantities per garment. The patterns are drawn in ${baseSize}; other sizes are graded with every hand edit and trim.`,
      'Fabric from a cutting layout of one garment per size; a production marker with several sizes uses less.',
    ],
  };
}

/** Notions drawn on the pattern as labelled lines (G3, ADR-105). */
const NOTIONS = ['horsehair braid', 'elastic', 'boning'] as const;
const NOTION_NOTES: Record<string, string> = {
  'horsehair braid': 'Stiffens the hem of a full skirt; width to be chosen (25–50 mm usual)',
  elastic: 'In the top-edge casing; cut 10–15 % shorter than marked so it grips',
  boning: 'Spiral steel or synthetic boning in channels; lengths from the markings',
};

function notionLengths(pieces: readonly PatternPiece[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pieces)
    for (const m of p.markings ?? []) {
      if (m.kind !== 'line') continue;
      const name = NOTIONS.find((n) => (m.label ?? '').toLowerCase().startsWith(n));
      if (!name) continue;
      // A piece cut on the fold is drawn as a half: its line runs on both halves.
      const n = Math.max(1, p.cutQuantity ?? 1) * (p.foldLine ? 2 : 1);
      out.set(name, (out.get(name) ?? 0) + len(m.points) * n);
    }
  return out;
}

/** Notions counted from their marking labels (G4, ADR-107): the label gives the garment's total. */
const COUNTED = ['hooks and eyes', 'latkans', 'bust cups'] as const;
const COUNTED_NOTES: Record<string, string> = {
  'hooks and eyes': 'Size 1–2 blouse hooks; colour to match',
  latkans: 'Tassels on the tie ends; design and colour to be chosen',
  'bust cups': 'Sew-in cups, sized to the bust; sewn to the lining',
};

function countedNotions(pieces: readonly PatternPiece[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pieces)
    for (const m of p.markings ?? []) {
      const label = (m.label ?? '').toLowerCase();
      const name = COUNTED.find((n) => label.includes(n));
      if (!name) continue;
      const n = name === 'bust cups' ? 1 : Number(/^(\d+)/.exec(label)?.[1] ?? 0);
      if (n) out.set(name, (out.get(name) ?? 0) + n);
    }
  return out;
}
