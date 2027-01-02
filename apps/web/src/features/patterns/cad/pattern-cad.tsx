'use client';

import type { Markup, Material, PatternPiece, PatternSpec, Trim } from '@ai-designer/garment-model';
import {
  centreLine,
  type CutLine,
  dartsOf,
  deleteNodes,
  foldPiece,
  mirrorPiece,
  symmetryAxis,
  unfoldPiece,
  EDGE_LABELS,
  ensurePath,
  insertNode,
  layoutCanvas,
  pieceCopies,
  withCopiesFootprint,
  linkedPieces,
  mapAcross,
  matchSeamLength,
  moveHandle,
  moveNodes,
  nearestOnPath,
  pairsOf,
  pathEdgeLength,
  pieceBounds,
  pointInPolygon,
  rotatePiece,
  scalePieceFrom,
  seamLength,
  seamPairs,
  setEdgeLength,
  setSegmentCurved,
  setSmooth,
  spreadAtLines,
  withPath,
  isMask,
} from '@ai-designer/pattern-model';
import {
  CircleDotIcon,
  CombineIcon,
  CrosshairIcon,
  FlipHorizontal2Icon,
  FoldHorizontalIcon,
  LayersIcon,
  LibraryIcon,
  MaximizeIcon,
  MousePointer2Icon,
  PenIcon,
  PenToolIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ScissorsIcon,
  SquareDashedBottomIcon,
  StickyNoteIcon,
  TriangleIcon,
  TriangleRightIcon,
  UnfoldHorizontalIcon,
  WavesIcon,
  WaypointsIcon,
  FootprintsIcon,
  AlignJustifyIcon,
  ChevronsLeftRightEllipsisIcon,
  PanelLeftOpenIcon,
  RulerDimensionLineIcon,
  CirclePlusIcon,
  CircleMinusIcon,
  SplineIcon,
} from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { ACTION_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { fmt, type Unit } from '../options';

import { useConstructTools } from './construct-tools';
import { ContextMenu, type MenuSection } from './context-menu';
import { type PieceChange, useDrawTools } from './draw-tools';
import { useMarkTools } from './mark-tools';
import { useMaskTools } from './mask-tools';
import { useMatchTools } from './match-tools';
import { usePartLibrary } from './part-library';
import { type PieceBadge, PieceBadges } from './piece-badges';
import { PieceVector } from './piece-vector';
import { useSketchTools } from './sketch-tools';
import { type CadTool, POINT_TOOLS, TOOL_BY_KEY, TOOLS } from './tools';

export type { CadTool } from './tools';

/**
 * CAD canvas for flat patterns (ADR-059, tools ADR-062): real-scale rulers and grid, zoom to true
 * size (1:1, calibrated), snapping to grid and points, and one active tool at a time. Each tool
 * only reacts to the gestures it owns; switching tools cancels what the previous one had started.
 * Everything is in millimetres; edits are committed once per gesture through `onCommit` (one undo
 * step).
 */

export interface CadSettings {
  snapGrid: boolean;
  snapPoints: boolean;
  showGrid: boolean;
  showAllowance: boolean;
  /** Seam names and lengths on every piece (otherwise only the selected one). */
  showDimensions: boolean;
  /**
   * Every piece to cut (owner request U3, ADR-116): mirror images of pairs and fold halves opened
   * out, drawn from their piece. Absent = shown.
   */
  showCopies?: boolean;
  /** Screen pixels per millimetre at 100 % (calibration). */
  pxPerMm: number;
}

export interface CadApi {
  zoomTo(level: 'fit' | 'actual' | 'in' | 'out'): void;
  /** Bring a piece into view (keeps the zoom). */
  /** `also`: other pieces to keep in view with it, zooming out when they do not fit. */
  reveal?(pieceId: string, also?: readonly string[]): void;
  /** Open the part library card for a piece (ADR-077). */
  openStyles?(pieceId: string): boolean;
}

const RULER = 22;
const STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
/** Pick distance in screen pixels. */
const HIT = 9;

type Pt = { x: number; y: number };
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move-piece'; piece: PatternPiece; start: Pt; origin: Pt; moved: boolean }
  | { kind: 'nodes'; piece: PatternPiece; start: Pt; indices: number[]; anchor: Pt }
  | { kind: 'handle'; piece: PatternPiece; index: number; which: 'in' | 'out' }
  | { kind: 'box'; piece: PatternPiece; start: Pt; add: boolean }
  | { kind: 'spread'; start: Pt; base: number }
  | { kind: 'scale'; piece: PatternPiece; handle: Handle }
  | { kind: 'rotate'; piece: PatternPiece; center: Pt; a0: number }
  | { kind: 'grain'; piece: PatternPiece; from: Pt };

/** Multi-line spread in progress (lengthen / widen). Lines are in piece coordinates. */
interface Spread {
  pieceId: string;
  dir: Pt;
  points: Pt[];
  amount: number;
}

const NO_MARKUPS: readonly Markup[] = [];
const NO_TRIMS: readonly Trim[] = [];
const NO_MATERIALS: readonly Material[] = [];

/** Kept free above the pieces: the ruler and one row of material icons. */
const TOP_PX = 64;
/**
 * Readable canvas (owner request R10): "fit" keeps a typical piece at least this many pixels
 * tall; dimensions are drawn only on pieces at least DETAIL_PX on screen (or selected); below
 * NAME_ONLY_PX a piece shows its name only.
 */
const READABLE_PX = 140;
const DETAIL_PX = 90;
const NAME_ONLY_PX = 60;
const pieceScreenPx = (p: PatternPiece, z: number) => {
  const b = pieceBounds(p);
  return Math.max(b.width, b.height) * z;
};

export function PatternCad({
  pieces,
  unit,
  editable,
  tool,
  onTool,
  settings,
  selectedId,
  onSelect,
  nodes,
  onNodes,
  onCommit,
  onChangePieces,
  linked = false,
  family,
  nested,
  spec,
  onStyle,
  onOpenStyles,
  apiRef,
  overlay,
  fabric,
  markups,
  onMarkups,
  trims,
  onTrims,
  materials,
  pictures,
  highlight,
  alsoSelected,
  onToggleAlso,
  badges,
  onBadges,
  plain = false,
}: {
  pieces: readonly PatternPiece[];
  unit: Unit;
  editable: boolean;
  tool: CadTool;
  onTool: (t: CadTool) => void;
  settings: CadSettings;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /**
   * Owner request U5 (ADR-118): more pieces picked with Ctrl / ⌘-click with the select tool, so a
   * request to the AI can be about several pieces.
   */
  alsoSelected?: readonly string[];
  onToggleAlso?: (id: string) => void;
  nodes: readonly number[];
  onNodes: (n: number[]) => void;
  onCommit: (piece: PatternPiece, label: string, group?: string) => void;
  /** Changes that add or remove pieces (cut, join, new piece — ADR-068): one undo step. */
  onChangePieces?: (change: PieceChange, group?: string) => void;
  /** Linked editing (ADR-069): size changes and seam lengths reach the front and back together. */
  linked?: boolean;
  /** Garment family (button sizes and spacing). */
  family?: string;
  /** All-sizes view (ADR-072): each size's outlines (canvas offset of each piece applies). */
  nested?: { size: string; outlines: Map<string, Pt[]>; index: number; baseIndex: number }[] | null;
  /** The drafting spec and how to apply a style change (part library, ADR-073). */
  spec?: PatternSpec | null;
  onStyle?: (spec: PatternSpec, label: string) => void;
  /**
   * Opens a piece's styles somewhere else (the sidebar's Library, owner request S3) instead of the
   * pop-up on the canvas; a click on a piece then only selects it.
   */
  onOpenStyles?: (piece: PatternPiece) => void;
  apiRef?: React.RefObject<CadApi | null>;
  /** An edge or point to light up (the measurement row under the pointer, R4). */
  highlight?: { pieceId: string; edge?: string; point?: Pt } | null;
  overlay?: ReactNode;
  /** Arrange: the fabric band pieces are packed into (canvas mm). */
  fabric?: { x: number; y: number; width: number; length: number } | null;
  /** Sketch markups on the pattern (ADR-082) and how to change them (one undo step each). */
  markups?: readonly Markup[];
  onMarkups?: (next: Markup[], label: string, group?: string) => void;
  /** Small icons on each piece: its materials, and the ones still missing (ADR-125). */
  badges?: ReadonlyMap<string, readonly PieceBadge[]>;
  /** The pieces alone, without seam names, lengths and sizes (masking). */
  plain?: boolean;
  /** The pointer on a piece's icons (select tool only). */
  onBadges?: (pieceId: string, what: 'hover' | 'leave' | 'click', at: DOMRect) => void;
  /** Trims on the pieces (ADR-083). */
  trims?: readonly Trim[];
  onTrims?: (next: Trim[], label: string, group?: string) => void;
  /** The design's materials, for marks and trims made of one (ADR-133). */
  materials?: readonly Material[];
  /** Their pictures, by material id (ADR-134). */
  pictures?: ReadonlyMap<string, string>;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<{ z: number; x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<PatternPiece | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [snapMark, setSnapMark] = useState<Pt | null>(null);
  const [measure, setMeasure] = useState<{ a: Pt; b: Pt | null } | null>(null);
  const [spread, setSpread] = useState<Spread | null>(null);
  const [box, setBox] = useState<{ start: Pt; end: Pt } | null>(null);
  const [seam, setSeam] = useState<{ pieceId: string; edge: string } | null>(null);
  const [hover, setHover] = useState<{ pieceId: string; point: Pt; edge: string | null } | null>(
    null,
  );
  const [space, setSpace] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const nudgeGroup = useRef<{ id: string; at: number } | null>(null);
  const onNodesRef = useRef(onNodes);
  onNodesRef.current = onNodes;

  // Switching tools cancels whatever the previous tool had started.
  useEffect(() => {
    gesture.current = null;
    setMeasure(null);
    setSpread(null);
    setDraft(null);
    setBox(null);
    setSeam(null);
    setHover(null);
    setSnapMark(null);
    if (!POINT_TOOLS.has(tool)) onNodesRef.current([]);
  }, [tool]);
  // A spread or seam belongs to one piece: selecting another piece drops it.
  useEffect(() => {
    setSpread((s) => (s && s.pieceId !== selectedId ? null : s));
    setSeam((s) => (s && s.pieceId !== selectedId ? null : s));
  }, [selectedId]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e)
        setSize({
          w: Math.max(100, e.contentRect.width - RULER),
          h: Math.max(100, e.contentRect.height - RULER),
        });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showCopies = settings.showCopies !== false;
  // U3: a piece's copies take room on the canvas, so the layout places the piece with them.
  const footprints = useMemo(
    () => (showCopies ? pieces.map((p) => withCopiesFootprint(p)) : pieces),
    [pieces, showCopies],
  );
  const layout = useMemo(() => layoutCanvas(footprints), [footprints]);
  const shown = useMemo(
    () => pieces.map((p) => (draft && p.pieceId === draft.pieceId ? draft : p)),
    [pieces, draft],
  );
  const offset = useCallback(
    (p: PatternPiece): Pt =>
      draft && draft.pieceId === p.pieceId && draft.canvas
        ? draft.canvas
        : (layout.get(p.pieceId) ?? { x: 0, y: 0 }),
    [layout, draft],
  );

  const extent = useMemo(() => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of footprints) {
      const o = layout.get(p.pieceId) ?? { x: 0, y: 0 };
      const b = pieceBounds(p);
      x0 = Math.min(x0, b.x + o.x);
      y0 = Math.min(y0, b.y + o.y);
      x1 = Math.max(x1, b.x + b.width + o.x);
      y1 = Math.max(y1, b.y + b.height + o.y);
    }
    if (fabric) {
      x0 = Math.min(x0, fabric.x);
      y0 = Math.min(y0, fabric.y);
      x1 = Math.max(x1, fabric.x + fabric.width);
      y1 = Math.max(y1, fabric.y + fabric.length);
    }
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 1000, y1: 800 };
  }, [footprints, layout, fabric]);

  // A typical piece's size (mm), so "fit" never shrinks pieces below a readable size (R10).
  const typical = useMemo(() => {
    const sizes = pieces
      .map((p) => {
        const b = pieceBounds(p);
        return Math.max(b.width, b.height);
      })
      .sort((a, b) => a - b);
    return sizes.length ? sizes[Math.floor(sizes.length / 2)]! : 0;
  }, [pieces]);

  /** `readable`: the first view (R10) — never shrink a typical piece below READABLE_PX. */
  const fit = useCallback(
    (readable = false) => {
      const pad = 60;
      const fitZ = Math.min(
        size.w / (extent.x1 - extent.x0 + pad * 2),
        (size.h - TOP_PX) / (extent.y1 - extent.y0 + pad),
      );
      // Everything fits when that keeps a typical piece at least READABLE_PX on screen; otherwise
      // show the start of the layout at a readable size and let the designer scroll.
      const z = readable && typical > 0 ? Math.max(fitZ, Math.min(READABLE_PX / typical, 1)) : fitZ;
      // The ruler and the material icons of the top row need their room at every zoom.
      const top = Math.max(pad, TOP_PX / z);
      setView(
        z > fitZ * 1.02
          ? { z, x: extent.x0 - pad, y: extent.y0 - top }
          : {
              z,
              x: extent.x0 - pad - (size.w / z - (extent.x1 - extent.x0 + pad * 2)) / 2,
              y: extent.y0 - top,
            },
      );
    },
    [extent, size, typical],
  );

  useEffect(() => {
    if (!view && pieces.length) fit(true);
  }, [view, pieces.length, fit]);

  const v = view ?? { z: 1, x: 0, y: 0 };
  const zoomAt = useCallback(
    (factor: number, at?: Pt) => {
      setView((cur) => {
        const c = cur ?? v;
        const z = Math.min(80, Math.max(0.05, c.z * factor));
        const cx = at?.x ?? c.x + size.w / c.z / 2;
        const cy = at?.y ?? c.y + size.h / c.z / 2;
        return { z, x: cx - (cx - c.x) * (c.z / z), y: cy - (cy - c.y) * (c.z / z) };
      });
    },
    [size, v],
  );

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      ...apiRef.current,
      zoomTo: (level) => {
        if (level === 'fit') fit();
        else if (level === 'in') zoomAt(1.25);
        else if (level === 'out') zoomAt(0.8);
        else zoomAt(settings.pxPerMm / v.z);
      },
    };
  }, [apiRef, fit, zoomAt, settings.pxPerMm, v.z]);

  const toMm = useCallback(
    (e: { clientX: number; clientY: number }): Pt => {
      const r = svgRef.current?.getBoundingClientRect();
      if (!r) return { x: 0, y: 0 };
      return { x: v.x + (e.clientX - r.left) / v.z, y: v.y + (e.clientY - r.top) / v.z };
    },
    [v],
  );

  // Grid step: the smallest step that is at least 8 px on screen.
  const step = STEPS.find((s) => s * v.z >= 8) ?? 1000;
  const major = step * (STEPS.indexOf(step) % 3 === 1 ? 5 : 10) >= 10 ? step * 10 : step * 5;

  /** Snap a canvas point (mm): pieces' points first, then the grid. */
  const snap = useCallback(
    (
      p: Pt,
      opts: { exclude?: { pieceId: string; nodes: Set<number> } } = {},
    ): { p: Pt; snapped: boolean } => {
      const tol = 8 / v.z;
      if (settings.snapPoints) {
        let best: Pt | null = null;
        let bd = tol;
        for (const piece of shown) {
          const o = offset(piece);
          const path = piece.path ?? [];
          path.forEach((nd, i) => {
            if (opts.exclude && opts.exclude.pieceId === piece.pieceId && opts.exclude.nodes.has(i))
              return;
            const q = { x: nd.x + o.x, y: nd.y + o.y };
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d < bd) {
              bd = d;
              best = q;
            }
          });
        }
        if (best) return { p: best, snapped: true };
      }
      if (settings.snapGrid) {
        const g = step < 1 ? 1 : step;
        return { p: { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g }, snapped: true };
      }
      return { p, snapped: false };
    },
    [shown, offset, settings.snapGrid, settings.snapPoints, step, v.z],
  );

  const constrain = (from: Pt, to: Pt, on: boolean, stepDeg = 45): Pt => {
    if (!on) return to;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const unitA = (stepDeg * Math.PI) / 180;
    const a = Math.round(Math.atan2(dy, dx) / unitA) * unitA;
    const L = Math.hypot(dx, dy);
    return { x: from.x + Math.cos(a) * L, y: from.y + Math.sin(a) * L };
  };

  const selected = shown.find((p) => p.pieceId === selectedId) ?? null;
  const base = pieces.find((p) => p.pieceId === selectedId) ?? null;
  const selectedPath = useMemo(() => (selected ? ensurePath(selected) : null), [selected]);
  const draw = useDrawTools({
    tool,
    editable: editable && !!onChangePieces,
    pieces,
    offset,
    zoom: v.z,
    unit,
    selectedId,
    onSelect,
    onChange: (c) => onChangePieces?.(c),
    visible: { x0: v.x, x1: v.x + size.w / v.z },
  });

  const sketch = useSketchTools({
    tool,
    editable: editable && !!onMarkups,
    pieces,
    offset,
    zoom: v.z,
    unit,
    markups: markups ?? NO_MARKUPS,
    ...(onMarkups ? { onMarkups } : {}),
    trims: trims ?? NO_TRIMS,
    ...(onTrims ? { onTrims } : {}),
    ...(materials ? { trimMaterials: materials.filter((m) => m.type === 'trim') } : {}),
    ...(onChangePieces ? { onChangePieces } : {}),
  });

  // ── linked editing and seam matching (ADR-069) ──
  const pairs = useMemo(() => seamPairs(pieces), [pieces]);
  const match = useMatchTools({
    tool,
    editable,
    linked,
    pieces,
    pairs,
    offset,
    zoom: v.z,
    unit,
    onSelect,
    onChange: (c) =>
      onChangePieces ? onChangePieces(c) : c.upsert[0] && onCommit(c.upsert[0], c.label),
  });
  const build = useConstructTools({
    tool,
    editable: editable && !!onChangePieces,
    pieces,
    pairs,
    offset,
    zoom: v.z,
    unit,
    onSelect,
    onChange: (c) => onChangePieces?.(c),
    visible: { x0: v.x, x1: v.x + size.w / v.z },
  });
  const marks = useMarkTools({
    tool,
    editable: editable && !!onChangePieces,
    pieces,
    offset,
    zoom: v.z,
    unit,
    ...(family ? { family } : {}),
    onSelect,
    onChange: (c) => onChangePieces?.(c),
    visible: { x0: v.x, x1: v.x + size.w / v.z },
    ...(materials ? { materials } : {}),
  });
  const mask = useMaskTools({
    tool,
    onTool,
    editable: editable && !!onChangePieces,
    pieces,
    offset,
    zoom: v.z,
    onChange: (c) => onChangePieces?.(c),
    trims: trims ?? NO_TRIMS,
    ...(onTrims ? { onTrims } : {}),
    materials: materials ?? NO_MATERIALS,
    selectedId,
  });
  const library = usePartLibrary({
    spec,
    pieces,
    offset,
    zoom: v.z,
    editable,
    ...(onStyle ? { onStyle } : {}),
  });
  const openStyles = (p: PatternPiece | null) => {
    if (onOpenStyles) {
      if (p) onOpenStyles(p);
      return true;
    }
    return library.open(p);
  };
  // Reveal a piece / open its styles from outside the canvas (the flat, the library, ADR-077).
  useEffect(() => {
    if (!apiRef?.current) return;
    apiRef.current = {
      ...apiRef.current,
      reveal: (id, also = []) => {
        const shownBoxes = pieces
          .filter((x) => x.pieceId === id || also.includes(x.pieceId))
          .map((p) => {
            const b = pieceBounds(p);
            const o = offset(p);
            return {
              x0: o.x + b.x,
              y0: o.y + b.y,
              x1: o.x + b.x + b.width,
              y1: o.y + b.y + b.height,
            };
          });
        if (!shownBoxes.length) return;
        const x0 = Math.min(...shownBoxes.map((b) => b.x0));
        const y0 = Math.min(...shownBoxes.map((b) => b.y0));
        const x1 = Math.max(...shownBoxes.map((b) => b.x1));
        const y1 = Math.max(...shownBoxes.map((b) => b.y1));
        setView((c) => {
          const cur = c ?? { z: 1, x: 0, y: 0 };
          const z = also.length
            ? Math.min(cur.z, (size.w * 0.85) / (x1 - x0), (size.h * 0.85) / (y1 - y0))
            : cur.z;
          return { z, x: (x0 + x1) / 2 - size.w / z / 2, y: (y0 + y1) / 2 - size.h / z / 2 };
        });
      },
      openStyles: (id) => openStyles(pieces.find((x) => x.pieceId === id) ?? null),
    };
  });
  /** Commits a change; with Linked on, `partner` makes the same change on the front/back counterparts. */
  const commitLinked = (
    primary: PatternPiece,
    label: string,
    partner: (p: PatternPiece) => PatternPiece | null,
  ) => {
    const others =
      linked && onChangePieces
        ? linkedPieces(pieces, primary.pieceId)
            .map(partner)
            .filter((p): p is PatternPiece => !!p)
        : [];
    if (!others.length) return onCommit(primary, label);
    onChangePieces!({
      upsert: [primary, ...others],
      remove: [],
      label: `${label} (linked: ${others.map((p) => p.name).join(', ')})`,
    });
  };
  /** The partner seam's change that keeps a 1:1 seam pair fitting after `next` changed. */
  const partnerSeamFix = (next: PatternPiece, edge: string): PatternPiece | null => {
    const pair = pairsOf(pairs, { pieceId: next.pieceId, edge }).find(
      (q) => q.a.length === 1 && q.b.length === 1,
    );
    if (!pair) return null;
    const inA = pair.a[0]!.pieceId === next.pieceId && pair.a[0]!.edge === edge;
    const other = inA ? pair.b[0]! : pair.a[0]!;
    const op = pieces.find((p) => p.pieceId === other.pieceId);
    if (!op || op.pieceId === next.pieceId) return null;
    const mid = (pair.range[0] + pair.range[1]) / 2;
    const L = seamLength(next, edge);
    return matchSeamLength(op, other.edge, inA ? L + mid : L - mid);
  };
  const linkedScale = (before: PatternPiece, after: PatternPiece) => (p: PatternPiece) => {
    const b0 = pieceBounds(before);
    const b1 = pieceBounds(after);
    const sx = b1.width / b0.width;
    const sy = b1.height / b0.height;
    const pb = pieceBounds(p);
    const centred = Math.abs(b1.x - b0.x) > 0.05 || Math.abs(b1.y - b0.y) > 0.05;
    return {
      ...scalePieceFrom(p, sx, sy, centred ? { x: pb.cx, y: pb.cy } : { x: pb.x, y: pb.y }),
      ...(p.canvas ? { canvas: p.canvas } : {}),
    };
  };

  // Relativity (ADR-086): joined pieces that must follow an edit are asked about in the editor's
  // Messages panel (R3, `useFollowUpQuestions`), not here.

  /** Piece under a canvas point (topmost), via the SVG hit target or a geometric test. */
  const pieceAt = (target: Element): PatternPiece | null => {
    const id = target.closest('[data-piece-id]')?.getAttribute('data-piece-id') ?? null;
    return id ? (shown.find((x) => x.pieceId === id) ?? null) : null;
  };
  /** Nearest seam-line point of a piece (piece coords) and the edge it is on. */
  const nearOutline = (piece: PatternPiece, p: Pt) => {
    const o = offset(piece);
    const path = ensurePath(piece);
    const near = nearestOnPath(path, { x: p.x - o.x, y: p.y - o.y });
    return { ...near, edge: path[near.seg]?.seg ?? null, path, o };
  };
  /** Piece whose seam line is within the pick distance (selected piece first). */
  const outlineAt = (p: Pt) => {
    const order = selected ? [selected, ...shown.filter((x) => x !== selected)] : shown;
    for (const piece of order) {
      const n = nearOutline(piece, p);
      if (n.d * v.z <= HIT) return { piece, ...n };
    }
    return null;
  };

  // Scale tool geometry (piece coords) for the selected piece.
  const scaleBox = selected && tool === 'scale' ? pieceBounds(selected) : null;
  const handlePoint = (b: ReturnType<typeof pieceBounds>, h: Handle): Pt => ({
    x: h.includes('w') ? b.x : h.includes('e') ? b.x + b.width : b.cx,
    y: h.includes('n') ? b.y : h.includes('s') ? b.y + b.height : b.cy,
  });

  const commitSpread = useCallback(
    (typed?: number) => {
      if (!spread) return;
      const amount = typed ?? spread.amount;
      const piece = pieces.find((p) => p.pieceId === spread.pieceId);
      if (piece && Math.abs(amount) >= 0.1 && spread.points.length) {
        const lines: CutLine[] = spread.points.map((point) => ({ point, dir: spread.dir }));
        const verb = spread.dir.x
          ? amount > 0
            ? 'Lengthen'
            : 'Shorten'
          : amount > 0
            ? 'Widen'
            : 'Narrow';
        commitLinked(
          spreadAtLines(piece, lines, amount),
          `${verb} ${piece.name} by ${fmt(Math.abs(amount), unit)} ${unit}${lines.length > 1 ? ` at ${lines.length} lines` : ''}`,
          (p) =>
            spreadAtLines(
              p,
              lines.map((l) => ({ point: mapAcross(piece, p, l.point), dir: l.dir })),
              amount,
            ),
        );
      }
      setSpread(null);
    },
    [spread, pieces, onCommit, unit, linked],
  );

  // ── pointer handling ──
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    wrap.current?.focus();
    const p = toMm(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (tool === 'pan' || space || e.button === 1) {
      gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
      return;
    }
    if (e.button !== 0) return;
    const piece = pieceAt(e.target as Element);
    if (mask.down(p)) return;
    if (sketch.down(p, piece)) return;
    if (draw.down(p, piece)) return;
    if (match.down(p)) return;
    if (build.down(p)) return;
    if (marks.down(p)) return;
    const startPan = () => {
      gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
    };
    const choose = (pc: PatternPiece | null) => {
      if ((pc?.pieceId ?? null) !== selectedId) {
        onSelect(pc?.pieceId ?? null);
        onNodes([]);
      }
    };
    switch (tool) {
      case 'measure': {
        const s = snap(p).p;
        setMeasure((m) => (!m || m.b ? { a: s, b: null } : { a: m.a, b: s }));
        return;
      }
      case 'select': {
        if (piece && onToggleAlso && (e.ctrlKey || e.metaKey) && selectedId) {
          if (piece.pieceId !== selectedId) onToggleAlso(piece.pieceId);
          return;
        }
        choose(piece);
        if (!piece) return startPan();
        if (editable)
          gesture.current = {
            kind: 'move-piece',
            piece,
            start: p,
            origin: offset(piece),
            moved: false,
          };
        return;
      }
      case 'point': {
        if (piece && piece.pieceId !== selectedId) {
          choose(piece);
          return;
        }
        if (!selected) return startPan();
        gesture.current = { kind: 'box', piece: selected, start: p, add: e.shiftKey };
        setBox({ start: p, end: p });
        return;
      }
      case 'delete-point':
      case 'convert': {
        // Points are handled by onNodeDown; here: segments (convert) or choosing a piece.
        if (tool === 'convert' && editable && selected) {
          const n = nearOutline(selected, p);
          if (n.d * v.z <= HIT) {
            const path = n.path;
            const curved = !!(path[n.seg]?.out || path[(n.seg + 1) % path.length]?.in);
            onCommit(
              withPath(selected, setSegmentCurved(path, n.seg, !curved)),
              `${curved ? 'Straighten' : 'Curve'} a seam of ${selected.name}`,
            );
            return;
          }
        }
        if (piece) choose(piece);
        else startPan();
        return;
      }
      case 'add-point':
      case 'notch': {
        const hit = outlineAt(p);
        if (!hit) {
          if (piece) choose(piece);
          else startPan();
          return;
        }
        choose(hit.piece);
        if (!editable) return;
        if (tool === 'add-point') {
          const next = insertNode(hit.path, hit.seg, hit.t);
          onCommit(withPath(hit.piece, next), `Add a point to ${hit.piece.name}`);
          return;
        }
        // Notch: remove the one under the cursor, else add one on the seam line.
        const local = { x: p.x - hit.o.x, y: p.y - hit.o.y };
        const existing = hit.piece.notches.findIndex(
          (q) => Math.hypot(q.x - local.x, q.y - local.y) * v.z <= HIT,
        );
        if (existing >= 0)
          onCommit(
            { ...hit.piece, notches: hit.piece.notches.filter((_, i) => i !== existing) },
            `Remove a notch from ${hit.piece.name}`,
          );
        else
          onCommit(
            {
              ...hit.piece,
              notches: [
                ...hit.piece.notches,
                { x: Math.round(hit.point.x * 10) / 10, y: Math.round(hit.point.y * 10) / 10 },
              ],
            },
            `Add a notch to ${hit.piece.name}`,
          );
        return;
      }
      case 'seam': {
        const hit = outlineAt(p);
        if (hit && hit.edge) {
          choose(hit.piece);
          setSeam({ pieceId: hit.piece.pieceId, edge: hit.edge });
        } else {
          setSeam(null);
          if (piece) choose(piece);
          else startPan();
        }
        return;
      }
      case 'lengthen':
      case 'widen': {
        const target = piece ?? selected;
        if (!target || !editable) return startPan();
        choose(target);
        const o = offset(target);
        const local = { x: p.x - o.x, y: p.y - o.y };
        const dir = tool === 'lengthen' ? { x: 1, y: 0 } : { x: 0, y: 1 };
        setSpread((s) =>
          s && s.pieceId === target.pieceId
            ? { ...s, points: [...s.points, local] }
            : { pieceId: target.pieceId, dir, points: [local], amount: 0 },
        );
        gesture.current = {
          kind: 'spread',
          start: p,
          base: spread && spread.pieceId === target.pieceId ? spread.amount : 0,
        };
        return;
      }
      case 'scale': {
        // Handles are hit on their own elements (onHandle); a click elsewhere selects.
        choose(piece);
        if (!piece) startPan();
        return;
      }
      case 'rotate': {
        const target = piece ?? selected;
        if (!target) return startPan();
        choose(target);
        if (!editable) return;
        const b = pieceBounds(target);
        const o = offset(target);
        const center = { x: b.cx + o.x, y: b.cy + o.y };
        gesture.current = {
          kind: 'rotate',
          piece: target,
          center,
          a0: Math.atan2(p.y - center.y, p.x - center.x),
        };
        return;
      }
      case 'grain': {
        const target = piece ?? selected;
        if (!target) return startPan();
        choose(target);
        if (!editable) return;
        const o = offset(target);
        gesture.current = { kind: 'grain', piece: target, from: { x: p.x - o.x, y: p.y - o.y } };
        return;
      }
      case 'fit':
      default: {
        choose(piece);
        if (!piece) startPan();
      }
    }
  };

  const onNodeDown = (e: ReactPointerEvent, piece: PatternPiece, index: number) => {
    if (!editable || !POINT_TOOLS.has(tool) || space) return;
    e.stopPropagation();
    wrap.current?.focus();
    if (tool === 'delete-point') {
      const path = ensurePath(piece);
      if (path.length <= 3) return;
      onCommit(withPath(piece, deleteNodes(path, [index])), `Delete a point of ${piece.name}`);
      onNodes([]);
      return;
    }
    if (tool === 'convert') {
      const path = ensurePath(piece);
      const smooth = !path[index]!.smooth;
      onCommit(
        withPath(piece, setSmooth(path, index, smooth)),
        `Make a point ${smooth ? 'smooth' : 'a corner'} on ${piece.name}`,
      );
      onNodes([index]);
      return;
    }
    svgRef.current?.setPointerCapture(e.pointerId);
    const sel = e.shiftKey
      ? nodes.includes(index)
        ? nodes.filter((n) => n !== index)
        : [...nodes, index]
      : nodes.includes(index)
        ? [...nodes]
        : [index];
    onNodes(sel);
    const path = ensurePath(piece);
    const o = offset(piece);
    gesture.current = {
      kind: 'nodes',
      piece,
      start: toMm(e),
      indices: sel,
      anchor: { x: path[index]!.x + o.x, y: path[index]!.y + o.y },
    };
  };

  const onHandleDown = (
    e: ReactPointerEvent,
    piece: PatternPiece,
    index: number,
    which: 'in' | 'out',
  ) => {
    if (!editable || tool !== 'point') return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    gesture.current = { kind: 'handle', piece, index, which };
  };

  const onScaleHandleDown = (e: ReactPointerEvent, h: Handle) => {
    if (!editable || !base) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    gesture.current = { kind: 'scale', piece: base, handle: h };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const p = toMm(e);
    setCursor(p);
    if (gesture.current?.kind !== 'pan' && mask.move(p, e.buttons)) return;
    if (gesture.current?.kind !== 'pan' && sketch.move(p, e.buttons)) return;
    if (gesture.current?.kind !== 'pan' && draw.move(p, e.buttons)) return;
    if (!gesture.current) {
      match.move(p);
      build.move(p);
      library.hoverAt(tool === 'select' ? pieceAt(e.target as Element) : null, p);
    }
    const g = gesture.current;
    if (!g) {
      if (tool === 'measure' && measure && !measure.b) {
        const s = snap(p);
        setSnapMark(s.snapped ? s.p : null);
      }
      if (tool === 'add-point' || tool === 'notch' || tool === 'seam' || tool === 'convert') {
        const hit = outlineAt(p);
        setHover(hit ? { pieceId: hit.piece.pieceId, point: hit.point, edge: hit.edge } : null);
      }
      return;
    }
    if (g.kind === 'pan') {
      setView({ z: v.z, x: g.vx - (e.clientX - g.sx) / v.z, y: g.vy - (e.clientY - g.sy) / v.z });
      return;
    }
    if (g.kind === 'move-piece') {
      const to = constrain(g.start, p, e.shiftKey);
      if (!g.moved && Math.hypot(to.x - g.start.x, to.y - g.start.y) * v.z < 3) return;
      g.moved = true;
      setDraft({
        ...g.piece,
        canvas: {
          x: Math.round(g.origin.x + to.x - g.start.x),
          y: Math.round(g.origin.y + to.y - g.start.y),
        },
      });
      return;
    }
    if (g.kind === 'nodes') {
      const want = constrain(
        g.anchor,
        { x: g.anchor.x + p.x - g.start.x, y: g.anchor.y + p.y - g.start.y },
        e.shiftKey,
      );
      const s = e.altKey
        ? { p: want, snapped: false }
        : snap(want, { exclude: { pieceId: g.piece.pieceId, nodes: new Set(g.indices) } });
      setSnapMark(s.snapped ? s.p : null);
      const dx = Math.round((s.p.x - g.anchor.x) * 10) / 10;
      const dy = Math.round((s.p.y - g.anchor.y) * 10) / 10;
      setDraft(withPath(g.piece, moveNodes(ensurePath(g.piece), g.indices, dx, dy)));
      return;
    }
    if (g.kind === 'handle') {
      const o = offset(g.piece);
      setDraft(
        withPath(
          g.piece,
          moveHandle(ensurePath(g.piece), g.index, g.which, { x: p.x - o.x, y: p.y - o.y }),
        ),
      );
      return;
    }
    if (g.kind === 'box') {
      setBox({ start: g.start, end: p });
      return;
    }
    if (g.kind === 'spread') {
      if (!spread) return;
      const nrm = { x: -spread.dir.y, y: spread.dir.x };
      const raw = (p.x - g.start.x) * nrm.x + (p.y - g.start.y) * nrm.y;
      if (Math.abs(raw) * v.z < 3) return;
      const r = settings.snapGrid ? 1 : 10;
      setSpread({ ...spread, amount: Math.round((g.base + raw) * r) / r });
      return;
    }
    if (g.kind === 'scale') {
      const piece = g.piece;
      const b = pieceBounds(piece);
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      const fromCentre = e.altKey;
      const opposite: Handle = (
        {
          nw: 'se',
          n: 's',
          ne: 'sw',
          e: 'w',
          se: 'nw',
          s: 'n',
          sw: 'ne',
          w: 'e',
        } as const
      )[g.handle];
      const anchor = fromCentre ? { x: b.cx, y: b.cy } : handlePoint(b, opposite);
      const grip = handlePoint(b, g.handle);
      const horiz = g.handle.includes('e') || g.handle.includes('w');
      const vert = g.handle.includes('n') || g.handle.includes('s');
      let sx =
        horiz && Math.abs(grip.x - anchor.x) > 0.01
          ? (local.x - anchor.x) / (grip.x - anchor.x)
          : 1;
      let sy =
        vert && Math.abs(grip.y - anchor.y) > 0.01 ? (local.y - anchor.y) / (grip.y - anchor.y) : 1;
      if (horiz && vert && !e.shiftKey) sx = sy = Math.max(sx, sy);
      sx = Math.max(0.05, sx);
      sy = Math.max(0.05, sy);
      // Round to 0.5 mm of the resulting size.
      const W = Math.round(b.width * sx * 2) / 2;
      const H = Math.round(b.height * sy * 2) / 2;
      setDraft({ ...scalePieceFrom(piece, W / b.width, H / b.height, anchor), canvas: o });
      return;
    }
    if (g.kind === 'rotate') {
      let deg = ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.a0) * 180) / Math.PI;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg * 2) / 2;
      setDraft({ ...rotatePiece(g.piece, deg), canvas: offset(g.piece), notes: [String(deg)] });
      return;
    }
    if (g.kind === 'grain') {
      const o = offset(g.piece);
      const to0 = { x: p.x - o.x, y: p.y - o.y };
      const to = constrain(g.from, to0, e.shiftKey);
      setDraft({ ...g.piece, grainline: { from: g.from, to }, canvas: o });
    }
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    if (!gesture.current && mask.up()) return;
    if (!gesture.current && sketch.up()) return;
    if (!gesture.current && draw.up()) return;
    const g = gesture.current;
    gesture.current = null;
    setSnapMark(null);
    if (!g) return;
    if (g.kind === 'move-piece' && !g.moved && !onOpenStyles) library.open(g.piece);
    else if (g.kind === 'move-piece' && g.moved && draft?.canvas)
      onCommit({ ...g.piece, canvas: draft.canvas }, `Move ${g.piece.name}`);
    else if ((g.kind === 'nodes' || g.kind === 'handle') && draft)
      onCommit(
        draft,
        g.kind === 'nodes'
          ? `Move ${g.indices.length > 1 ? `${g.indices.length} points` : 'a point'} of ${draft.name}`
          : `Shape a curve of ${draft.name}`,
      );
    else if (g.kind === 'box') {
      const end = toMm(e);
      const o = offset(g.piece);
      const x0 = Math.min(g.start.x, end.x) - o.x;
      const x1 = Math.max(g.start.x, end.x) - o.x;
      const y0 = Math.min(g.start.y, end.y) - o.y;
      const y1 = Math.max(g.start.y, end.y) - o.y;
      const moved = Math.hypot(end.x - g.start.x, end.y - g.start.y) * v.z > 3;
      const hit = moved
        ? ensurePath(g.piece)
            .map((nd, i) => (nd.x >= x0 && nd.x <= x1 && nd.y >= y0 && nd.y <= y1 ? i : -1))
            .filter((i) => i >= 0)
        : [];
      onNodes(g.add ? [...new Set([...nodes, ...hit])] : hit);
      setBox(null);
    } else if (g.kind === 'scale' && draft) {
      const b0 = pieceBounds(g.piece);
      const b1 = pieceBounds(draft);
      if (Math.abs(b1.width - b0.width) > 0.2 || Math.abs(b1.height - b0.height) > 0.2)
        commitLinked(
          { ...draft, canvas: g.piece.canvas ?? draft.canvas },
          `Scale ${g.piece.name} to ${fmt(b1.width, unit)} × ${fmt(b1.height, unit)} ${unit}`,
          linkedScale(g.piece, draft),
        );
    } else if (g.kind === 'rotate' && draft) {
      const deg = Number(draft.notes[0] ?? 0);
      if (Math.abs(deg) >= 0.5)
        onCommit(
          { ...rotatePiece(g.piece, deg), canvas: g.piece.canvas ?? offset(g.piece) },
          `Rotate ${g.piece.name} ${deg > 0 ? '+' : ''}${deg}°`,
        );
    } else if (g.kind === 'grain' && draft?.grainline) {
      const gl = draft.grainline;
      if (Math.hypot(gl.to.x - gl.from.x, gl.to.y - gl.from.y) * v.z > 6)
        onCommit(
          {
            ...g.piece,
            grainline: {
              from: { x: Math.round(gl.from.x * 10) / 10, y: Math.round(gl.from.y * 10) / 10 },
              to: { x: Math.round(gl.to.x * 10) / 10, y: Math.round(gl.to.y * 10) / 10 },
            },
          },
          `Set the grainline of ${g.piece.name}`,
        );
    }
    setDraft(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (sketch.doubleClick()) return;
    if (draw.doubleClick()) return;
    // Point tool shortcut: double-click a seam to add a point.
    if (!editable || tool !== 'point' || !selected) return;
    const n = nearOutline(selected, toMm(e));
    if (n.d * v.z > HIT) return;
    onCommit(withPath(selected, insertNode(n.path, n.seg, n.t)), `Add a point to ${selected.name}`);
    onNodes([n.seg + 1]);
  };

  // ── right-click menu (ADR-073) ──
  const [menu, setMenu] = useState<{ at: Pt; sections: MenuSection[] } | null>(null);
  /** A click to replay in the tool the menu switched to (the tool's first click). */
  const pending = useRef<{
    p: Pt;
    piece: PatternPiece | null;
    seam?: { pieceId: string; edge: string };
  } | null>(null);
  useEffect(() => {
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    if (job.seam) {
      setSeam(job.seam);
      return;
    }
    if (sketch.down(job.p, job.piece)) return;
    if (draw.down(job.p, job.piece)) return;
    if (match.down(job.p)) return;
    if (build.down(job.p)) return;
    marks.down(job.p);
    // The tools' own hooks are rebuilt for the new tool before this runs.
  }, [tool]);
  const startTool = (t: CadTool, p: Pt, piece: PatternPiece | null = null) => {
    if (t === tool) {
      if (!sketch.down(p, piece) && !draw.down(p, piece) && !match.down(p) && !build.down(p))
        marks.down(p);
      return;
    }
    pending.current = { p, piece };
    onTool(t);
  };
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const p = toMm(e);
    // The point pencil uses the right button to remove points / delete the shape (ADR-099).
    if (sketch.rightClick(p)) return;
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    const at = {
      x: Math.max(4, Math.min(e.clientX - r.left, r.width - 248)),
      y: Math.max(4, Math.min(e.clientY - r.top, r.height - 320)),
    };
    const target = e.target as Element;
    const sections: MenuSection[] = [];
    if (tool !== 'select')
      sections.push({
        items: [
          {
            label: 'Back to Arrow',
            icon: MousePointer2Icon,
            hint: 'Esc',
            onSelect: () => onTool('select'),
          },
        ],
      });
    // A point of the selected piece (point tools).
    const nodeEl = target.closest('[data-testid="path-node"]');
    if (nodeEl && selected && editable) {
      const i = Number(nodeEl.getAttribute('data-index'));
      const path = ensurePath(selected);
      sections.push({
        title: `Point ${i + 1} of ${selected.name}`,
        items: [
          {
            label: path[i]?.smooth ? 'Make it a corner' : 'Make it smooth',
            icon: SplineIcon,
            onSelect: () =>
              onCommit(
                withPath(selected, setSmooth(path, i, !path[i]?.smooth)),
                `Change a point of ${selected.name}`,
              ),
          },
          {
            label: 'Delete point',
            icon: CircleMinusIcon,
            disabled: path.length <= 3,
            onSelect: () =>
              onCommit(
                withPath(selected, deleteNodes(path, [i])),
                `Delete a point of ${selected.name}`,
              ),
          },
        ],
      });
      setMenu({ at, sections });
      return;
    }
    const seamHit = outlineAt(p);
    // Labels and dimensions sit outside the piece group: fall back to the outline under the cursor.
    const inside = [...shown].reverse().find((q) => {
      const o = offset(q);
      return pointInPolygon({ x: p.x - o.x, y: p.y - o.y }, q.outline);
    });
    const piece = pieceAt(target) ?? seamHit?.piece ?? inside ?? null;
    // A dart.
    if (piece && editable) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      const near = dartsOf(piece).find((d) => {
        const seg = (a: Pt, b: Pt) => {
          const ab = { x: b.x - a.x, y: b.y - a.y };
          const L2 = ab.x * ab.x + ab.y * ab.y || 1;
          const t = Math.min(
            1,
            Math.max(0, ((local.x - a.x) * ab.x + (local.y - a.y) * ab.y) / L2),
          );
          return Math.hypot(a.x + ab.x * t - local.x, a.y + ab.y * t - local.y) * v.z;
        };
        return Math.min(seg(d.legA, d.apex), seg(d.apex, d.legB)) <= 8;
      });
      if (near)
        sections.push({
          title: `${cap(near.label ?? 'dart')} of ${piece.name}`,
          items: [
            {
              label: 'Move, split, resize or remove…',
              icon: TriangleRightIcon,
              onSelect: () => startTool('dart', p),
            },
          ],
        });
    }
    if (seamHit?.edge && editable) {
      const pc = seamHit.piece;
      const edge = seamHit.edge;
      const lbl = (EDGE_LABELS[edge] ?? edge.replaceAll('_', ' ')).toLowerCase();
      onSelect(pc.pieceId);
      sections.push({
        title: `${cap(lbl)} of ${pc.name}`,
        items: [
          {
            label: 'Exact length and seam allowance…',
            icon: WaypointsIcon,
            onSelect: () => {
              if (tool === 'seam') setSeam({ pieceId: pc.pieceId, edge });
              else {
                pending.current = { p, piece: pc, seam: { pieceId: pc.pieceId, edge } };
                onTool('seam');
              }
            },
          },
          {
            label: 'Add a notch here',
            icon: TriangleIcon,
            onSelect: () =>
              onCommit(
                {
                  ...pc,
                  notches: [
                    ...pc.notches,
                    {
                      x: Math.round(seamHit.point.x * 10) / 10,
                      y: Math.round(seamHit.point.y * 10) / 10,
                    },
                  ],
                },
                `Add a notch to ${pc.name}`,
              ),
          },
          {
            label: 'Add a point here',
            icon: CirclePlusIcon,
            onSelect: () =>
              onCommit(
                withPath(pc, insertNode(seamHit.path, seamHit.seg, seamHit.t)),
                `Add a point to ${pc.name}`,
              ),
          },
          {
            label: 'Walk it along its partner seam',
            icon: FootprintsIcon,
            onSelect: () => startTool('walk', p),
          },
          {
            label: 'Add a dart here…',
            icon: TriangleRightIcon,
            onSelect: () => startTool('dart', p),
          },
          {
            label: 'Add fullness (flare or gathers)…',
            icon: WavesIcon,
            onSelect: () => startTool('fullness', p),
          },
          { label: 'Make a facing…', icon: LayersIcon, onSelect: () => startTool('facing', p) },
          {
            label: 'Ease it…',
            icon: ChevronsLeftRightEllipsisIcon,
            onSelect: () => startTool('ease', p),
          },
          {
            label: 'Topstitch or gather…',
            icon: RulerDimensionLineIcon,
            onSelect: () => startTool('stitch', p),
          },
          {
            label: 'Button stand or extension…',
            icon: PanelLeftOpenIcon,
            onSelect: () => startTool('extension', p),
          },
        ],
      });
    }
    if (piece) {
      onSelect(piece.pieceId);
      const part = library.infoOf(piece);
      const keep = (q: PatternPiece) => ({ ...q, canvas: piece.canvas ?? offset(piece) });
      const sym = !piece.foldLine && !!symmetryAxis(piece);
      const items: MenuSection['items'] = [];
      if (part && onStyle && editable)
        items.push({
          label: `${part.title} styles…`,
          icon: LibraryIcon,
          onSelect: () => openStyles(piece),
        });
      if (editable) {
        items.push(
          {
            label: 'Rotate 90° right',
            icon: RotateCwIcon,
            onSelect: () => onCommit(keep(rotatePiece(piece, 90)), `Rotate ${piece.name} +90°`),
          },
          {
            label: 'Rotate 90° left',
            icon: RotateCcwIcon,
            onSelect: () => onCommit(keep(rotatePiece(piece, -90)), `Rotate ${piece.name} −90°`),
          },
          {
            label: 'Flip',
            icon: FlipHorizontal2Icon,
            onSelect: () => onCommit(keep(mirrorPiece(piece, 'vertical')), `Flip ${piece.name}`),
          },
        );
        if (piece.foldLine)
          items.push({
            label: 'Unfold (whole piece)',
            icon: UnfoldHorizontalIcon,
            onSelect: () => {
              const n = unfoldPiece(piece);
              if (n) onCommit(keep(n), `Unfold ${piece.name}`);
            },
          });
        if (sym)
          items.push({
            label: 'Cut on the fold',
            icon: FoldHorizontalIcon,
            onSelect: () => {
              const n = foldPiece(piece);
              if (n) onCommit(keep(n), `Cut ${piece.name} on the fold`);
            },
          });
        if (centreLine(piece))
          items.push({
            label: 'Buttons…',
            icon: CircleDotIcon,
            onSelect: () => startTool('buttons', p),
          });
        items.push(
          {
            label: 'Pleat or tuck here…',
            icon: AlignJustifyIcon,
            onSelect: () => startTool('pleat', p),
          },
          {
            label: 'Pocket or label here…',
            icon: SquareDashedBottomIcon,
            onSelect: () => startTool('placement', p),
          },
          { label: 'Drill hole here…', icon: CrosshairIcon, onSelect: () => startTool('drill', p) },
          { label: 'Note here…', icon: StickyNoteIcon, onSelect: () => startTool('note', p) },
          { label: 'Cut it with a line', icon: ScissorsIcon, onSelect: () => onTool('cut') },
          {
            label: 'Join it to another piece…',
            icon: CombineIcon,
            onSelect: () => startTool('join', p, piece),
          },
          { label: 'Edit its points', icon: PenToolIcon, onSelect: () => onTool('point') },
        );
      }
      sections.push({ title: piece.name, items });
    }
    if (!piece && !seamHit)
      sections.push({
        title: 'Canvas',
        items: [
          {
            label: 'Fit everything on screen',
            icon: MaximizeIcon,
            hint: '0',
            onSelect: () => fit(),
          },
          ...(editable
            ? [{ label: 'Draw a new piece', icon: PenIcon, onSelect: () => onTool('pen') }]
            : []),
        ],
      });
    setMenu({ at, sections });
  };

  // ── keyboard ──
  const cancel = () => {
    if (gesture.current) {
      gesture.current = null;
      setDraft(null);
      setBox(null);
      return true;
    }
    if (spread || measure || seam || nodes.length) {
      setSpread(null);
      setMeasure(null);
      setSeam(null);
      onNodes([]);
      return true;
    }
    return false;
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.ctrlKey || e.metaKey) return; // undo/redo/save stay global
    const k = e.key.toLowerCase();
    if (library.isOpen && k === 'escape') {
      library.close();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (
      (sketch.busy && sketch.key(k)) ||
      (draw.busy && draw.key(k)) ||
      (match.busy && match.key(k)) ||
      (build.busy && build.key(k)) ||
      (marks.busy && marks.key(k))
    ) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (TOOL_BY_KEY[k] && !e.altKey) {
      const t = TOOL_BY_KEY[k]!;
      if (editable || !TOOLS[t].edits) onTool(t);
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (k === ' ') {
      setSpace(true);
      e.preventDefault();
      return;
    }
    if (k === 'escape') {
      // First Esc cancels what is in progress; the next returns to the select tool.
      if (!cancel() && tool !== 'select') onTool('select');
      e.stopPropagation();
      return;
    }
    if (k === 'enter' && spread) {
      commitSpread();
      e.stopPropagation();
      return;
    }
    if (k === '+' || k === '=') zoomAt(1.25);
    else if (k === '-') zoomAt(0.8);
    else if (k === '0') fit();
    else if (k === '1') zoomAt(settings.pxPerMm / v.z);
    else if (
      (k === 'delete' || k === 'backspace') &&
      editable &&
      selected &&
      tool === 'point' &&
      nodes.length
    ) {
      onCommit(
        withPath(selected, deleteNodes(ensurePath(selected), nodes)),
        `Delete ${nodes.length} point${nodes.length > 1 ? 's' : ''} of ${selected.name}`,
      );
      onNodes([]);
    } else if (
      k.startsWith('arrow') &&
      editable &&
      selected &&
      (tool === 'select' || (tool === 'point' && nodes.length))
    ) {
      const d = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0;
      const dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
      const now = Date.now();
      if (!nudgeGroup.current || now - nudgeGroup.current.at > 1200)
        nudgeGroup.current = { id: crypto.randomUUID(), at: now };
      nudgeGroup.current.at = now;
      if (tool === 'point')
        onCommit(
          withPath(selected, moveNodes(ensurePath(selected), nodes, dx, dy)),
          `Nudge points of ${selected.name}`,
          nudgeGroup.current.id,
        );
      else {
        const o = offset(selected);
        onCommit(
          { ...selected, canvas: { x: o.x + dx, y: o.y + dy } },
          `Move ${selected.name}`,
          nudgeGroup.current.id,
        );
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // ── render helpers ──
  const fs = 12 / v.z;
  const visible = { x0: v.x, y0: v.y, x1: v.x + size.w / v.z, y1: v.y + size.h / v.z };
  const gridLines = useMemo(() => {
    if (!settings.showGrid || !view)
      return [] as { x1: number; y1: number; x2: number; y2: number; major: boolean }[];
    const out: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = [];
    const s = step < 1 ? 1 : step;
    for (let x = Math.ceil(visible.x0 / s) * s; x <= visible.x1 && out.length < 600; x += s)
      out.push({
        x1: x,
        y1: visible.y0,
        x2: x,
        y2: visible.y1,
        major: Math.abs(x / major - Math.round(x / major)) < 1e-6,
      });
    for (let y = Math.ceil(visible.y0 / s) * s; y <= visible.y1 && out.length < 1200; y += s)
      out.push({
        x1: visible.x0,
        y1: y,
        x2: visible.x1,
        y2: y,
        major: Math.abs(y / major - Math.round(y / major)) < 1e-6,
      });
    return out;
  }, [settings.showGrid, view, step, major, visible.x0, visible.x1, visible.y0, visible.y1]);

  const spreadPreview = useMemo(() => {
    if (!spread || !spread.points.length) return null;
    const piece = pieces.find((p) => p.pieceId === spread.pieceId);
    return piece
      ? spreadAtLines(
          piece,
          spread.points.map((point) => ({ point, dir: spread.dir })),
          spread.amount,
        )
      : null;
  }, [spread, pieces]);

  const cursorLabel = cursor ? `X ${fmt(cursor.x, unit)}  Y ${fmt(cursor.y, unit)} ${unit}` : '';
  const zoomPct = Math.round((v.z / settings.pxPerMm) * 100);
  const showNodes = !!(selected && selectedPath && editable && POINT_TOOLS.has(tool));
  const seamPiece = seam ? (shown.find((p) => p.pieceId === seam.pieceId) ?? null) : null;
  const cursorClass =
    tool === 'pan' || space
      ? 'cursor-grab'
      : tool === 'select'
        ? 'cursor-default'
        : tool === 'rotate'
          ? 'cursor-alias'
          : 'cursor-crosshair';

  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => e.key === ' ' && setSpace(false)}
      className="relative h-full min-h-0 w-full overflow-hidden bg-white outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      data-testid="pattern-cad"
      data-zoom={zoomPct}
      data-tool={tool}
    >
      <Rulers v={v} size={size} unit={unit} cursor={cursor} />
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        viewBox={`${v.x} ${v.y} ${size.w / v.z} ${size.h / v.z}`}
        className={cn('absolute touch-none select-none', cursorClass)}
        style={{ left: RULER, top: RULER }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          setCursor(null);
          setHover(null);
          library.hoverAt(null, { x: 0, y: 0 });
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onWheel={(e) => zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, toMm(e))}
        role="img"
        aria-label="Pattern pieces (CAD)"
        data-testid="pattern-canvas"
      >
        {gridLines.map(({ major: isMajor, ...l }, i) => (
          <line
            key={i}
            {...l}
            stroke={isMajor ? '#d6dde8' : '#eef2f7'}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {fabric ? (
          <g pointerEvents="none" data-testid="fabric-band">
            <rect
              x={fabric.x}
              y={fabric.y}
              width={fabric.width}
              height={Math.max(fabric.length, 1)}
              fill="#fef9c3"
              fillOpacity={0.45}
              stroke="#ca8a04"
              strokeDasharray="10 6"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
            <text x={fabric.x + 8 * (1 / v.z)} y={fabric.y - 6 / v.z} fontSize={fs} fill="#a16207">
              Fabric {fmt(fabric.width, unit)} {unit} wide · used length {fmt(fabric.length, unit)}{' '}
              {unit}
            </text>
          </g>
        ) : null}
        {shown.map((p) => {
          const o = offset(p);
          const isSel = p.pieceId === selectedId || !!alsoSelected?.includes(p.pieceId);
          const show = spreadPreview && spreadPreview.pieceId === p.pieceId ? spreadPreview : p;
          return (
            <g
              key={p.pieceId}
              transform={`translate(${o.x} ${o.y})`}
              data-piece-id={p.pieceId}
              data-piece-name={p.name}
              data-testid="pattern-piece"
            >
              {showCopies
                ? pieceCopies(show).map((c) => (
                    <PieceCopyOutline key={c.kind} copy={c} k={1 / v.z} fs={fs} selected={isSel} />
                  ))
                : null}
              <PieceVector
                piece={show}
                selected={isSel}
                k={1 / v.z}
                unit={unit}
                showAllowance={settings.showAllowance}
                detailed={
                  !plain &&
                  (isSel ||
                    (settings.showDimensions &&
                      (!editable || pieceScreenPx(show, v.z) >= DETAIL_PX)))
                }
                compact={editable && !isSel && pieceScreenPx(show, v.z) < NAME_ONLY_PX}
                fs={fs}
                {...(pictures ? { pictures } : {})}
              />
              {badges?.get(p.pieceId)?.length ? (
                <PieceBadges
                  badges={badges.get(p.pieceId)!}
                  bounds={pieceBounds(show)}
                  k={1 / v.z}
                  strong={isSel}
                  onPoint={
                    onBadges && tool === 'select'
                      ? (what, at) => onBadges(p.pieceId, what, at)
                      : null
                  }
                />
              ) : null}
            </g>
          );
        })}
        {(() => {
          const hp = highlight ? shown.find((p) => p.pieceId === highlight.pieceId) : null;
          if (!hp || !highlight) return null;
          const o = offset(hp);
          return highlight.edge ? (
            <EdgeHighlight
              piece={hp}
              edge={highlight.edge}
              offset={o}
              color="#2563eb"
              width={4}
              testId="measure-highlight"
            />
          ) : highlight.point ? (
            <circle
              cx={highlight.point.x + o.x}
              cy={highlight.point.y + o.y}
              r={7 / v.z}
              fill="none"
              stroke="#2563eb"
              strokeWidth={2.5 / v.z}
              pointerEvents="none"
              data-testid="measure-highlight"
            />
          ) : null;
        })()}
        {/* Seam tool: highlight of the chosen / hovered seam. */}
        {seamPiece && seam ? (
          <EdgeHighlight
            piece={seamPiece}
            edge={seam.edge}
            offset={offset(seamPiece)}
            color="#ea580c"
            width={4}
            testId="seam-highlight"
          />
        ) : null}
        {hover && tool === 'seam' && hover.edge && hover.edge !== seam?.edge ? (
          <EdgeHighlight
            piece={shown.find((p) => p.pieceId === hover.pieceId)!}
            edge={hover.edge}
            offset={offset(shown.find((p) => p.pieceId === hover.pieceId)!)}
            color="#fb923c"
            width={2.5}
          />
        ) : null}
        {hover &&
        (tool === 'add-point' || tool === 'notch' || tool === 'convert' || tool === 'seam') ? (
          <circle
            cx={hover.point.x + offset(shown.find((p) => p.pieceId === hover.pieceId)!).x}
            cy={hover.point.y + offset(shown.find((p) => p.pieceId === hover.pieceId)!).y}
            r={5 / v.z}
            fill={tool === 'notch' ? '#0f172a' : '#fff'}
            stroke="#2563eb"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
            data-testid="outline-hover"
          />
        ) : null}
        {/* Points and handles of the selected piece (point tools only). */}
        {showNodes && selected && selectedPath ? (
          <g
            transform={`translate(${offset(selected).x} ${offset(selected).y})`}
            data-testid="node-layer"
          >
            {selectedPath.map((nd, i) => {
              const sel = nodes.includes(i);
              const r = (sel ? 5 : 4) / v.z;
              const showHandles =
                tool === 'point' &&
                (sel ||
                  nodes.includes((i + 1) % selectedPath.length) ||
                  nodes.includes((i - 1 + selectedPath.length) % selectedPath.length));
              const stroke = tool === 'delete-point' ? '#dc2626' : '#2563eb';
              return (
                <g key={i}>
                  {showHandles
                    ? (['in', 'out'] as const).map((w) =>
                        nd[w] ? (
                          <g key={w}>
                            <line
                              x1={nd.x}
                              y1={nd.y}
                              x2={nd[w]!.x}
                              y2={nd[w]!.y}
                              stroke="#64748b"
                              strokeWidth={1}
                              vectorEffect="non-scaling-stroke"
                            />
                            <circle
                              cx={nd[w]!.x}
                              cy={nd[w]!.y}
                              r={3.5 / v.z}
                              fill="#fff"
                              stroke="#2563eb"
                              strokeWidth={1.5}
                              vectorEffect="non-scaling-stroke"
                              className="cursor-pointer"
                              data-testid="curve-handle"
                              onPointerDown={(e) => onHandleDown(e, selected, i, w)}
                            />
                          </g>
                        ) : null,
                      )
                    : null}
                  {nd.smooth ? (
                    <circle
                      cx={nd.x}
                      cy={nd.y}
                      r={r}
                      fill={sel ? stroke : '#fff'}
                      stroke={stroke}
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      className={tool === 'point' ? 'cursor-move' : 'cursor-pointer'}
                      data-testid="path-node"
                      data-index={i}
                      onPointerDown={(e) => onNodeDown(e, selected, i)}
                    />
                  ) : (
                    <rect
                      x={nd.x - r}
                      y={nd.y - r}
                      width={r * 2}
                      height={r * 2}
                      fill={sel ? stroke : '#fff'}
                      stroke={stroke}
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      className={tool === 'point' ? 'cursor-move' : 'cursor-pointer'}
                      data-testid="path-node"
                      data-index={i}
                      onPointerDown={(e) => onNodeDown(e, selected, i)}
                    />
                  )}
                </g>
              );
            })}
          </g>
        ) : null}
        {/* Scale tool: bounding box with 8 handles. */}
        {scaleBox && selected && editable ? (
          <g
            transform={`translate(${offset(selected).x} ${offset(selected).y})`}
            data-testid="scale-box"
          >
            <rect
              x={scaleBox.x}
              y={scaleBox.y}
              width={scaleBox.width}
              height={scaleBox.height}
              fill="none"
              stroke="#7c3aed"
              strokeDasharray="5 4"
              strokeWidth={1.2}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
            {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as Handle[]).map((h) => {
              const q = handlePoint(scaleBox, h);
              const r = 5 / v.z;
              return (
                <rect
                  key={h}
                  x={q.x - r}
                  y={q.y - r}
                  width={r * 2}
                  height={r * 2}
                  fill="#fff"
                  stroke="#7c3aed"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  className={
                    h === 'n' || h === 's'
                      ? 'cursor-ns-resize'
                      : h === 'e' || h === 'w'
                        ? 'cursor-ew-resize'
                        : h === 'nw' || h === 'se'
                          ? 'cursor-nwse-resize'
                          : 'cursor-nesw-resize'
                  }
                  data-testid={`scale-handle-${h}`}
                  onPointerDown={(e) => onScaleHandleDown(e, h)}
                />
              );
            })}
            <text
              x={scaleBox.cx}
              y={scaleBox.y - 10 / v.z}
              fontSize={fs}
              textAnchor="middle"
              fill="#7c3aed"
              data-testid="scale-size"
            >
              {fmt(scaleBox.width, unit)} × {fmt(scaleBox.height, unit)} {unit}
            </text>
          </g>
        ) : null}
        {/* Rotate tool: centre mark and live angle. */}
        {tool === 'rotate' && selected ? (
          <g pointerEvents="none">
            <circle
              cx={pieceBounds(selected).cx + offset(selected).x}
              cy={pieceBounds(selected).cy + offset(selected).y}
              r={5 / v.z}
              fill="none"
              stroke="#7c3aed"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
            {draft && gesture.current?.kind === 'rotate' ? (
              <text
                x={pieceBounds(selected).cx + offset(selected).x + 10 / v.z}
                y={pieceBounds(selected).cy + offset(selected).y - 10 / v.z}
                fontSize={fs * 1.1}
                fill="#7c3aed"
                data-testid="rotate-angle"
              >
                {draft.notes[0]}°
              </text>
            ) : null}
          </g>
        ) : null}
        {box ? (
          <rect
            x={Math.min(box.start.x, box.end.x)}
            y={Math.min(box.start.y, box.end.y)}
            width={Math.abs(box.end.x - box.start.x)}
            height={Math.abs(box.end.y - box.start.y)}
            fill="#2563eb22"
            stroke="#2563eb"
            strokeDasharray="4 3"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
            data-testid="box-select"
          />
        ) : null}
        {spread ? (
          <SpreadLines
            spread={spread}
            offset={offset(pieces.find((p) => p.pieceId === spread.pieceId) ?? pieces[0]!)}
            visible={visible}
            k={1 / v.z}
            unit={unit}
          />
        ) : (tool === 'lengthen' || tool === 'widen') && cursor ? (
          <line
            x1={tool === 'lengthen' ? visible.x0 : cursor.x}
            y1={tool === 'lengthen' ? cursor.y : visible.y0}
            x2={tool === 'lengthen' ? visible.x1 : cursor.x}
            y2={tool === 'lengthen' ? cursor.y : visible.y1}
            stroke="#db2777"
            strokeDasharray="6 4"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        ) : null}
        {measure ? (
          <MeasureOverlay
            a={measure.a}
            b={measure.b ?? (cursor ? snap(cursor).p : null)}
            k={1 / v.z}
            unit={unit}
          />
        ) : null}
        {nested?.length ? (
          <g pointerEvents="none" data-testid="nested-sizes">
            {nested.flatMap((set) => {
              // Smaller sizes blue, larger red (further from the base: lighter).
              const d = set.index - set.baseIndex;
              const color =
                d < 0
                  ? `hsl(215 80% ${Math.min(75, 40 + -d * 8)}%)`
                  : `hsl(0 75% ${Math.min(75, 40 + d * 8)}%)`;
              return shown
                .filter((p) => set.outlines.has(p.pieceId))
                .map((p) => {
                  const o = offset(p);
                  return (
                    <polygon
                      key={`${set.size}-${p.pieceId}`}
                      transform={`translate(${o.x} ${o.y})`}
                      points={set.outlines
                        .get(p.pieceId)!
                        .map((q) => `${q.x},${q.y}`)
                        .join(' ')}
                      fill="none"
                      stroke={color}
                      strokeWidth={1}
                      vectorEffect="non-scaling-stroke"
                      data-size={set.size}
                    />
                  );
                });
            })}
          </g>
        ) : null}
        {library.svg}
        {draw.svg}
        {sketch.svg}
        {match.svg}
        {build.svg}
        {marks.svg}
        {mask.svg}
        {snapMark ? (
          <circle
            cx={snapMark.x}
            cy={snapMark.y}
            r={7 / v.z}
            fill="none"
            stroke="#db2777"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        ) : null}
      </svg>
      {/* Status line */}
      <div
        className="pointer-events-none absolute bottom-1 left-7 rounded bg-background/85 px-2 py-0.5 text-[11px] tabular-nums shadow-sm"
        data-testid="cad-status"
      >
        {TOOLS[tool].label} · {cursorLabel ? `${cursorLabel} · ` : ''}zoom {zoomPct}% · grid{' '}
        {fmt(step < 1 ? 1 : step, unit)} {unit}
        {measure?.b
          ? ` · distance ${fmt(Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y), unit)} ${unit}`
          : ''}
      </div>
      {spread ? (
        <FloatingBar testId="spread-bar">
          {spread.dir.x ? 'Lengthen' : 'Widen'} at {spread.points.length} line
          {spread.points.length > 1 ? 's' : ''} by
          <NumberInput
            label="Spread amount"
            mm={spread.amount}
            unit={unit}
            allowNegative
            onCommit={(mm) => setSpread({ ...spread, amount: mm })}
            onEnter={(mm) => commitSpread(mm ?? undefined)}
            testId="spread-amount"
          />
          {unit}
          <BarButton primary onClick={() => commitSpread()} testId="spread-apply">
            Apply
          </BarButton>
          <BarButton onClick={() => setSpread({ ...spread, points: spread.points.slice(0, -1) })}>
            Remove last line
          </BarButton>
          <BarButton onClick={() => setSpread(null)}>Cancel</BarButton>
        </FloatingBar>
      ) : null}
      {tool === 'scale' && base && editable ? (
        <ScaleBar
          piece={base}
          unit={unit}
          onCommit={(p, l) => commitLinked(p, l, linkedScale(base, p))}
        />
      ) : null}
      {tool === 'rotate' && base && editable ? (
        <RotateBar
          piece={base}
          onCommit={(p, l) => onCommit({ ...p, canvas: base.canvas ?? offset(base) }, l)}
        />
      ) : null}
      {seam && seamPiece && editable ? (
        <SeamBar
          piece={pieces.find((p) => p.pieceId === seam.pieceId) ?? seamPiece}
          edge={seam.edge}
          unit={unit}
          onCommit={(p, l) => {
            const fix = linked ? partnerSeamFix(p, seam.edge) : null;
            if (fix && onChangePieces)
              onChangePieces({ upsert: [p, fix], remove: [], label: `${l} (linked: ${fix.name})` });
            else onCommit(p, l);
          }}
          onClose={() => setSeam(null)}
        />
      ) : null}
      {nested?.length ? (
        <div
          className="pointer-events-none absolute right-2 bottom-8 z-10 flex flex-wrap gap-1.5 rounded-md border bg-background/90 px-2 py-1 text-[11px] shadow-sm"
          data-testid="nested-legend"
        >
          {nested.map((set) => {
            const d = set.index - set.baseIndex;
            return (
              <span key={set.size} className="flex items-center gap-1">
                <span
                  className="inline-block h-0.5 w-3"
                  style={{
                    background:
                      d < 0
                        ? `hsl(215 80% ${Math.min(75, 40 + -d * 8)}%)`
                        : `hsl(0 75% ${Math.min(75, 40 + d * 8)}%)`,
                  }}
                />
                {set.size}
              </span>
            );
          })}
        </div>
      ) : null}
      {library.panel}
      {menu ? (
        <ContextMenu at={menu.at} sections={menu.sections} onClose={() => setMenu(null)} />
      ) : null}
      {draw.panel}
      {sketch.panel}
      {match.panel}
      {build.panel}
      {marks.panel}
      {mask.panel}
      {overlay}
    </div>
  );
}

// ── tool bars ─────────────────────────────────────────────────────────────────

function FloatingBar({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="absolute top-2 left-1/2 z-10 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-md border bg-background px-2 py-1 text-[12px] shadow"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function BarButton({
  children,
  onClick,
  primary: _primary,
  testId,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  testId?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      className={cn('rounded px-2 py-0.5', ACTION_CLASS)}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

const toUnit = (mm: number, unit: Unit) => fmt(mm, unit);
const fromUnit = (v: number, unit: Unit) => (unit === 'mm' ? v : unit === 'in' ? v * 25.4 : v * 10);

/** A length typed in the current unit; commits on Enter / blur. */
function NumberInput({
  label,
  mm,
  unit,
  onCommit,
  onEnter,
  allowNegative,
  testId,
  width = 'w-20',
}: {
  label: string;
  mm: number;
  unit: Unit;
  onCommit: (mm: number) => void;
  /** Enter: called with the value just typed (null when nothing changed). */
  onEnter?: (mm: number | null) => void;
  allowNegative?: boolean;
  testId?: string;
  width?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = (): number | null => {
    if (text === null) return null;
    const val = Number(text.replace(',', '.'));
    setText(null);
    if (!Number.isFinite(val) || (!allowNegative && val <= 0)) return null;
    const mm = Math.round(fromUnit(val, unit) * 100) / 100;
    onCommit(mm);
    return mm;
  };
  return (
    <input
      className={cn('h-6 rounded border px-1 text-right tabular-nums', width)}
      aria-label={label}
      inputMode="decimal"
      value={text ?? toUnit(mm, unit)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const mm = commit();
          onEnter?.(mm);
        }
        if (e.key === 'Escape') setText(null);
      }}
      data-testid={testId}
    />
  );
}

/** Scale tool: exact width / height with an aspect lock and an anchor. */
function ScaleBar({
  piece,
  unit,
  onCommit,
}: {
  piece: PatternPiece;
  unit: Unit;
  onCommit: (piece: PatternPiece, label: string) => void;
}) {
  const b = pieceBounds(piece);
  const [lock, setLock] = useState(true);
  const [anchor, setAnchor] = useState<'top-left' | 'centre'>('top-left');
  const apply = (w: number, h: number) => {
    const sx = w / b.width;
    const sy = h / b.height;
    const a = anchor === 'centre' ? { x: b.cx, y: b.cy } : { x: b.x, y: b.y };
    onCommit(
      { ...scalePieceFrom(piece, sx, sy, a), ...(piece.canvas ? { canvas: piece.canvas } : {}) },
      `Scale ${piece.name} to ${fmt(w, unit)} × ${fmt(h, unit)} ${unit}`,
    );
  };
  return (
    <FloatingBar testId="scale-bar">
      Scale {piece.name}: W
      <NumberInput
        label="Scaled width"
        mm={b.width}
        unit={unit}
        onCommit={(w) => apply(w, lock ? (b.height * w) / b.width : b.height)}
        testId="scale-width"
      />
      H
      <NumberInput
        label="Scaled height"
        mm={b.height}
        unit={unit}
        onCommit={(h) => apply(lock ? (b.width * h) / b.height : b.width, h)}
        testId="scale-height"
      />
      {unit}
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={lock}
          onChange={(e) => setLock(e.target.checked)}
          data-testid="scale-lock"
        />
        keep proportions
      </label>
      <select
        className="h-6 rounded border px-1"
        aria-label="Scale from"
        value={anchor}
        onChange={(e) => setAnchor(e.target.value as 'top-left' | 'centre')}
      >
        <option value="top-left">from top-left</option>
        <option value="centre">from centre</option>
      </select>
    </FloatingBar>
  );
}

/** Rotate tool: exact angle, 90° turns and flips. */
function RotateBar({
  piece,
  onCommit,
}: {
  piece: PatternPiece;
  onCommit: (piece: PatternPiece, label: string) => void;
}) {
  const [text, setText] = useState('');
  const rotate = (deg: number) => {
    if (!Number.isFinite(deg) || Math.abs(deg) < 0.01) return;
    onCommit(rotatePiece(piece, deg), `Rotate ${piece.name} ${deg > 0 ? '+' : ''}${deg}°`);
  };
  return (
    <FloatingBar testId="rotate-bar">
      Rotate {piece.name}
      <input
        className="h-6 w-16 rounded border px-1 text-right"
        aria-label="Rotate by degrees"
        inputMode="decimal"
        placeholder="°"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            rotate(Number(text.replace(',', '.')));
            setText('');
          }
        }}
        data-testid="rotate-input"
      />
      °
      <BarButton onClick={() => rotate(-90)} testId="rotate-left-90">
        ⟲ 90°
      </BarButton>
      <BarButton onClick={() => rotate(90)} testId="rotate-right-90">
        ⟳ 90°
      </BarButton>
      <BarButton onClick={() => rotate(180)}>180°</BarButton>
    </FloatingBar>
  );
}

/** Seam tool: exact length (moving the end or start point) and the seam's allowance. */
function SeamBar({
  piece,
  edge,
  unit,
  onCommit,
  onClose,
}: {
  piece: PatternPiece;
  edge: string;
  unit: Unit;
  onCommit: (piece: PatternPiece, label: string) => void;
  onClose: () => void;
}) {
  const path = ensurePath(piece);
  const length = pathEdgeLength(path, edge);
  const [end, setEnd] = useState<'end' | 'start'>('end');
  const label = EDGE_LABELS[edge] ?? edge.replaceAll('_', ' ');
  const sa = piece.allowances?.[edge] ?? piece.seamAllowanceMm ?? 0;
  return (
    <FloatingBar testId="seam-bar">
      <span className="font-medium">{label}</span> of {piece.name}: length
      <NumberInput
        label="Seam length"
        mm={length}
        unit={unit}
        onCommit={(mm) =>
          onCommit(
            setEdgeLength(piece, edge, mm, end),
            `Set the ${label} of ${piece.name} to ${fmt(mm, unit)} ${unit}`,
          )
        }
        testId="seam-length"
      />
      {unit}
      <select
        className="h-6 rounded border px-1"
        aria-label="Point that moves"
        value={end}
        onChange={(e) => setEnd(e.target.value as 'end' | 'start')}
      >
        <option value="end">move the end</option>
        <option value="start">move the start</option>
      </select>
      · seam allowance
      <input
        className="h-6 w-14 rounded border px-1 text-right"
        aria-label="Seam allowance (mm)"
        type="number"
        min={0}
        max={100}
        defaultValue={sa}
        key={`${piece.pieceId}-${edge}-${sa}`}
        onKeyDown={(e) => e.stopPropagation()}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v) || v < 0 || v > 100 || v === sa) return;
          const rest = { ...(piece.allowances ?? {}) };
          if (v === (piece.seamAllowanceMm ?? 0)) delete rest[edge];
          else rest[edge] = v;
          onCommit(
            { ...piece, allowances: rest },
            `Seam allowance of the ${label} of ${piece.name}: ${v} mm`,
          );
        }}
        data-testid="seam-allowance"
      />
      mm
      <BarButton onClick={onClose}>Done</BarButton>
    </FloatingBar>
  );
}

