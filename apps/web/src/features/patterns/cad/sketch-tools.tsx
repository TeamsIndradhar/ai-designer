'use client';

import {
  type Markup,
  type MarkupInput,
  markupSchema,
  newMarkupId,
  newTrimId,
  type PathNode,
  type PatternPiece,
  type Material,
  type Trim,
  TRIM_CATALOG,
  trimSchema,
} from '@ai-designer/garment-model';
import {
  areaEdit,
  areaEditOn,
  ensurePath,
  FIT_SHAPE_LABELS,
  type FitMode,
  fitPoints,
  flattenPath,
  pairInfo,
  partnersOf,
  pieceTrimDecor,
  pointInPolygon,
  seamPoints,
  splitPair,
  trimLine,
} from '@ai-designer/pattern-model';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { cn } from '@/lib/utils';

import { fmt, type Unit } from '../options';

import type { PieceChange } from './draw-tools';
import { SuggestionCard } from './draw-tools';
import { useSketch } from './sketch-store';
import type { CadTool } from './tools';

/**
 * Sketch & AI tools of the pattern editor (ADR-082): a pencil with a tip size, point-to-point
 * lines, curves through points, areas, notes and an eraser. Everything drawn is a mark on top of
 * the pattern — saved with the design, numbered, never changing a piece by itself. An area can be
 * removed or added right away (no AI); everything else waits for "Apply changes" in the Sketch
 * panel, where the AI turns the marks and the designer's words into new pieces.
 */

type Pt = { x: number; y: number };

export const SKETCH_TOOLS: ReadonlySet<CadTool> = new Set([
  'sketch',
  'sketch-points',
  'sketch-lines',
  'sketch-curve',
  'sketch-area',
  'sketch-text',
  'sketch-trim',
  'sketch-erase',
]);

/** Tools that drop points; their marks keep the points and can be edited (R6). */
export const POINT_TOOLS: ReadonlySet<CadTool> = new Set([
  'sketch-points',
  'sketch-lines',
  'sketch-curve',
]);
const FIT_OF: Record<string, FitMode> = {
  'sketch-points': 'fitted',
  'sketch-lines': 'lines',
  'sketch-curve': 'smooth',
};
/** How a mark's points are read (older marks: by kind). */
const fitOf = (m: Markup): FitMode => m.fit ?? (m.kind === 'lines' ? 'lines' : 'smooth');
/** The mark drawn again through (new) anchors. */
export function refit(m: Markup, anchors: readonly Pt[], patch: Partial<Markup> = {}): Markup {
  const next = { ...m, ...patch, anchors: anchors.map((p) => ({ x: r1(p.x), y: r1(p.y) })) };
  const mode = fitOf(next);
  const r = fitPoints(next.anchors, { closed: next.closed, mode, corners: next.corners ?? null });
  return {
    ...next,
    kind: mode === 'lines' ? 'lines' : 'curve',
    points: r.points.length ? r.points : next.anchors,
  };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Points of a smooth curve through the given points (Catmull-Rom, 10 per span). */
export function curveThrough(pts: readonly Pt[], closed: boolean): Pt[] {
  if (pts.length < 3) return [...pts];
  const n = pts.length;
  const at = (i: number) => (closed ? pts[(i + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!);
  const out: Pt[] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: r1(f(p0.x, p1.x, p2.x, p3.x)), y: r1(f(p0.y, p1.y, p2.y, p3.y)) });
    }
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}

/** Fewer points: drops points closer than `min` mm to the last kept one. */
function tidy(pts: readonly Pt[], min: number): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1]!, p) >= min) out.push(p);
  return out;
}

const pathD = (pts: readonly Pt[], closed: boolean) =>
  pts.length
    ? `${pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')}${closed ? ' Z' : ''}`
    : '';

const nodesD = (nodes: readonly PathNode[], o: Pt) => {
  if (!nodes.length) return '';
  const n = nodes.length;
  let d = `M${nodes[0]!.x + o.x} ${nodes[0]!.y + o.y}`;
  for (let i = 0; i < n; i++) {
    const a = nodes[i]!;
    const b = nodes[(i + 1) % n]!;
    d +=
      a.out || b.in
        ? ` C${(a.out ?? a).x + o.x} ${(a.out ?? a).y + o.y} ${(b.in ?? b).x + o.x} ${(b.in ?? b).y + o.y} ${b.x + o.x} ${b.y + o.y}`
        : ` L${b.x + o.x} ${b.y + o.y}`;
  }
  return `${d} Z`;
};

function distToPolyline(p: Pt, pts: readonly Pt[], closed: boolean): number {
  let best = Infinity;
  const n = pts.length;
  if (n === 1) return dist(p, pts[0]!);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.min(
      1,
      Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2),
    );
    best = Math.min(best, dist(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  }
  return best;
}

const INTENT_FILL: Record<string, string | null> = {
  remove: '#ef4444',
  add: '#22c55e',
};

interface SketchArgs {
  tool: CadTool;
  editable: boolean;
  pieces: readonly PatternPiece[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  unit: Unit;
  markups: readonly Markup[];
  onMarkups?: (next: Markup[], label: string, group?: string) => void;
  trims: readonly Trim[];
  onTrims?: (next: Trim[], label: string, group?: string) => void;
  /** The design's lace, ribbon and other trims a trim can be made of (ADR-133). */
  trimMaterials?: readonly Material[];
  onChangePieces?: (change: PieceChange, group?: string) => void;
}

/** A new pattern piece id (`pat_…`). */
const newPieceId = () => {
  let s = '';
  for (let i = 0; i < 12; i++)
    s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)];
  return `pat_${s}`;
};

/** Seams that usually get the same trim as one (ADR-086): same name, collar and cuff edges. */
const TRIM_EDGES = new Set(['hem', 'neck', 'outer', 'bottom', 'front_edge', 'cf', 'long']);

