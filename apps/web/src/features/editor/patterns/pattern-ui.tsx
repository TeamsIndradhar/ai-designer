'use client';

import {
  type GarmentDesignState,
  type Markup,
  type Material,
  type MaterialChoice,
  materialChoiceSchema,
  materialSchema,
  type PatternPiece,
  type PatternSpec,
  type Trim,
} from '@ai-designer/garment-model';
import { cannotRecord, draftPattern, draftToState } from '@ai-designer/pattern-model';
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { PieceChange } from '@/features/patterns/cad/draw-tools';
import type { CadApi, CadSettings } from '@/features/patterns/cad/pattern-cad';
import { type CadTool, CATEGORIES, type ToolCategory, TOOLS } from '@/features/patterns/cad/tools';
import type { Unit } from '@/features/patterns/options';

import { useEditor, useEditorStore } from '../store-context';

import { usePatternLeftTab } from './library-store';
import { useRecordOffer } from './record-step';

/**
 * Pattern editor UI state shared by the canvas, the tool rail and the side panels (ADR-059/062):
 * selection, unit, selected points, the active tool and its category, canvas settings.
 */

export interface PatternUi {
  selected: string | null;
  setSelected: (id: string | null) => void;
  /** “Highlight whole garment” (ADR-131): every piece is lit and the tabs are about all of it. */
  whole: boolean;
  setWhole: (v: boolean) => void;
  unit: Unit;
  setUnit: (u: Unit) => void;
  nodes: number[];
  setNodes: (n: number[]) => void;
  tool: CadTool;
  /** Activates a tool; its category becomes the shown one (unless the tool is also in it). */
  /** `group`: the tool group to open it in, for a tool that is in two. */
  setTool: (t: CadTool, group?: ToolCategory) => void;
  category: ToolCategory;
  /** Shows a category; activates its first tool unless the current tool belongs to it. */
  setCategory: (c: ToolCategory) => void;
  settings: CadSettings;
  setSettings: (s: CadSettings) => void;
  /** Linked editing (ADR-069): changes reach the front and back together. */
  linked: boolean;
  setLinked: (v: boolean) => void;
  /** All-sizes view (ADR-072): the sizes drawn on top of the pattern, or null. */
  nested: string[] | null;
  setNested: (v: string[] | null) => void;
  /** Garment tab (ADR-073): the garment of a set shown in the editor; `ALL_GARMENTS` = all. */
  garmentTab: string | null;
  setGarmentTab: (v: string | null) => void;
  /** The canvas (zoom, reveal a piece, open a part's styles), shared with the side panels. */
  cad: RefObject<CadApi | null>;
  /** Print dialogs, opened from the top bar (owner request 2026-12-22). */
  printing: 'actual' | 'overview' | null;
  setPrinting: (v: 'actual' | 'overview' | null) => void;
  /** A measurement row the pointer is over (R4): its edge or point is highlighted on the canvas. */
  measureHover: MeasureHover | null;
  setMeasureHover: (h: MeasureHover | null) => void;
}

export interface MeasureHover {
  pieceId: string;
  edge?: string;
  point?: { x: number; y: number };
}

export const ALL_GARMENTS = '__all';

export interface GarmentTab {
  /** Garment key in the spec (`main`, `trousers`, …). */
  key: string;
  name: string;
}

/**
 * Garments of a co-ord set (ADR-073) and the garment each piece belongs to, from the component
 * tree: pieces → part → `set_garment` (tagged `part:g.<key>`).
 */
export function garmentTabs(state: Pick<GarmentDesignState, 'components' | 'patternPieces'>): {
  tabs: GarmentTab[];
  garmentOf: (p: PatternPiece) => string | null;
} {
  const byId = new Map(state.components.map((c) => [c.componentId, c]));
  const keyOf = (c: (typeof state.components)[number]) =>
    c.tags.find((t) => t.startsWith('part:g.'))?.slice('part:g.'.length) ?? null;
  const tabs = state.components
    .filter((c) => c.componentType === 'set_garment')
    .map((c) => ({ key: keyOf(c) ?? c.componentId, name: c.displayName }));
  const cache = new Map<string, string | null>();
  const garmentOf = (p: PatternPiece) => {
    if (cache.has(p.componentId)) return cache.get(p.componentId)!;
    let c = byId.get(p.componentId);
    let found: string | null = null;
    for (let guard = 0; c && guard < 12; guard++) {
      if (c.componentType === 'set_garment') {
        found = keyOf(c) ?? c.componentId;
        break;
      }
      c = c.parentComponentId ? byId.get(c.parentComponentId) : undefined;
    }
    cache.set(p.componentId, found);
    return found;
  };
  return { tabs, garmentOf };
}