/** One named seam drawn over the piece (seam tool). */
function EdgeHighlight({
  piece,
  edge,
  offset,
  color,
  width,
  testId,
}: {
  piece: PatternPiece;
  edge: string;
  offset: Pt;
  color: string;
  width: number;
  testId?: string;
}) {
  const e = piece.edges?.filter((x) => x.name === edge) ?? [];
  const n = piece.outline.length;
  const polys = e.map((ed) => {
    const pts = [piece.outline[ed.from]!];
    for (let i = ed.from, g = 0; i !== ed.to && g < n; g++) {
      i = (i + 1) % n;
      pts.push(piece.outline[i]!);
    }
    return pts;
  });
  return (
    <g transform={`translate(${offset.x} ${offset.y})`} pointerEvents="none" data-testid={testId}>
      {polys.map((pts, i) => (
        <polyline
          key={i}
          points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

function SpreadLines({
  spread,
  offset,
  visible,
  k,
  unit,
}: {
  spread: Spread;
  offset: Pt;
  visible: { x0: number; x1: number; y0: number; y1: number };
  k: number;
  unit: Unit;
}) {
  const horiz = !!spread.dir.x;
  const nrm = { x: -spread.dir.y, y: spread.dir.x };
  const each = spread.amount / Math.max(1, spread.points.length);
  return (
    <g pointerEvents="none" data-testid="spread-line">
      {spread.points.map((pt, i) => {
        const p = { x: pt.x + offset.x, y: pt.y + offset.y };
        const q = { x: p.x + nrm.x * each, y: p.y + nrm.y * each };
        return (
          <g key={i}>
            <line
              x1={horiz ? visible.x0 : p.x}
              y1={horiz ? p.y : visible.y0}
              x2={horiz ? visible.x1 : p.x}
              y2={horiz ? p.y : visible.y1}
              stroke="#db2777"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
            {Math.abs(each) > 0.05 ? (
              <text x={q.x + 6 * k} y={q.y - 6 * k} fontSize={12 * k} fill="#db2777">
                {each >= 0 ? '+' : ''}
                {fmt(each, unit)} {unit}
              </text>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

function MeasureOverlay({ a, b, k, unit }: { a: Pt; b: Pt | null; k: number; unit: Unit }) {
  if (!b) return <circle cx={a.x} cy={a.y} r={4 * k} fill="#db2777" />;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return (
    <g pointerEvents="none" data-testid="measure-overlay">
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke="#db2777"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={a.x} cy={a.y} r={3.5 * k} fill="#db2777" />
      <circle cx={b.x} cy={b.y} r={3.5 * k} fill="#db2777" />
      <rect
        x={(a.x + b.x) / 2 + 6 * k}
        y={(a.y + b.y) / 2 - 16 * k}
        width={150 * k}
        height={20 * k}
        rx={3 * k}
        fill="#fff"
        stroke="#db2777"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={(a.x + b.x) / 2 + 12 * k}
        y={(a.y + b.y) / 2 - 2 * k}
        fontSize={12 * k}
        fill="#0f172a"
        data-testid="measure-value"
      >
        {fmt(d, unit)} {unit} · Δx {fmt(Math.abs(b.x - a.x), unit)} · Δy{' '}
        {fmt(Math.abs(b.y - a.y), unit)}
      </text>
    </g>
  );
}

/** Top and left rulers in the current unit (ticks adapt to the zoom). */
function Rulers({
  v,
  size,
  unit,
  cursor,
}: {
  v: { z: number; x: number; y: number };
  size: { w: number; h: number };
  unit: Unit;
  cursor: Pt | null;
}) {
  const unitMm = unit === 'mm' ? 1 : unit === 'in' ? 25.4 : 10;
  const candidates =
    unit === 'in' ? [25.4 / 16, 25.4 / 8, 25.4 / 4, 25.4 / 2, 25.4, 50.8, 127, 254, 508] : STEPS;
  const minor = candidates.find((s) => s * v.z >= 6) ?? 1000;
  const labelEvery = candidates.find((s) => s * v.z >= 60) ?? 1000;
  const ticks = (from: number, to: number) => {
    const out: { mm: number; major: boolean }[] = [];
    for (let m = Math.ceil(from / minor) * minor; m <= to && out.length < 800; m += minor)
      out.push({ mm: m, major: Math.abs(m / labelEvery - Math.round(m / labelEvery)) < 1e-6 });
    return out;
  };
  const label = (mm: number) => {
    const val = mm / unitMm;
    return Math.abs(val) >= 100 || Number.isInteger(Math.round(val * 100) / 100)
      ? String(Math.round(val))
      : val.toFixed(1);
  };
  return (
    <>
      <div
        className="absolute top-0 left-0 z-10 border-r border-b bg-muted"
        style={{ width: RULER, height: RULER }}
      />
      <svg
        className="absolute top-0 border-b bg-muted/80 text-muted-foreground"
        style={{ left: RULER, width: size.w, height: RULER }}
        data-testid="ruler-top"
      >
        {ticks(v.x, v.x + size.w / v.z).map((t) => {
          const x = (t.mm - v.x) * v.z;
          return (
            <g key={t.mm}>
              <line
                x1={x}
                y1={t.major ? 6 : 15}
                x2={x}
                y2={RULER}
                stroke="currentColor"
                strokeWidth={1}
              />
              {t.major ? (
                <text x={x + 2} y={10} fontSize={9} fill="currentColor">
                  {label(t.mm)}
                </text>
              ) : null}
            </g>
          );
        })}
        {cursor ? (
          <line
            x1={(cursor.x - v.x) * v.z}
            y1={0}
            x2={(cursor.x - v.x) * v.z}
            y2={RULER}
            stroke="#db2777"
          />
        ) : null}
      </svg>
      <svg
        className="absolute left-0 border-r bg-muted/80 text-muted-foreground"
        style={{ top: RULER, width: RULER, height: size.h }}
        data-testid="ruler-left"
      >
        {ticks(v.y, v.y + size.h / v.z).map((t) => {
          const y = (t.mm - v.y) * v.z;
          return (
            <g key={t.mm}>
              <line
                x1={t.major ? 6 : 15}
                y1={y}
                x2={RULER}
                y2={y}
                stroke="currentColor"
                strokeWidth={1}
              />
              {t.major ? (
                <text
                  x={10}
                  y={y + 2}
                  fontSize={9}
                  fill="currentColor"
                  transform={`rotate(-90 10 ${y + 2})`}
                >
                  {label(t.mm)}
                </text>
              ) : null}
            </g>
          );
        })}
        {cursor ? (
          <line
            x1={0}
            y1={(cursor.y - v.y) * v.z}
            x2={RULER}
            y2={(cursor.y - v.y) * v.z}
            stroke="#db2777"
          />
        ) : null}
      </svg>
    </>
  );
}

/**
 * A piece's copy (owner request U3, ADR-116): the mirror image of a pair or the other half of a
 * fold piece, drawn dashed from the piece itself. Clicking it selects the piece (it sits in the
 * piece's group); to change one side only, split the pair.
 */
function PieceCopyOutline({
  copy,
  k,
  fs,
  selected,
}: {
  copy: ReturnType<typeof pieceCopies>[number];
  k: number;
  fs: number;
  selected: boolean;
}) {
  const b = pieceBounds(copy.piece);
  const points = copy.piece.outline.map((p) => `${p.x},${p.y}`).join(' ');
  // What was masked on the piece is on its other half or its mirror image too.
  const masks = (copy.piece.markings ?? []).filter((m) => isMask(m) && !m.oneSide);
  return (
    <g data-testid={`piece-copy-${copy.kind}`} aria-label={copy.label}>
      <polygon
        points={points}
        fill={copy.kind === 'fold' ? 'none' : selected ? '#dbeafe' : '#f1f5f9'}
        fillOpacity={0.6}
        stroke={selected ? '#2563eb' : '#64748b'}
        strokeWidth={1.2}
        strokeDasharray="8 5"
        vectorEffect="non-scaling-stroke"
      />
      {masks.map((m, i) =>
        m.points.length === 1 ? (
          <circle
            key={i}
            cx={m.points[0]!.x}
            cy={m.points[0]!.y}
            r={4}
            fill="none"
            stroke="#64748b"
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <polyline
            key={i}
            points={m.points.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="#64748b"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
        ),
      )}
      {copy.kind === 'mirror' ? (
        <text
          x={b.x + b.width / 2}
          y={b.y + b.height / 2}
          fontSize={fs}
          textAnchor="middle"
          fill="#475569"
          style={{ pointerEvents: 'none' }}
        >
          <tspan x={b.x + b.width / 2}>{copy.label.split(' · ')[0]}</tspan>
          <tspan x={b.x + b.width / 2} dy={fs * 1.3} fontSize={fs * 0.85}>
            mirror image · other side
          </tspan>
        </text>
      ) : (
        <text
          x={b.x + b.width - 8 * k}
          y={b.y + fs * 1.2}
          fontSize={fs * 0.85}
          textAnchor="end"
          fill="#475569"
          style={{ pointerEvents: 'none' }}
        >
          other half (cut on the fold)
        </text>
      )}
    </g>
  );
}