export function useSketchTools(a: SketchArgs) {
  const { tool, pieces, offset, zoom, unit, markups, trims } = a;
  const active = SKETCH_TOOLS.has(tool) && a.editable && !!a.onMarkups;
  const sk = useSketch();
  const stroke = useRef<Pt[] | null>(null);
  const [live, setLive] = useState<Pt[] | null>(null);
  const [pts, setPts] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  const [card, setCard] = useState<{ markId: string } | null>(null);
  const [cardNote, setCardNote] = useState<string | null>(null);
  const [text, setText] = useState<{ at: Pt; value: string } | null>(null);
  const [hoverEdge, setHoverEdge] = useState<{ pieceId: string; edge: string } | null>(null);
  // ADR-086: who an area change is for, and the same change on matching pieces.
  const [scope, setScope] = useState<'pair' | 'left' | 'right'>('pair');
  const [alsoOn, setAlsoOn] = useState<Set<string>>(() => new Set());
  // After a trim on a seam: the same trim on more seams.
  const [more, setMore] = useState<{ trimId: string; pick: Set<string> } | null>(null);
  const shift = useRef(false);
  const alt = useRef(false);
  // Point editing (R6): the mark and point picked, and a drag in progress (anchors, local mm).
  const [pick, setPick] = useState<{ markId: string; index: number | null } | null>(null);
  const [edit, setEdit] = useState<{
    markId: string;
    index: number;
    anchors: Pt[];
    moved: boolean;
  } | null>(null);
  // Point pencil mouse (ADR-099, swapped by the owner): a left click adds a point, a double left
  // click finishes; a right click removes the last point added, a double right-click deletes.
  const rightAt = useRef<{ t: number; p: Pt } | null>(null);
  const leftAt = useRef<{ t: number; p: Pt } | null>(null);
  const rightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The point last added to a finished shape (a left click removes it). */
  const lastAdded = useRef<{ markId: string; index: number } | null>(null);
  const latest = useRef<{ removeLast: () => void }>({ removeLast: () => {} });
  const cancelRight = () => {
    if (rightTimer.current) clearTimeout(rightTimer.current);
    rightTimer.current = null;
  };
  useEffect(() => cancelRight, []);
  /** Two clicks of the same button close in time and place. */
  const isDouble = (prev: { t: number; p: Pt } | null, now: number, p: Pt) =>
    !!prev && now - prev.t < 450 && dist(prev.p, p) < Math.max(2, 10 / zoom);
  const pencil = tool === 'sketch-points';
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteOpen = !!text;
  // Focus without scrolling the canvas (autoFocus scrolls it under the rulers).
  useEffect(() => {
    if (noteOpen) noteRef.current?.focus({ preventScroll: true });
  }, [noteOpen]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      shift.current = e.shiftKey;
      alt.current = e.altKey;
    };
    window.addEventListener('keydown', k);
    window.addEventListener('keyup', k);
    return () => {
      window.removeEventListener('keydown', k);
      window.removeEventListener('keyup', k);
    };
  }, []);

  const reset = () => {
    stroke.current = null;
    setLive(null);
    setPts([]);
    setHover(null);
    setText(null);
    setHoverEdge(null);
  };
  useEffect(() => {
    reset();
    setCard(null);
    setCardNote(null);
    setMore(null);
    setEdit(null);
    cancelRight();
    lastAdded.current = null;
    if (!POINT_TOOLS.has(tool)) setPick(null);
  }, [tool]);

  const outlines = useMemo(
    () =>
      pieces.map((p) => {
        const o = offset(p);
        const flat = flattenPath(ensurePath(p), p.edges).outline.map((q) => ({
          x: q.x + o.x,
          y: q.y + o.y,
        }));
        return { piece: p, o, flat };
      }),
    [pieces, offset],
  );

  /** Every seam of every piece, on the canvas (for the Trim tool). */
  const seams = useMemo(
    () =>
      outlines.flatMap((c) =>
        [...new Set((c.piece.edges ?? []).map((e) => e.name))].flatMap((edge) => {
          const sp = seamPoints(c.piece, edge);
          return sp && sp.points.length >= 2
            ? [
                {
                  piece: c.piece,
                  o: c.o,
                  edge,
                  local: sp.points,
                  canvas: sp.points.map((q) => ({ x: q.x + c.o.x, y: q.y + c.o.y })),
                },
              ]
            : [];
        }),
      ),
    [outlines],
  );
  const seamAt = (p: Pt) => {
    let best: (typeof seams)[number] | null = null;
    let bd = Math.max(4, 10 / zoom);
    for (const s of seams) {
      const d = distToPolyline(p, s.canvas, false);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  };

  /** The piece a mark belongs to: most of its points inside, else the nearest one. */
  const pieceFor = (canvas: readonly Pt[]) => {
    let best: { piece: PatternPiece; o: Pt; score: number } | null = null;
    for (const c of outlines) {
      const inside = canvas.filter((p) => pointInPolygon(p, c.flat)).length;
      const near = Math.min(...canvas.slice(0, 40).map((p) => distToPolyline(p, c.flat, true)));
      const score = inside > 0 ? inside * 1000 : near < 40 ? -near : -Infinity;
      if (score > -Infinity && (!best || score > best.score))
        best = { piece: c.piece, o: c.o, score };
    }
    return best;
  };

  /** Corner and notch snapping (and Shift for 45° steps from the last point). */
  const snapAt = (p: Pt): Pt => {
    let q = p;
    const last = pts[pts.length - 1];
    if (shift.current && last) {
      const ang =
        Math.round(Math.atan2(p.y - last.y, p.x - last.x) / (Math.PI / 4)) * (Math.PI / 4);
      const L = dist(p, last);
      q = { x: last.x + Math.cos(ang) * L, y: last.y + Math.sin(ang) * L };
    }
    if (!sk.snap) return q;
    const tol = 10 / zoom;
    let best: Pt | null = null;
    let bd = tol;
    for (const c of outlines) {
      // Corners where one seam ends and the next begins (not every point of a curve).
      const path = ensurePath(c.piece);
      const corners = path.filter(
        (n, i) => n.seg !== path[(i - 1 + path.length) % path.length]!.seg,
      );
      for (const n of corners) {
        const s = { x: n.x + c.o.x, y: n.y + c.o.y };
        const d = dist(s, q);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      for (const n of c.piece.notches) {
        const s = { x: n.x + c.o.x, y: n.y + c.o.y };
        const d = dist(s, q);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
    }
    if (pts.length >= 3 && dist(q, pts[0]!) < tol) return pts[0]!;
    return best ?? q;
  };

  const add = (
    m: Omit<MarkupInput, 'id' | 'pieceId' | 'points' | 'anchors'>,
    canvas: Pt[],
    label: string,
    anchorsCanvas?: Pt[],
  ) => {
    if (!a.onMarkups) return null;
    const owner = pieceFor(anchorsCanvas ?? canvas);
    const o = owner?.o ?? { x: 0, y: 0 };
    const local = (q: Pt) => ({ x: r1(q.x - o.x), y: r1(q.y - o.y) });
    const mark = markupSchema.parse({
      ...m,
      id: newMarkupId(),
      pieceId: owner?.piece.pieceId ?? null,
      points: canvas.map(local),
      ...(anchorsCanvas ? { anchors: anchorsCanvas.map(local) } : {}),
      widthMm: sk.widthMm,
      color: sk.color,
      createdAt: new Date().toISOString(),
    });
    a.onMarkups([...markups, mark], label);
    sk.set({ selected: mark.id });
    return mark;
  };

  const finishPoints = (closed: boolean) => {
    // A double click adds the last point twice.
    const clean = tidy(pts, 0.5);
    if (clean.length < 2) {
      reset();
      return;
    }
    const mode = FIT_OF[tool] ?? 'lines';
    const canvas = fitPoints(clean, { closed, mode }).points;
    const mark = add(
      {
        kind: mode === 'lines' ? 'lines' : 'curve',
        closed,
        intent: closed ? sk.areaIntent : 'change',
        fill: closed && sk.areaIntent === 'fill' ? sk.fill : null,
        fit: mode,
      },
      canvas,
      mode === 'fitted'
        ? 'Sketch with the point pencil'
        : mode === 'smooth'
          ? 'Sketch a curve'
          : 'Sketch lines',
      clean,
    );
    reset();
    lastAdded.current = null;
    if (mark) setPick(mode === 'fitted' ? { markId: mark.id, index: null } : null);
    if (mark && closed) openCard(mark);
  };

  const openCard = (mark: Markup) => {
    setCard({ markId: mark.id });
    setCardNote(null);
    setScope('pair');
    setAlsoOn(new Set());
  };

  const remove = (id: string, label: string, group?: string) => {
    a.onMarkups?.(
      markups.filter((m) => m.id !== id),
      label,
      group,
    );
    if (sk.selected === id) sk.set({ selected: null });
  };

  const trimCanvas = (t: Trim): Pt[] => {
    const c = outlines.find((x) => x.piece.pieceId === t.pieceId);
    if (!c) return [];
    return trimLine(c.piece, t).map((q) => ({ x: q.x + c.o.x, y: q.y + c.o.y }));
  };
  const trimAt = (p: Pt) =>
    [...trims].reverse().find((t) => {
      const c = trimCanvas(t);
      return c.length >= 2 && distToPolyline(p, c, t.closed) < Math.max(8 / zoom, t.widthMm);
    }) ?? null;
  /** A drawn mark (not a note) under the pointer, on a piece. */
  const markAt = (p: Pt) =>
    [...markups].reverse().find((m) => {
      if (m.kind === 'text' || !m.pieceId || m.points.length < 2) return false;
      const c = canvasOf(m);
      return c.length >= 2 && distToPolyline(p, c, m.closed) < Math.max(8 / zoom, m.widthMm);
    }) ?? null;

  /** Trim tool: a mark becomes the trim, else the seam under the pointer gets it. */
  const attachTrim = (p: Pt) => {
    if (!a.onTrims) return;
    const label = TRIM_CATALOG[sk.trimKind].label;
    const lib = sk.trimLibrary;
    const made = a.trimMaterials?.find((m) => m.id === sk.markMaterial.trim) ?? null;
    const base = {
      id: newTrimId(),
      kind: sk.trimKind,
      widthMm: sk.trimWidthMm,
      color: sk.trimColor,
      // From the trim library (ADR-084): the entry, its name, supplier and price.
      ...(lib
        ? {
            // A library trim is bought from its supplier.
            source: 'bought' as const,
            artifactRevisionId: lib.artifactRevisionId,
            name: lib.name,
            supplier: lib.supplier,
            article: lib.article,
            pricePerMetre: lib.pricePerMetre,
            currency: lib.currency,
          }
        : {}),
      // Made of one of the design's materials (ADR-133): its name and colour; its price counts.
      ...(made
        ? {
            source: 'bought' as const,
            materialId: made.id,
            name: made.name,
            ...(made.color ? { color: made.color } : {}),
          }
        : {}),
      createdAt: new Date().toISOString(),
    };
    const mark = markAt(p);
    if (mark?.pieceId) {
      const t = trimSchema.parse({
        ...base,
        pieceId: mark.pieceId,
        edge: null,
        points: mark.points.slice(0, 1500),
        closed: mark.closed,
      });
      const group = globalThis.crypto.randomUUID();
      a.onTrims([...trims, t], `${label} along a mark`, group);
      a.onMarkups?.(
        markups.filter((m) => m.id !== mark.id),
        `${label} along a mark`,
        group,
      );
      sk.set({ selectedTrim: t.id });
      return;
    }
    const s = seamAt(p);
    if (!s) return;
    const t = trimSchema.parse({
      ...base,
      pieceId: s.piece.pieceId,
      edge: s.edge,
      points: s.local.slice(0, 1500).map((q) => ({ x: r1(q.x), y: r1(q.y) })),
    });
    a.onTrims([...trims, t], `${label} on ${s.piece.name} ${s.edge.replace(/_/g, ' ')}`);
    sk.set({ selectedTrim: t.id });
    // Offer the same trim on the matching seams (the back hem after the front hem…).
    const partners = new Set(partnersOf(pieces, s.piece).map((p) => p.pieceId));
    setMore({
      trimId: t.id,
      pick: new Set(
        seams
          .filter((x) => partners.has(x.piece.pieceId) && x.edge === s.edge)
          .map((x) => `${x.piece.pieceId}|${x.edge}`),
      ),
    });
  };

  /** Seams the "same trim" card offers for a trim. */
  const moreSeams = (t: Trim) =>
    seams.filter(
      (x) =>
        !(x.piece.pieceId === t.pieceId && x.edge === t.edge) &&
        (x.edge === t.edge || TRIM_EDGES.has(x.edge)) &&
        !trims.some((y) => y.pieceId === x.piece.pieceId && y.edge === x.edge && y.kind === t.kind),
    );
  const addMore = () => {
    const t = more ? trims.find((x) => x.id === more.trimId) : null;
    if (!t || !more || !a.onTrims) return setMore(null);
    const add = moreSeams(t)
      .filter((x) => more.pick.has(`${x.piece.pieceId}|${x.edge}`))
      .map((x) =>
        trimSchema.parse({
          ...t,
          id: newTrimId(),
          pieceId: x.piece.pieceId,
          edge: x.edge,
          points: x.local.slice(0, 1500).map((q) => ({ x: r1(q.x), y: r1(q.y) })),
        }),
      );
    if (add.length)
      a.onTrims(
        [...trims, ...add],
        `${TRIM_CATALOG[t.kind].label} on ${add.length} more seam${add.length > 1 ? 's' : ''}`,
      );
    setMore(null);
  };

  const canvasOf = (m: Markup): Pt[] => {
    const c = m.pieceId ? outlines.find((x) => x.piece.pieceId === m.pieceId) : null;
    if (m.pieceId && !c) return [];
    const o = c?.o ?? { x: 0, y: 0 };
    return m.points.map((p) => ({ x: p.x + o.x, y: p.y + o.y }));
  };

  // ── point editing (R6) ──
  const editable = (m: Markup) => !!m.anchors?.length && (m.kind === 'lines' || m.kind === 'curve');
  const originOf = (m: Markup): Pt =>
    (m.pieceId ? outlines.find((x) => x.piece.pieceId === m.pieceId)?.o : null) ?? { x: 0, y: 0 };
  const anchorsOf = (m: Markup): Pt[] =>
    edit?.markId === m.id ? edit.anchors : [...(m.anchors ?? [])];
  const anchorAt = (p: Pt) => {
    const tol = Math.max(1.5, 9 / zoom);
    const order = [...markups].reverse().filter(editable);
    // The picked mark first.
    order.sort((x, y) => Number(y.id === pick?.markId) - Number(x.id === pick?.markId));
    for (const m of order) {
      const o = originOf(m);
      const an = anchorsOf(m);
      let best = -1;
      let bd = tol;
      an.forEach((q, i) => {
        const d = dist(p, { x: q.x + o.x, y: q.y + o.y });
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0) return { mark: m, index: best };
    }
    return null;
  };
  /** The editable mark whose line passes near p, and where a new point goes. */
  const segmentAt = (p: Pt) => {
    const tol = Math.max(2, 9 / zoom);
    for (const m of [...markups].reverse().filter(editable)) {
      const c = canvasOf(m);
      if (c.length < 2 || distToPolyline(p, c, m.closed) > Math.max(tol, m.widthMm)) continue;
      const o = originOf(m);
      const an = anchorsOf(m).map((q) => ({ x: q.x + o.x, y: q.y + o.y }));
      let at = 0;
      let bd = Infinity;
      for (let i = 0; i < (m.closed ? an.length : an.length - 1); i++) {
        const d = distToPolyline(p, [an[i]!, an[(i + 1) % an.length]!], false);
        if (d < bd) {
          bd = d;
          at = i + 1;
        }
      }
      return { mark: m, at, local: { x: p.x - o.x, y: p.y - o.y } };
    }
    return null;
  };
  const markNo = (m: Markup) => markups.findIndex((x) => x.id === m.id) + 1;
  const commitMark = (next: Markup, label: string) =>
    a.onMarkups?.(
      markups.map((m) => (m.id === next.id ? markupSchema.parse(next) : m)),
      label,
    );

  const down = (p: Pt, _piece: PatternPiece | null): boolean => {
    if (!active) return false;
    setCard(null);
    if (POINT_TOOLS.has(tool) && !pts.length) {
      const hit = anchorAt(p);
      if (hit) {
        const m = hit.mark;
        const an = m.anchors!;
        if (alt.current) {
          // Alt-click removes the point (a line keeps at least two).
          if (an.length > 2)
            commitMark(
              refit(
                m,
                an.filter((_, i) => i !== hit.index),
                m.corners
                  ? {
                      corners: m.corners
                        .filter((i) => i !== hit.index)
                        .map((i) => (i > hit.index ? i - 1 : i)),
                    }
                  : {},
              ),
              `Remove point ${hit.index + 1} of mark ${markNo(m)}`,
            );
          setPick({ markId: m.id, index: null });
          return true;
        }
        setPick({ markId: m.id, index: hit.index });
        setEdit({ markId: m.id, index: hit.index, anchors: [...an], moved: false });
        sk.set({ selected: m.id });
        leftAt.current = null;
        return true;
      }
      if (!pencil) setPick(null);
    }
    if (pencil) {
      // A right click in between: the next one is never the second of a double.
      rightAt.current = null;
      cancelRight();
      const now = performance.now();
      const dbl = isDouble(leftAt.current, now, p);
      leftAt.current = dbl ? null : { t: now, p };
      if (pts.length) {
        // A double click finishes (its first click already dropped the last point).
        if (dbl) {
          finishPoints(false);
          return true;
        }
        const q = snapAt(p);
        if (pts.length >= 3 && q === pts[0]) {
          finishPoints(true);
          return true;
        }
        setPts([...pts, q]);
        return true;
      }
      if (dbl) return true;
      const seg = segmentAt(p);
      // On the line of the picked shape: a new point there.
      if (seg && seg.mark.id === pick?.markId) {
        const an = anchorsOf(seg.mark);
        an.splice(seg.at, 0, seg.local);
        commitMark(
          refit(
            seg.mark,
            an,
            seg.mark.corners
              ? { corners: seg.mark.corners.map((i) => (i >= seg.at ? i + 1 : i)) }
              : {},
          ),
          `Add a point to mark ${markNo(seg.mark)}`,
        );
        lastAdded.current = { markId: seg.mark.id, index: seg.at };
        setPick({ markId: seg.mark.id, index: seg.at });
        leftAt.current = null;
        return true;
      }
      // On another shape: pick it for editing.
      if (seg) {
        setPick({ markId: seg.mark.id, index: null });
        sk.set({ selected: seg.mark.id });
        lastAdded.current = null;
        leftAt.current = null;
        return true;
      }
      // Anywhere else: the first point of a new shape.
      setPick(null);
      lastAdded.current = null;
      setPts([snapAt(p)]);
      return true;
    }
    if (tool === 'sketch' || tool === 'sketch-area') {
      stroke.current = [p];
      setLive([p]);
      return true;
    }
    if (POINT_TOOLS.has(tool)) {
      const q = snapAt(p);
      if (pts.length >= 3 && q === pts[0]) {
        finishPoints(true);
        return true;
      }
      setPts([...pts, q]);
      return true;
    }
    if (tool === 'sketch-text') {
      setText({ at: p, value: '' });
      return true;
    }
    if (tool === 'sketch-trim') {
      attachTrim(p);
      return true;
    }
    if (tool === 'sketch-erase') {
      const tol = 8 / zoom;
      const hit = [...markups].reverse().find((m) => {
        const c = canvasOf(m);
        if (!c.length) return false;
        if (m.closed && c.length >= 3 && pointInPolygon(p, c)) return true;
        return distToPolyline(p, c, m.closed) < Math.max(tol, m.widthMm);
      });
      if (hit) {
        remove(hit.id, 'Erase a mark');
        return true;
      }
      const t = trimAt(p);
      if (t && a.onTrims) {
        a.onTrims(
          trims.filter((x) => x.id !== t.id),
          `Remove ${TRIM_CATALOG[t.kind].label.toLowerCase()}`,
        );
        if (sk.selectedTrim === t.id) sk.set({ selectedTrim: null });
      }
      return true;
    }
    return false;
  };

  /** Right click (point pencil): the last point dropped, or the last added to the picked shape. */
  const removeLast = () => {
    if (pts.length) {
      setPts(pts.slice(0, -1));
      return;
    }
    const m = pick ? markups.find((x) => x.id === pick.markId) : null;
    if (!m || !editable(m)) return;
    const an = m.anchors!;
    if (an.length <= 2) {
      toast.info('A shape keeps at least two points — double right-click it to delete it.');
      return;
    }
    const la = lastAdded.current;
    const i = la && la.markId === m.id && la.index < an.length ? la.index : an.length - 1;
    commitMark(
      refit(
        m,
        an.filter((_, k) => k !== i),
        m.corners
          ? { corners: m.corners.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k)) }
          : {},
      ),
      `Remove point ${i + 1} of mark ${markNo(m)}`,
    );
    lastAdded.current = null;
    setPick({ markId: m.id, index: null });
  };
  latest.current.removeLast = removeLast;

  /** Double right-click (point pencil): clear the points being dropped, or delete the shape. */
  const deleteShape = (p: Pt) => {
    if (pts.length) {
      reset();
      return;
    }
    // The shape under the pointer (else the picked one) — Ctrl+Z brings it back.
    const under = anchorAt(p)?.mark ?? segmentAt(p)?.mark ?? null;
    const target = under ?? (pick ? markups.find((x) => x.id === pick.markId) : null);
    if (!target) return;
    remove(target.id, `Delete mark ${markNo(target)}`);
    setPick(null);
    setEdit(null);
    lastAdded.current = null;
  };

  /** Right click (point pencil): remove the last point; twice quickly deletes the shape. */
  const rightClick = (p: Pt): boolean => {
    if (!active || !pencil) return false;
    // A left click in between: the next one is never the second of a double.
    leftAt.current = null;
    setCard(null);
    const now = performance.now();
    const dbl = isDouble(rightAt.current, now, p);
    rightAt.current = dbl ? null : { t: now, p };
    cancelRight();
    if (dbl) {
      deleteShape(p);
      return true;
    }
    // Waits a moment so a double right-click deletes instead of removing a point first.
    rightTimer.current = setTimeout(() => {
      rightTimer.current = null;
      latest.current.removeLast();
    }, 300);
    return true;
  };

  const move = (p: Pt, buttons: number): boolean => {
    if (!active) return false;
    if (edit && buttons & 1) {
      const m = markups.find((x) => x.id === edit.markId);
      if (!m) return true;
      const o = originOf(m);
      const anchors = [...edit.anchors];
      anchors[edit.index] = { x: p.x - o.x, y: p.y - o.y };
      setEdit({ ...edit, anchors, moved: true });
      return true;
    }
    if (tool === 'sketch-trim') {
      const m = markAt(p);
      const s = m ? null : seamAt(p);
      const next = s ? { pieceId: s.piece.pieceId, edge: s.edge } : null;
      if (next?.pieceId !== hoverEdge?.pieceId || next?.edge !== hoverEdge?.edge)
        setHoverEdge(next);
      return false;
    }
    if (stroke.current && buttons & 1) {
      const last = stroke.current[stroke.current.length - 1]!;
      if (dist(last, p) >= 0.6 / Math.max(0.05, zoom)) {
        stroke.current.push(p);
        setLive([...stroke.current]);
      }
      return true;
    }
    if (POINT_TOOLS.has(tool) && pts.length) {
      setHover(snapAt(p));
      return false;
    }
    return false;
  };

  const up = (): boolean => {
    if (active && edit) {
      const m = markups.find((x) => x.id === edit.markId);
      // One undo step per drag.
      if (m && edit.moved)
        commitMark(refit(m, edit.anchors), `Move point ${edit.index + 1} of mark ${markNo(m)}`);
      setEdit(null);
      return true;
    }
    if (!active || !stroke.current) return false;
    const raw = tidy(stroke.current, 0.8 / Math.max(0.05, zoom));
    stroke.current = null;
    setLive(null);
    if (raw.length < 2) return true;
    if (tool === 'sketch-area') {
      if (raw.length < 3) return true;
      const mark = add(
        {
          kind: 'area',
          closed: true,
          intent: sk.areaIntent,
          fill: sk.areaIntent === 'fill' ? sk.fill : null,
        },
        raw,
        'Select an area',
      );
      if (mark) openCard(mark);
      return true;
    }
    const closed = raw.length >= 8 && dist(raw[0]!, raw[raw.length - 1]!) < Math.max(6, 12 / zoom);
    add({ kind: 'freehand', closed, intent: 'change' }, raw, 'Sketch on the pattern');
    return true;
  };

  const doubleClick = (): boolean => {
    // The point pencil tells double clicks apart itself (see `down`).
    if (active && pencil) return true;
    if (!active || !POINT_TOOLS.has(tool) || !pts.length) return false;
    // A double click on the line of an editable mark adds a point there (R6).
    if (tidy(pts, Math.max(1, 4 / zoom)).length <= 1) {
      const seg = segmentAt(pts[0]!);
      if (seg) {
        reset();
        const an = anchorsOf(seg.mark);
        an.splice(seg.at, 0, seg.local);
        commitMark(
          refit(
            seg.mark,
            an,
            seg.mark.corners
              ? { corners: seg.mark.corners.map((i) => (i >= seg.at ? i + 1 : i)) }
              : {},
          ),
          `Add a point to mark ${markNo(seg.mark)}`,
        );
        setPick({ markId: seg.mark.id, index: seg.at });
        return true;
      }
    }
    // The double click's second click added a point at the same place.
    finishPoints(false);
    return true;
  };

  const key = (k: string): boolean => {
    if (!active) return false;
    if (k === 'escape') {
      reset();
      setCard(null);
      setPick(null);
      setEdit(null);
      return true;
    }
    if (k === 'enter' && pts.length) {
      finishPoints(false);
      return true;
    }
    if (k === 'backspace' && pts.length) {
      setPts(pts.slice(0, -1));
      return true;
    }
    return false;
  };

  const saveText = () => {
    if (!text) return;
    const value = text.value.trim();
    if (value) add({ kind: 'text', intent: 'note', text: value }, [text.at], 'Add a note');
    setText(null);
  };

  // ── drawing ──
  const px = 1 / Math.max(0.05, zoom);
  const marksSvg = markups.map((m, i) => {
    const c = canvasOf(edit?.markId === m.id ? refit(m, edit.anchors) : m);
    if (!c.length) return null;
    const sel = sk.selected === m.id;
    const at = c[0]!;
    const badge = (
      <g key={`b${m.id}`} pointerEvents="none">
        <circle
          cx={at.x}
          cy={at.y}
          r={7 * px}
          fill={m.color}
          stroke="#fff"
          strokeWidth={1.2 * px}
        />
        <text
          x={at.x}
          y={at.y}
          fontSize={8 * px}
          fill="#fff"
          textAnchor="middle"
          dominantBaseline="central"
          fontWeight="bold"
        >
          {i + 1}
        </text>
      </g>
    );
    if (m.kind === 'text')
      return (
        <g key={m.id} data-testid="sketch-mark" data-kind="text" data-mark-id={m.id}>
          {sel ? (
            <circle
              cx={at.x}
              cy={at.y}
              r={11 * px}
              fill="none"
              stroke="#7c3aed"
              strokeWidth={2 * px}
            />
          ) : null}
          {badge}
          <text
            x={at.x + 10 * px}
            y={at.y + 3 * px}
            fontSize={10 * px}
            fill={m.color}
            pointerEvents="none"
          >
            {m.text.length > 48 ? `${m.text.slice(0, 47)}…` : m.text}
          </text>
        </g>
      );
    const fill = m.closed ? (m.fill ?? INTENT_FILL[m.intent] ?? null) : null;
    return (
      <g
        key={m.id}
        data-testid="sketch-mark"
        data-kind={m.kind}
        data-intent={m.intent}
        data-mark-id={m.id}
        pointerEvents="none"
      >
        {sel ? (
          <path
            d={pathD(c, m.closed)}
            fill="none"
            stroke="#7c3aed"
            strokeOpacity={0.35}
            strokeWidth={Math.max(m.widthMm, 1.5 * px) + 6 * px}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        <path
          d={pathD(c, m.closed)}
          fill={fill ?? 'none'}
          fillOpacity={m.intent === 'fill' ? 0.55 : 0.18}
          stroke={m.color}
          strokeWidth={Math.max(m.widthMm, 1.2 * px)}
          strokeDasharray={
            m.intent === 'remove' || m.intent === 'add' ? `${6 * px} ${4 * px}` : undefined
          }
          strokeLinejoin="round"
          strokeLinecap="round"
          data-fill={fill ?? ''}
        />
        {badge}
      </g>
    );
  });

  // Trims (ADR-083): drawn at their real width on their pieces, always.
  const trimDrawings = useMemo(
    () =>
      trims.flatMap((t) => {
        const c = outlines.find((x) => x.piece.pieceId === t.pieceId);
        return c ? [{ t, o: c.o, prims: pieceTrimDecor(c.piece, t) }] : [];
      }),
    [trims, outlines],
  );
  const trimsSvg = trimDrawings.map(({ t, o, prims }) => (
    <g
      key={t.id}
      transform={`translate(${o.x} ${o.y})`}
      pointerEvents="none"
      data-testid="sketch-trim"
      data-kind={t.kind}
      data-trim-id={t.id}
    >
      {sk.selectedTrim === t.id ? (
        <path
          d={pathD(
            trimLine(
              pieces.find((p) => p.pieceId === t.pieceId),
              t,
            ),
            t.closed,
          )}
          fill="none"
          stroke="#7c3aed"
          strokeOpacity={0.35}
          strokeWidth={t.widthMm + 8 * px}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}
      {prims.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.fill ?? 'none'}
          stroke={p.stroke ?? 'none'}
          strokeWidth={p.w}
          strokeDasharray={p.dash}
          opacity={p.opacity}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </g>
  ));
  const hoverSeam =
    active && tool === 'sketch-trim' && hoverEdge
      ? seams.find((x) => x.piece.pieceId === hoverEdge.pieceId && x.edge === hoverEdge.edge)
      : null;

  const previewSvg = sk.preview?.map((pv) => {
    const c = outlines.find((x) => x.piece.pieceId === pv.pieceId);
    if (!c) return null;
    return (
      <path
        key={`pv${pv.pieceId}`}
        d={nodesD(pv.path, c.o)}
        fill="#22c55e"
        fillOpacity={0.08}
        stroke="#16a34a"
        strokeWidth={2 * px}
        strokeDasharray={`${8 * px} ${4 * px}`}
        pointerEvents="none"
        data-testid="sketch-preview"
      />
    );
  });

  const livePts = pencil
    ? []
    : tool === 'sketch-curve' && pts.length
      ? fitPoints(hover ? [...pts, hover] : pts, { mode: FIT_OF[tool] }).points
      : hover
        ? [...pts, hover]
        : pts;
  const segLen = pts.length && hover ? dist(pts[pts.length - 1]!, hover) : 0;
  const total = livePts.reduce((s, p, i) => (i ? s + dist(livePts[i - 1]!, p) : 0), 0);
  const liveSvg = (
    <g pointerEvents="none">
      {live ? (
        <path
          d={pathD(live, tool === 'sketch-area')}
          fill={tool === 'sketch-area' ? (sk.areaIntent === 'fill' ? sk.fill : '#7c3aed') : 'none'}
          fillOpacity={0.12}
          stroke={sk.color}
          strokeWidth={Math.max(sk.widthMm, 1.2 * px)}
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray={tool === 'sketch-area' ? `${5 * px} ${3 * px}` : undefined}
          data-testid="sketch-live"
        />
      ) : null}
      {pts.length ? (
        <>
          {pencil ? null : (
            <path
              d={pathD(livePts, false)}
              fill="none"
              stroke={sk.color}
              strokeWidth={Math.max(sk.widthMm, 1.2 * px)}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {pts.map((p, i) => (
            <g key={i} data-testid={pencil ? 'pencil-point' : undefined}>
              <circle
                cx={p.x}
                cy={p.y}
                r={(i === 0 && pts.length >= 3 ? 5 : pencil ? 3.5 : 3) * px}
                fill={i === 0 ? '#fff' : sk.color}
                stroke={sk.color}
                strokeWidth={1.2 * px}
              />
              {pencil ? (
                <text
                  x={p.x + 6 * px}
                  y={p.y - 6 * px}
                  fontSize={10 * px}
                  fontWeight="bold"
                  fill={sk.color}
                  data-testid="point-number"
                >
                  {i + 1}
                </text>
              ) : null}
            </g>
          ))}
          {hover && pencil ? (
            <g opacity={0.6}>
              <circle
                cx={hover.x}
                cy={hover.y}
                r={3.5 * px}
                fill="none"
                stroke={sk.color}
                strokeWidth={1 * px}
                strokeDasharray={`${2 * px} ${2 * px}`}
              />
              <text
                x={hover.x + 8 * px}
                y={hover.y - 8 * px}
                fontSize={10 * px}
                fill="#111"
                data-testid="pencil-next"
              >
                Point {pts.length + 1} · click to add · double-click to finish
              </text>
            </g>
          ) : hover ? (
            <text
              x={hover.x + 8 * px}
              y={hover.y - 8 * px}
              fontSize={10 * px}
              fill="#111"
              data-testid="sketch-length"
            >
              {fmt(segLen, unit)} {unit} · total {fmt(total, unit)} {unit}
            </text>
          ) : null}
        </>
      ) : null}
    </g>
  );

  // Points of the editable marks (R6): drag them, Alt-click to remove; the picked mark is numbered.
  const handlesSvg = (
    <g data-testid="mark-anchors">
      {markups.filter(editable).map((m) => {
        const o = originOf(m);
        const picked = pick?.markId === m.id;
        const fitted = fitOf(m) === 'fitted';
        const corners = new Set(
          fitted
            ? fitPoints(anchorsOf(m), { closed: m.closed, corners: m.corners ?? null }).corners
            : [],
        );
        return anchorsOf(m).map((q, i) => {
          const x = q.x + o.x;
          const y = q.y + o.y;
          const r = (picked ? 4.5 : 3.2) * px;
          const sel = picked && pick?.index === i;
          return (
            <g
              key={`${m.id}-${i}`}
              data-testid="mark-anchor"
              data-mark-id={m.id}
              data-index={i}
              data-corner={corners.has(i) ? 'true' : 'false'}
              pointerEvents="none"
            >
              {corners.has(i) ? (
                <rect
                  x={x - r}
                  y={y - r}
                  width={2 * r}
                  height={2 * r}
                  fill={sel ? '#7c3aed' : '#fff'}
                  stroke="#7c3aed"
                  strokeWidth={1.2 * px}
                />
              ) : (
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={sel ? '#7c3aed' : '#fff'}
                  stroke="#7c3aed"
                  strokeWidth={1.2 * px}
                />
              )}
              {picked ? (
                <text
                  x={x + 7 * px}
                  y={y - 7 * px}
                  fontSize={9 * px}
                  fontWeight="bold"
                  fill="#7c3aed"
                >
                  {i + 1}
                </text>
              ) : null}
            </g>
          );
        });
      })}
    </g>
  );

  const svg: ReactNode = (
    <g data-testid="sketch-layer">
      {trimsSvg}
      {hoverSeam ? (
        <path
          d={pathD(hoverSeam.canvas, false)}
          fill="none"
          stroke="#7c3aed"
          strokeOpacity={0.6}
          strokeWidth={Math.max(sk.trimWidthMm, 4 * px)}
          strokeLinecap="round"
          pointerEvents="none"
          data-testid="sketch-trim-hover"
        />
      ) : null}
      {marksSvg}
      {previewSvg}
      {active && POINT_TOOLS.has(tool) ? handlesSvg : null}
      {active ? liveSvg : null}
    </g>
  );

  const cardMark = card ? markups.find((m) => m.id === card.markId) : null;
  const cardPiece = cardMark?.pieceId ? pieces.find((p) => p.pieceId === cardMark.pieceId) : null;
  const cardInfo = cardPiece ? pairInfo(cardPiece) : null;
  const cardPartners = cardPiece ? partnersOf(pieces, cardPiece) : [];
  const doArea = (mode: 'remove' | 'add') => {
    if (!cardMark || !cardPiece || !a.onChangePieces) return;
    const group = globalThis.crypto.randomUUID();
    let target = cardPiece;
    const extra: PatternPiece[] = [];
    // Only one side of a pair: split it into a left and a right piece first (ADR-086).
    if (scope !== 'pair' && cardInfo?.canSplit) {
      const split = splitPair(cardPiece, newPieceId(), trims, newTrimId);
      target = scope === 'left' ? split.left : split.right;
      extra.push(scope === 'left' ? split.right : split.left);
      if (split.trims.length !== trims.length)
        a.onTrims?.(split.trims, `Split the ${cardPiece.name.toLowerCase()} pair`, group);
    }
    const r = areaEdit(target, cardMark.points, mode);
    if (!r.ok) {
      setCardNote(
        r.reason === 'inside'
          ? 'The area is inside the piece — it does not reach the outline. Describe the change and apply it with AI (a cut-out, a pocket…).'
          : r.reason === 'outside'
            ? 'The area does not touch the piece. Draw it across the outline.'
            : 'The area crosses the outline more than twice — apply it with AI instead.',
      );
      return;
    }
    // The same change on the matching pieces the designer ticked.
    const others = areaEditOn(
      target,
      cardPartners.filter((p) => alsoOn.has(p.pieceId)),
      cardMark.points,
      mode,
    );
    if (others.skipped.length)
      toast.info(
        `Not changed (the area does not cross their outline the same way): ${others.skipped.map((p) => p.name).join(', ')}`,
      );
    const names = [target, ...others.done].map((p) => p.name).join(', ');
    a.onChangePieces(
      {
        upsert: [r.piece, ...extra, ...others.done],
        remove: [],
        label: `${mode === 'remove' ? 'Remove an area from' : 'Add an area to'} ${names}`,
      },
      group,
    );
    remove(cardMark.id, 'Area applied', group);
    setCard(null);
  };
  const cardItems = [
    ...(cardPiece
      ? [
          { title: 'Remove it now', detail: `Cut this area out of ${cardPiece.name} (no AI).` },
          { title: 'Add it now', detail: `Add this area to ${cardPiece.name} (no AI).` },
        ]
      : []),
    {
      title: 'Keep it for “Apply changes”',
      detail:
        'Describe it in the Sketch panel (fill, remove, add, or in your own words) and let the AI do it.',
    },
  ];

  const pickMark = pick && !pts.length ? (markups.find((m) => m.id === pick.markId) ?? null) : null;
  const moreTrim = more ? (trims.find((t) => t.id === more.trimId) ?? null) : null;
  const moreTrimPiece = moreTrim ? pieces.find((p) => p.pieceId === moreTrim.pieceId) : undefined;
  const moreOptions = moreTrim ? moreSeams(moreTrim) : [];
  const panel: ReactNode = !active ? null : cardMark ? (
    <SuggestionCard
      title={`Area ${markups.indexOf(cardMark) + 1}${cardPiece ? ` on ${cardPiece.name}` : ''}`}
      items={cardItems}
      active={0}
      onHover={() => undefined}
      onPick={(i) => {
        const t = cardItems[i]!.title;
        if (t === 'Remove it now') doArea('remove');
        else if (t === 'Add it now') doArea('add');
        else setCard(null);
      }}
      onClose={() => setCard(null)}
      side="right"
      testId="sketch-area-card"
    >
      {cardInfo ? (
        <div className="flex flex-col gap-1 px-1 pt-1 text-[11px]" data-testid="sketch-scope">
          <span className="font-medium">This change is for</span>
          {cardInfo.canSplit ? (
            (
              [
                ['pair', cardInfo.label],
                ['left', `Only the left ${cardPiece!.name.toLowerCase()} (splits the pair)`],
                ['right', `Only the right ${cardPiece!.name.toLowerCase()} (splits the pair)`],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className="flex items-start gap-1.5">
                <input
                  type="radio"
                  name="sketch-scope"
                  className="mt-0.5"
                  checked={scope === v}
                  onChange={() => setScope(v)}
                  data-testid={`sketch-scope-${v}`}
                />
                <span>{label}</span>
              </label>
            ))
          ) : (
            <span className="text-muted-foreground" data-testid="sketch-scope-info">
              {cardInfo.label}
            </span>
          )}
          {cardPartners.length ? (
            <>
              <span className="mt-1 font-medium">Same change on</span>
              {cardPartners.map((p) => (
                <label key={p.pieceId} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={alsoOn.has(p.pieceId)}
                    onChange={(e) => {
                      const next = new Set(alsoOn);
                      if (e.target.checked) next.add(p.pieceId);
                      else next.delete(p.pieceId);
                      setAlsoOn(next);
                    }}
                    data-testid="sketch-also"
                    data-piece={p.name}
                  />
                  <span>{p.name}</span>
                </label>
              ))}
            </>
          ) : null}
        </div>
      ) : null}
      {cardNote ? (
        <p
          className="px-1 pt-1 text-[11px] text-amber-700 dark:text-amber-400"
          data-testid="sketch-area-note"
        >
          {cardNote}
        </p>
      ) : null}
    </SuggestionCard>
  ) : more && moreTrim ? (
    <div
      className="absolute top-2 right-2 z-20 flex max-h-[70%] w-[min(320px,calc(100%-32px))] flex-col gap-1.5 overflow-y-auto rounded-lg border bg-background p-2 text-[12px] shadow-lg"
      role="dialog"
      aria-label="Same trim on other seams"
      data-testid="trim-more-card"
    >
      <span className="font-medium">
        {TRIM_CATALOG[moreTrim.kind].label} on {moreTrimPiece?.name ?? 'the piece'}{' '}
        {moreTrim.edge?.replace(/_/g, ' ')}
        {moreTrimPiece && pairInfo(moreTrimPiece).kind === 'pair' ? ' — both of the pair' : ''}
      </span>
      {moreOptions.length ? (
        <>
          <span className="text-muted-foreground">The same trim on:</span>
          {moreOptions.map((x) => {
            const k = `${x.piece.pieceId}|${x.edge}`;
            return (
              <label key={k} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={more.pick.has(k)}
                  onChange={(e) => {
                    const pick = new Set(more.pick);
                    if (e.target.checked) pick.add(k);
                    else pick.delete(k);
                    setMore({ ...more, pick });
                  }}
                  data-testid="trim-more-option"
                  data-seam={`${x.piece.name} ${x.edge}`}
                />
                <span>
                  {x.piece.name} {x.edge.replace(/_/g, ' ')}
                </span>
              </label>
            );
          })}
        </>
      ) : null}
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-accent"
          onClick={() => setMore(null)}
          data-testid="trim-more-close"
        >
          Done
        </button>
        {moreOptions.length ? (
          <button
            type="button"
            className="rounded bg-primary px-2 py-0.5 text-primary-foreground disabled:opacity-50"
            disabled={!more.pick.size}
            onClick={addMore}
            data-testid="trim-more-add"
          >
            Add to {more.pick.size} seam{more.pick.size === 1 ? '' : 's'}
          </button>
        ) : null}
      </div>
    </div>
  ) : text ? (
    <div
      className="absolute top-2 right-2 z-20 flex w-[min(360px,calc(100%-32px))] flex-col gap-1.5 rounded-lg border bg-background p-2 text-[12px] shadow-lg"
      role="dialog"
      aria-label="Note"
      data-testid="sketch-note"
    >
      <span className="font-medium">What should change here?</span>
      <textarea
        ref={noteRef}
        rows={3}
        maxLength={1000}
        className="rounded-md border bg-background px-2 py-1 text-[12px]"
        placeholder="In your own words — e.g. rounder collar points, 1 cm shorter"
        value={text.value}
        onChange={(e) => setText({ ...text, value: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            saveText();
          }
          if (e.key === 'Escape') setText(null);
          e.stopPropagation();
        }}
        data-testid="sketch-note-input"
      />
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-accent"
          onClick={() => setText(null)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded bg-primary px-2 py-0.5 text-primary-foreground"
          onClick={saveText}
          data-testid="sketch-note-save"
        >
          Add note
        </button>
      </div>
    </div>
  ) : pickMark && editable(pickMark) ? (
    <PointCard
      mark={pickMark}
      no={markNo(pickMark)}
      index={pick?.index ?? null}
      pencil={pencil}
      onCommit={commitMark}
      onPick={(index) => {
        setPick({ markId: pickMark.id, index });
        lastAdded.current = null;
      }}
      onClose={() => setPick(null)}
    />
  ) : null;

  return {
    down,
    move,
    up,
    doubleClick,
    rightClick,
    key,
    svg,
    panel,
    busy: !!(pts.length || stroke.current || card || text || pick || edit),
  };
}

const FIT_LABELS: Record<FitMode, string> = {
  fitted: 'Fitted',
  lines: 'Straight lines',
  smooth: 'Smooth curve',
};

/** The picked point mark (R6): how its points are read, and corner / smooth per point. */
function PointCard({
  mark,
  no,
  index,
  pencil,
  onCommit,
  onPick,
  onClose,
}: {
  mark: Markup;
  no: number;
  index: number | null;
  pencil: boolean;
  onCommit: (next: Markup, label: string) => void;
  onPick: (index: number | null) => void;
  onClose: () => void;
}) {
  const anchors = mark.anchors ?? [];
  const mode = fitOf(mark);
  const r = fitPoints(anchors, { closed: mark.closed, mode, corners: mark.corners ?? null });
  const isCorner = index !== null && r.corners.includes(index);
  const setCorner = (corner: boolean) => {
    if (index === null) return;
    const next = new Set(r.corners);
    if (corner) next.add(index);
    else next.delete(index);
    onCommit(
      refit(mark, anchors, { corners: [...next].sort((x, y) => x - y) }),
      `Point ${index + 1} of mark ${no}: ${corner ? 'corner' : 'smooth'}`,
    );
  };
  const n = anchors.length;
  /** Point `index` swapped with its neighbour (corners follow their points). */
  const shiftPoint = (by: -1 | 1) => {
    if (index === null) return;
    const j = mark.closed ? (index + by + n) % n : index + by;
    if (j < 0 || j >= n) return;
    const next = [...anchors];
    [next[index], next[j]] = [next[j]!, next[index]!];
    const swap = (k: number) => (k === index ? j : k === j ? index : k);
    onCommit(
      refit(
        mark,
        next,
        mark.corners ? { corners: mark.corners.map(swap).sort((x, y) => x - y) } : {},
      ),
      `Mark ${no}: point ${index + 1} becomes point ${j + 1}`,
    );
    onPick(j);
  };
  const reverse = () => {
    onCommit(
      refit(
        mark,
        [...anchors].reverse(),
        mark.corners ? { corners: mark.corners.map((k) => n - 1 - k).sort((x, y) => x - y) } : {},
      ),
      `Mark ${no}: points in reverse order`,
    );
    if (index !== null) onPick(n - 1 - index);
  };
  return (
    <div
      className="absolute top-2 right-2 z-20 flex w-[min(320px,calc(100%-32px))] flex-col gap-1.5 rounded-lg border bg-background p-2 text-[12px] shadow-lg"
      role="dialog"
      aria-label={`Mark ${no} points`}
      data-testid="point-edit-card"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">
          Mark {no} · {anchors.length} points
        </span>
        <span className="text-muted-foreground" data-testid="fit-shape">
          {FIT_SHAPE_LABELS[r.shape]}
        </span>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Reading">
        {(['fitted', 'lines', 'smooth'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={cn(
              'rounded border px-2 py-0.5',
              mode === m ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-accent',
            )}
            onClick={() =>
              mode !== m &&
              onCommit(
                refit(mark, anchors, { fit: m }),
                `Mark ${no}: ${FIT_LABELS[m].toLowerCase()}`,
              )
            }
            data-testid={`fit-${m}`}
          >
            {FIT_LABELS[m]}
          </button>
        ))}
      </div>
      {index !== null && mode === 'fitted' ? (
        <div className="flex items-center gap-1.5" data-testid="point-kind">
          <span>Point {index + 1}:</span>
          {([true, false] as const).map((c) => (
            <button
              key={String(c)}
              type="button"
              aria-pressed={isCorner === c}
              className={cn(
                'rounded border px-2 py-0.5',
                isCorner === c ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-accent',
              )}
              onClick={() => isCorner !== c && setCorner(c)}
              data-testid={c ? 'point-corner' : 'point-smooth'}
            >
              {c ? 'Corner' : 'Smooth'}
            </button>
          ))}
        </div>
      ) : null}
      {index !== null ? (
        <div className="flex flex-wrap items-center gap-1" data-testid="point-order">
          <span>Order:</span>
          <button
            type="button"
            className="rounded border px-2 py-0.5 hover:bg-accent disabled:opacity-50"
            disabled={!mark.closed && index === 0}
            onClick={() => shiftPoint(-1)}
            data-testid="point-earlier"
          >
            ← Earlier
          </button>
          <button
            type="button"
            className="rounded border px-2 py-0.5 hover:bg-accent disabled:opacity-50"
            disabled={!mark.closed && index === n - 1}
            onClick={() => shiftPoint(1)}
            data-testid="point-later"
          >
            Later →
          </button>
          <button
            type="button"
            className="rounded border px-2 py-0.5 hover:bg-accent"
            onClick={reverse}
            data-testid="points-reverse"
          >
            Reverse all
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="self-start rounded border px-2 py-0.5 hover:bg-accent"
          onClick={reverse}
          data-testid="points-reverse"
        >
          Reverse the order of the points
        </button>
      )}
      <span className="text-[11px] text-muted-foreground" data-testid="point-help">
        {pencil
          ? 'Drag a point to move it · click the line to add a point · right-click removes the last point added · double right-click the shape to delete it · Alt-click a point to remove it. Suggestions appear in Messages.'
          : 'Drag a point to move it · double-click the line to add one · Alt-click a point to remove it.'}
      </span>
      <div className="flex justify-end">
        <button
          type="button"
          className="rounded px-2 py-0.5 hover:bg-accent"
          onClick={onClose}
          data-testid="point-edit-close"
        >
          Done
        </button>
      </div>
    </div>
  );
}