/** The garment tabs and the pieces of the active one (all pieces when the design is not a set). */
export function useGarmentPieces() {
  const state = useEditor((s) => s.display);
  const { garmentTab, setGarmentTab } = usePatternUi();
  const { tabs, garmentOf } = useMemo(() => garmentTabs(state), [state]);
  const all = state.patternPieces ?? [];
  const active =
    tabs.length > 1
      ? garmentTab === ALL_GARMENTS || tabs.some((t) => t.key === garmentTab)
        ? garmentTab!
        : tabs[0]!.key
      : ALL_GARMENTS;
  const pieces = useMemo(
    () => (active === ALL_GARMENTS ? all : all.filter((p) => garmentOf(p) === active)),
    [all, active, garmentOf],
  );
  return { tabs: tabs.length > 1 ? tabs : [], active, setActive: setGarmentTab, pieces, garmentOf };
}
const Ctx = createContext<PatternUi | null>(null);

const CAL_KEY = 'aid.cad.pxPerMm';
const DEFAULT_PX_PER_MM = 96 / 25.4;

function readCalibration(): number {
  try {
    const v = Number(window.localStorage.getItem(CAL_KEY));
    return v > 0.5 && v < 20 ? v : DEFAULT_PX_PER_MM;
  } catch {
    return DEFAULT_PX_PER_MM;
  }
}

