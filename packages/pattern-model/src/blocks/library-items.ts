import {
  garmentSpec,
  type GarmentDesignState,
  type PatternPiece,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';

import { gradePiece } from '../cad/grading.js';

import { draftPattern } from './draft-pattern.js';
import {
  KEY_LABELS,
  libraryParts,
  optionLabel,
  type PartId,
  partFor,
  partOfTemplate,
  withPartStyle,
} from './part-library.js';
import { draftToState } from './state.js';
import { colorName, PRINT_LABELS } from './surface.js';

/**
 * Saved patterns and parts (ADR-078): what goes into the organization's pattern library, how it is
 * found again and how it is put back into a design. Pure — the API stores and searches, the editor
 * applies, a future generator reuses (`facetSimilarity`) instead of asking the AI again.
 *
 * A library item holds one garment (never a whole set): its single-garment spec and pieces with the
 * set prefix taken off (`trousers.waistband` → `waistband`); a part item only that part's pieces.
 */

export interface LibraryPayload {
  /** Single-garment spec the pieces were drafted from (size, measurements, style). */
  patternSpec: PatternSpec;
  patternPieces: PatternPiece[];
}

export interface LibraryFacets {
  family: string;
  audience: string;
  /** `family:top`, `audience:men`, `part:collar`, `collar:mandarin`, `sleeve:long`, … */
  facets: string[];
  /** Readable style names ("Mandarin collar", "Long sleeve") for tags and search. */
  labels: string[];
  /** Lower-case text searched by the library. */
  text: string;
}

const strip = (t: string | null | undefined) => (t ? t.slice(t.lastIndexOf('.') + 1) : t);
const prefixOf = (garment: string) => (garment === 'main' ? '' : `${garment}.`);

/** Settings worth naming in a tag (the others are still facets). */
const TAGGED = new Set([
  'collar',
  'sleeve',
  'cuff',
  'pockets',
  'closure',
  'neckline',
  'leg',
  'skirt',
  'topType',
  'jacketType',
  'hood',
  'yoke',
  'fit',
  'length',
]);

/** The garment's (or one part's) searchable facets. */
export function libraryFacets(spec: PatternSpec, garment = 'main', partId?: PartId): LibraryFacets {
  const parsed = patternSpecSchema.parse(spec);
  const gs = garmentSpec(parsed, garment);
  const style = gs.style as Record<string, unknown>;
  const parts = partId ? [partFor(parsed, garment, partId)] : libraryParts(parsed, garment);
  const keys = new Set(parts.flatMap((p) => p.keys));
  if (!partId) for (const k of ['fit', 'length']) keys.add(k);
  const facets = [`family:${gs.family}`, `audience:${gs.audience}`];
  const labels: string[] = [];
  for (const p of parts) facets.push(`part:${p.id}`);
  for (const k of keys) {
    const v = style[k];
    if (typeof v !== 'string' && typeof v !== 'boolean' && typeof v !== 'number') continue;
    facets.push(`${k}:${String(v)}`);
    if (!TAGGED.has(k) || v === 'none' || v === false || v === 0) continue;
    const name = optionLabel(k, v);
    const kl = (KEY_LABELS[k] ?? k).toLowerCase();
    labels.push(
      typeof v === 'boolean'
        ? (KEY_LABELS[k] ?? k)
        : name.toLowerCase().includes(kl)
          ? name
          : `${name} ${kl}`,
    );
  }
  // Colours and prints (ADR-079): searchable, but not part of the cut (`facetSimilarity` skips them).
  const surf = gs.surface?.main;
  const looks = partId
    ? [surf?.parts[partId] ?? surf?.base]
    : [surf?.base, ...Object.values(surf?.parts ?? {})];
  for (const l of looks) {
    if (!l) continue;
    const c = l.colorName ?? (l.color ? colorName(l.color) : null);
    if (c) {
      facets.push(`color:${c.toLowerCase()}`);
      labels.push(c);
    }
    if (l.print && l.print.kind !== 'solid') {
      facets.push(`print:${l.print.kind}`);
      labels.push(PRINT_LABELS[l.print.kind] ?? l.print.kind);
    }
    if (l.fabricName) labels.push(l.fabricName);
  }
  const text = [gs.family, gs.audience, ...parts.map((p) => p.title), ...labels]
    .join(' ')
    .toLowerCase();
  return {
    family: gs.family,
    audience: gs.audience,
    facets: [...new Set(facets)],
    labels: [...new Set(labels)],
    text,
  };
}

/**
 * How alike two items are by their style facets (Jaccard over the `key:value` facets; different
 * families never match). `matched` names what they share, for "why is this similar".
 */
export function facetSimilarity(
  a: readonly string[],
  b: readonly string[],
): { score: number; matched: string[] } {
  const fam = (xs: readonly string[]) => xs.find((x) => x.startsWith('family:'));
  if (fam(a) !== fam(b)) return { score: 0, matched: [] };
  const style = (xs: readonly string[]) =>
    new Set(xs.filter((x) => !/^(family|audience|color|print):/.test(x)));
  const sa = style(a);
  const sb = style(b);
  const matched = [...sa].filter((x) => sb.has(x));
  const union = new Set([...sa, ...sb]).size || 1;
  const audience =
    a.find((x) => x.startsWith('audience:')) === b.find((x) => x.startsWith('audience:'));
  const score = (matched.length / union) * (audience ? 1 : 0.85);
  return {
    score: Math.round(score * 1000) / 1000,
    matched: matched.filter((x) => !x.startsWith('part:')),
  };
}

/** What a library item stores: one garment, or one part of it, without the set prefix. */
export function libraryPayload(
  spec: PatternSpec,
  pieces: readonly PatternPiece[],
  garment = 'main',
  partId?: PartId,
): LibraryPayload {
  const parsed = patternSpecSchema.parse(spec);
  const prefix = prefixOf(garment);
  const mine = pieces.filter((p) => {
    const t = p.draft?.template ?? p.partOf ?? '';
    const own = garment === 'main' ? !t.includes('.') : t.startsWith(prefix);
    if (!own) return false;
    if (!partId) return true;
    return partOfTemplate(strip(t)!)?.id === partId;
  });
  return {
    patternSpec: garmentSpec(parsed, garment),
    patternPieces: mine.map((p) => ({
      ...p,
      ...(p.draft ? { draft: { ...p.draft, template: strip(p.draft.template)! } } : {}),
      ...(p.partOf ? { partOf: strip(p.partOf)! } : {}),
    })),
  };
}

/** Small outlines for a library card: the biggest pieces, few points, whole millimetres. */
export function libraryPreview(
  pieces: readonly PatternPiece[],
  max = 8,
): { name: string; points: { x: number; y: number }[] }[] {
  const area = (p: PatternPiece) => {
    const xs = p.outline.map((q) => q.x);
    const ys = p.outline.map((q) => q.y);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  return [...pieces]
    .sort((a, b) => area(b) - area(a))
    .slice(0, max)
    .map((p) => {
      const step = Math.max(1, Math.ceil(p.outline.length / 48));
      return {
        name: p.name,
        points: p.outline
          .filter((_, i) => i % step === 0)
          .map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) })),
      };
    });
}

