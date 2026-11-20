'use client';

import {
  type Markup,
  type MarkupInput,
  markupSchema,
  newMarkupId,
  newTrimId,
  type PathNode,
  type PatternPiece,
  type Trim,
  TRIM_CATALOG,
  trimSchema,
} from '@ai-designer/garment-model';
import {
  areaEdit,
  areaEditOn,
  ensurePath,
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
  'sketch-lines',
  'sketch-curve',
  'sketch-area',
  'sketch-text',
  'sketch-trim',
  'sketch-erase',
]);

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
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteOpen = !!text;
  // Focus without scrolling the canvas (autoFocus scrolls it under the rulers).
  useEffect(() => {
    if (noteOpen) noteRef.current?.focus({ preventScroll: true });
  }, [noteOpen]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      shift.current = e.shiftKey;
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

  const add = (m: Omit<MarkupInput, 'id' | 'pieceId' | 'points'>, canvas: Pt[], label: string) => {
    if (!a.onMarkups) return null;
    const owner = pieceFor(canvas);
    const o = owner?.o ?? { x: 0, y: 0 };
    const mark = markupSchema.parse({
      ...m,
      id: newMarkupId(),
      pieceId: owner?.piece.pieceId ?? null,
      points: canvas.map((p) => ({ x: r1(p.x - o.x), y: r1(p.y - o.y) })),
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
    const curve = tool === 'sketch-curve';
    const canvas = curve ? curveThrough(clean, closed) : clean;
    const mark = add(
      {
        kind: curve ? 'curve' : 'lines',
        closed,
        intent: closed ? sk.areaIntent : 'change',
        fill: closed && sk.areaIntent === 'fill' ? sk.fill : null,
      },
      canvas,
      curve ? 'Sketch a curve' : 'Sketch lines',
    );
    reset();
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

  const down = (p: Pt, _piece: PatternPiece | null): boolean => {
    if (!active) return false;
    setCard(null);
    if (tool === 'sketch' || tool === 'sketch-area') {
      stroke.current = [p];
      setLive([p]);
      return true;
    }
    if (tool === 'sketch-lines' || tool === 'sketch-curve') {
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

  const move = (p: Pt, buttons: number): boolean => {
    if (!active) return false;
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
    if ((tool === 'sketch-lines' || tool === 'sketch-curve') && pts.length) {
      setHover(snapAt(p));
      return false;
    }
    return false;
  };

  const up = (): boolean => {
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
    if (!active || !(tool === 'sketch-lines' || tool === 'sketch-curve') || !pts.length)
      return false;
    // The double click's second click added a point at the same place.
    finishPoints(false);
    return true;
  };

  const key = (k: string): boolean => {
    if (!active) return false;
    if (k === 'escape') {
      reset();
      setCard(null);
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
    const c = canvasOf(m);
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

  const livePts =
    tool === 'sketch-curve' && pts.length
      ? curveThrough(hover ? [...pts, hover] : pts, false)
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
          <path
            d={pathD(livePts, false)}
            fill="none"
            stroke={sk.color}
            strokeWidth={Math.max(sk.widthMm, 1.2 * px)}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {pts.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={(i === 0 && pts.length >= 3 ? 5 : 3) * px}
              fill={i === 0 ? '#fff' : sk.color}
              stroke={sk.color}
              strokeWidth={1.2 * px}
            />
          ))}
          {hover ? (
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
  ) : null;

  return {
    down,
    move,
    up,
    doubleClick,
    key,
    svg,
    panel,
    busy: !!(pts.length || stroke.current || card || text),
  };
}