export function PatternUiProvider({ children }: { children: ReactNode }) {
  const [selected, setSelectedRaw] = useState<string | null>(null);
  const [whole, setWholeRaw] = useState(false);
  const [unit, setUnit] = useState<Unit>('cm');
  const [nodes, setNodes] = useState<number[]>([]);
  const [tool, setToolRaw] = useState<CadTool>('select');
  const [category, setCategoryRaw] = useState<ToolCategory>('select');
  const [linked, setLinked] = useState(false);
  const [nested, setNested] = useState<string[] | null>(null);
  const [garmentTab, setGarmentTab] = useState<string | null>(null);
  const [measureHover, setMeasureHover] = useState<MeasureHover | null>(null);
  const [printing, setPrinting] = useState<'actual' | 'overview' | null>(null);
  const cad = useRef<CadApi | null>(null);
  // Sketching shows its marks in the left panel (ADR-082).
  const sketchTab = (c: ToolCategory) => {
    const { tab, setTab } = usePatternLeftTab.getState();
    // The bar and the sidebar go together: another group leaves the Edit tool or Masking tab.
    if (c !== 'sketch' && c !== 'details' && (tab === 'sketch' || tab === 'markings'))
      setTab(selected || whole ? 'measure' : 'pieces');
    if (c === 'sketch') setTab('sketch');
    // ADR-133: the marks of the garment, with what they are made of and where they are.
    if (c === 'details') setTab('markings');
  };
  const setTool = (t: CadTool, group: ToolCategory = category) => {
    setToolRaw(t);
    // Lace is in two groups: the open one keeps it.
    const next = CATEGORIES.find((x) => x.id === group)?.tools.includes(t)
      ? group
      : TOOLS[t].category;
    setCategoryRaw(next);
    sketchTab(next);
  };
  const setCategory = (c: ToolCategory) => {
    setCategoryRaw(c);
    sketchTab(c);
    const def = CATEGORIES.find((x) => x.id === c)!;
    if (!def.tools.includes(tool)) setToolRaw(def.tools[0]!);
  };
  const [settings, setSettingsRaw] = useState<CadSettings>(() => ({
    snapGrid: false,
    snapPoints: true,
    showGrid: true,
    showAllowance: true,
    showDimensions: true,
    showCopies: true,
    pxPerMm: typeof window === 'undefined' ? DEFAULT_PX_PER_MM : readCalibration(),
  }));
  const setSelected = (id: string | null) => {
    setSelectedRaw(id);
    setWholeRaw(false);
    setNodes([]);
  };
  const setWhole = (v: boolean) => {
    setSelected(null);
    setWholeRaw(v);
  };
  const setSettings = (next: CadSettings) => {
    setSettingsRaw(next);
    try {
      window.localStorage.setItem(CAL_KEY, String(next.pxPerMm));
    } catch {
      // per-browser convenience only
    }
  };
  return (
    <Ctx.Provider
      value={{
        selected,
        setSelected,
        whole,
        setWhole,
        unit,
        setUnit,
        nodes,
        setNodes,
        tool,
        setTool,
        category,
        setCategory,
        settings,
        setSettings,
        linked,
        setLinked,
        nested,
        setNested,
        garmentTab,
        setGarmentTab,
        cad,
        printing,
        setPrinting,
        measureHover,
        setMeasureHover,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

/**
 * The sidebar's whole-garment panels while a piece stays selected (ADR-127): inside, nothing counts
 * as selected, so every panel shows the garment.
 */
export function WholeGarment({ children }: { children: ReactNode }) {
  const ui = usePatternUi();
  const value = useMemo(() => ({ ...ui, selected: null }), [ui]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePatternUi(): PatternUi {
  const v = useContext(Ctx);
  if (!v) throw new Error('PatternUiProvider missing');
  return v;
}

/**
 * Materials and the look choices (R5, ADR-097): the whole section, replaced as one undo step.
 * `choice` omitted keeps the current one.
 */
/**
 * `value` as `schema` accepts it, after dropping the fields it refuses (deepest first, up to 20);
 * null when it cannot be made valid (a required field is wrong) or is empty.
 */
export function cleaned<T>(
  schema: {
    safeParse: (
      v: unknown,
    ) =>
      { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[] }[] } };
  },
  value: unknown,
): T | null {
  if (value === null || value === undefined) return null;
  const v: unknown = structuredClone(value);
  for (let i = 0; i < 20; i++) {
    const r = schema.safeParse(v);
    if (r.success) return r.data;
    const path = r.error.issues[0]?.path ?? [];
    if (!path.length) return null;
    let parent = v as Record<PropertyKey, unknown>;
    for (const k of path.slice(0, -1)) parent = parent?.[k] as Record<PropertyKey, unknown>;
    const last = path[path.length - 1]!;
    if (!parent || typeof parent !== 'object' || !(last in parent)) return null;
    if (Array.isArray(parent)) parent.splice(Number(last), 1);
    else delete parent[last];
  }
  return null;
}

/** A material with a change; a field set to undefined is removed. */
export function patchMaterial(m: Material, patch: Partial<Material>): Material {
  const next = { ...m, ...patch };
  for (const k of Object.keys(next) as (keyof Material)[])
    if (next[k] === undefined) delete next[k];
  return next;
}

export function useSetMaterials() {
  const store = useEditorStore();
  const apply = useEditor((s) => s.apply);
  return (materials: Material[], label: string, choice?: MaterialChoice, groupId?: string) => {
    const state = store.getState().display;
    // A stored value the current rules refuse (an older or hand-typed entry) must not block adding
    // or changing a material: such fields are dropped one by one, the rest is kept.
    const keep = cleaned(materialChoiceSchema, choice ?? state.materialChoice) ?? undefined;
    apply(
      {
        type: 'set_materials',
        materials: materials.map((m) => cleaned(materialSchema, m) ?? m),
        ...(keep ? { materialChoice: keep } : {}),
      },
      { label, ...(groupId ? { groupId } : {}) },
    );
  };
}

/** Redraft from a new spec and apply it as one operation. */
export function useRedraft() {
  const state = useEditor((s) => s.display);
  const apply = useEditor((s) => s.apply);
  return (spec: PatternSpec, label: string, redraftEdited = false) => {
    const draft = draftPattern(spec);
    const next = draftToState(state, draft, {
      redraftEdited,
      ...(state.patternSpec ? { gradeFrom: state.patternSpec } : {}),
    });
    apply(
      {
        type: 'set_pattern_draft',
        patternSpec: draft.spec,
        components: next.components,
        patternPieces: next.patternPieces,
        garmentType: draft.garmentType,
        garmentCategory: draft.category,
      },
      { label },
    );
  };
}

/**
 * Changes the colours of the design (ADR-079): the spec only — the pieces are not redrafted, so
 * hand edits stay. One undo step.
 */
export function useSetSpec() {
  const store = useEditorStore();
  const apply = useEditor((s) => s.apply);
  return (spec: PatternSpec, label: string) => {
    const state = store.getState().display;
    apply(
      {
        type: 'set_pattern_draft',
        patternSpec: spec,
        components: state.components,
        patternPieces: state.patternPieces ?? [],
        ...(state.garmentType ? { garmentType: state.garmentType } : {}),
        ...(state.garmentCategory ? { garmentCategory: state.garmentCategory } : {}),
      },
      { label },
    );
  };
}

export function useEditPiece() {
  const state = useEditor((s) => s.display);
  const apply = useEditor((s) => s.apply);
  return (piece: PatternPiece, label: string, groupId?: string) => {
    const own = (state.patternPieces ?? []).filter((p) => p.componentId === piece.componentId);
    apply(
      {
        type: 'replace_pattern_pieces',
        componentId: piece.componentId,
        pieces: own.map((p) => (p.pieceId === piece.pieceId ? piece : p)),
      },
      { label, ...(groupId ? { groupId } : {}) },
    );
  };
}

/**
 * Replaces several pieces as ONE undo step (rearrange, pack): one `replace_pattern_pieces` per
 * part, sharing a group id. Reads the latest state for each part so earlier calls are not lost.
 */
export function useEditPieces() {
  const store = useEditorStore();
  const apply = useEditor((s) => s.apply);
  return (updated: readonly PatternPiece[], label: string) => {
    if (!updated.length) return;
    const groupId = globalThis.crypto.randomUUID();
    const byPart = new Map<string, PatternPiece[]>();
    for (const p of updated) byPart.set(p.componentId, [...(byPart.get(p.componentId) ?? []), p]);
    for (const [componentId, list] of byPart) {
      const current = store.getState().display.patternPieces ?? [];
      const own = current.filter((p) => p.componentId === componentId);
      const next = new Map(list.map((p) => [p.pieceId, p]));
      apply(
        {
          type: 'replace_pattern_pieces',
          componentId,
          pieces: own.map((p) => next.get(p.pieceId) ?? p),
        },
        { label, groupId },
      );
    }
  };
}

/**
 * Adds, changes and removes pieces as ONE undo step (cut, join, new piece — ADR-068): one
 * `replace_pattern_pieces` per part touched, sharing a group id.
 */
/** Sketch markups (ADR-082): the whole list, one undo step (or part of a group). */
export function useSetMarkups() {
  const apply = useEditor((s) => s.apply);
  return (markups: Markup[], label: string, groupId?: string) =>
    apply({ type: 'set_markups', markups }, { label, ...(groupId ? { groupId } : {}) });
}

/** Trims on the pieces (ADR-083): the whole list, one undo step. */
export function useSetTrims() {
  const apply = useEditor((s) => s.apply);
  return (trims: Trim[], label: string, groupId?: string) =>
    apply({ type: 'set_trims', trims }, { label, ...(groupId ? { groupId } : {}) });
}

export function useChangePieces() {
  const store = useEditorStore();
  const apply = useEditor((s) => s.apply);
  return (change: PieceChange, group?: string) => {
    const current = store.getState().display.patternPieces ?? [];
    // G5 part 3: a construction tool's change can be kept as a recipe step (offer it).
    const offer =
      change.edit && !cannotRecord(current, change.edit)
        ? {
            edit: change.edit,
            label: change.label,
            before: current,
            changed: change.upsert.map((p) => p.pieceId),
          }
        : null;
    useRecordOffer.getState().set(offer);
    const byId = new Map(current.map((p) => [p.pieceId, p]));
    const removed = new Set(change.remove);
    const parts = new Set<string>();
    for (const p of change.upsert) parts.add(p.componentId);
    for (const id of change.remove) {
      const p = byId.get(id);
      if (p) parts.add(p.componentId);
    }
    if (!parts.size) return;
    const groupId = group ?? globalThis.crypto.randomUUID();
    const upserts = new Map(change.upsert.map((p) => [p.pieceId, p]));
    for (const componentId of parts) {
      const latest = store.getState().display.patternPieces ?? [];
      const own = latest
        .filter((p) => p.componentId === componentId && !removed.has(p.pieceId))
        .map((p) => upserts.get(p.pieceId) ?? p);
      const added = change.upsert.filter(
        (p) => p.componentId === componentId && !latest.some((x) => x.pieceId === p.pieceId),
      );
      apply(
        { type: 'replace_pattern_pieces', componentId, pieces: [...own, ...added] },
        { label: change.label, groupId },
      );
    }
  };
}