export interface AppliedLibraryItem {
  patternSpec: PatternSpec;
  components: GarmentDesignState['components'];
  patternPieces: PatternPiece[];
  garmentType: string;
  garmentCategory: string;
  /** Pieces taken from the library item (the others are drafted). */
  replaced: number;
}

/**
 * Put a library item into one garment of a design: its style settings are taken over (the whole
 * garment's, or the part's), the garment is redrafted — so the parts that depend on it follow — and
 * the saved pieces replace the drafted ones of the same template, graded to this garment's size.
 * A garment item needs the same family; a part item takes its pieces only when the families differ.
 */
export function applyLibraryItem(
  state: Pick<GarmentDesignState, 'components' | 'patternPieces' | 'patternSpec'> | null,
  spec: PatternSpec,
  garment: string,
  item: LibraryPayload & { partId: PartId | null },
): AppliedLibraryItem {
  const current = patternSpecSchema.parse(spec);
  const saved = patternSpecSchema.parse(item.patternSpec);
  const target = garmentSpec(current, garment);
  let next = current;
  if (target.family === saved.family) {
    if (item.partId) {
      const style = saved.style as unknown as Record<string, unknown>;
      for (const k of partFor(saved, 'main', item.partId).keys) {
        const v = style[k];
        if (typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number')
          next = withPartStyle(next, garment, k, v);
      }
    } else
      next = patternSpecSchema.parse(
        garment === 'main'
          ? { ...current, style: saved.style }
          : {
              ...current,
              garments: current.garments.map((g) =>
                g.key === garment ? { ...g, style: saved.style } : g,
              ),
            },
      );
  } else if (!item.partId) throw new Error(`A ${saved.family} cannot replace a ${target.family}`);
  const draft = draftPattern(next);
  const drafted = draftToState(state, draft, {
    ...(state?.patternSpec ? { gradeFrom: state.patternSpec } : {}),
  });
  const to = garmentSpec(draft.spec, garment);
  const prefix = prefixOf(garment);
  const byTemplate = new Map<string, PatternPiece>();
  for (const p of item.patternPieces) {
    const t = p.draft?.template ?? p.partOf;
    if (t && !byTemplate.has(t)) byTemplate.set(t, p);
  }
  let replaced = 0;
  const patternPieces = drafted.patternPieces.map((p) => {
    const t = p.draft?.template ?? '';
    const own = garment === 'main' ? !t.includes('.') : t.startsWith(prefix);
    const s = own ? byTemplate.get(strip(t)!) : undefined;
    if (!s) return p;
    if (item.partId && partOfTemplate(strip(t)!)?.id !== item.partId) return p;
    let graded: PatternPiece;
    try {
      graded = gradePiece(s, saved, to);
    } catch {
      graded = s;
    }
    replaced++;
    return {
      ...graded,
      pieceId: p.pieceId,
      componentId: p.componentId,
      name: p.name,
      ...(p.canvas ? { canvas: p.canvas } : {}),
      draft: p.draft,
      source: 'library' as const,
    };
  });
  return {
    patternSpec: draft.spec,
    components: drafted.components,
    patternPieces,
    garmentType: draft.garmentType,
    garmentCategory: draft.category,
    replaced,
  };
}
