'use client';

import { createPatternPieceId, type PathNode, type PatternPiece } from '@ai-designer/garment-model';
import {
  addMarking,
  cleanStroke,
  type CleanStroke,
  cutAcross,
  type DrawReading,
  type DrawSuggestion,
  EDGE_LABELS,
  ensurePath,
  facingPiece,
  flattenOpen,
  flattenPath,
  type JoinCandidate,
  joinCandidates,
  joinPieces,
  nearestOnPath,
  nextSeamName,
  pieceBounds,
  pieceFromShape,
  pointInPolygon,
  readDrawing,
  reshapePiece,
  splitPiece,
  type RecordableEdit,
  uniqueName,
} from '@ai-designer/pattern-model';
import { CheckIcon, SparklesIcon, XIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import { fmt, type Unit } from '../options';

import type { CadTool } from './tools';

/**
 * Smart drawing tools of the pattern editor (ADR-068): pencil, line/curve pen, cut along a line and
 * join pieces. Made for people who have never used a CAD program: what is drawn is cleaned up and
 * snapped, and the editor suggests what the drawing is for (best guess first, a preview on hover)
 * instead of asking the user to know which tool does what.
 */

type Pt = { x: number; y: number };
type Node = PathNode;

export const DRAW_TOOLS: ReadonlySet<CadTool> = new Set(['pencil', 'pen', 'cut', 'join']);

export interface PieceChange {
  /** Changed or new pieces (new ones carry their component and canvas position). */
  upsert: PatternPiece[];
  /** Ids of pieces to remove. */
  remove: string[];
  label: string;
  /** Piece to select afterwards. */
  select?: string;
  /** G5 part 3: what a construction tool did, so it can be kept as a recipe step. */
  edit?: RecordableEdit;
}

const edgeName = (n: string) => EDGE_LABELS[n]?.toLowerCase() ?? n.replaceAll('_', ' ');
const r1 = (v: number) => Math.round(v * 10) / 10;
const shift = (nodes: readonly Node[], d: Pt): Node[] =>
  nodes.map((n) => ({
    ...n,
    x: n.x + d.x,
    y: n.y + d.y,
    in: n.in ? { x: n.in.x + d.x, y: n.in.y + d.y } : null,
    out: n.out ? { x: n.out.x + d.x, y: n.out.y + d.y } : null,
  }));
const pathD = (nodes: readonly Node[], closed: boolean) => {
  if (!nodes.length) return '';
  let d = `M${nodes[0]!.x} ${nodes[0]!.y}`;
  const n = nodes.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = nodes[i]!;
    const b = nodes[(i + 1) % n]!;
    d +=
      a.out || b.in
        ? ` C${(a.out ?? a).x} ${(a.out ?? a).y} ${(b.in ?? b).x} ${(b.in ?? b).y} ${b.x} ${b.y}`
        : ` L${b.x} ${b.y}`;
  }
  return closed ? `${d} Z` : d;
};

/** Turns a suggestion into piece changes. Pure apart from new ids. */
export function applySuggestion(
  s: DrawSuggestion,
  ctx: {
    pieces: readonly PatternPiece[];
    offset: (p: PatternPiece) => Pt;
    fallbackComponentId: string | null;
    newId?: () => string;
  },
): PieceChange | null {
  const newId = ctx.newId ?? (() => createPatternPieceId());
  if (s.action === 'new-piece') {
    const componentId =
      ctx.pieces.find((p) => p.pieceId === s.pieceId)?.componentId ?? ctx.fallbackComponentId;
    if (!componentId) return null;
    const id = newId();
    return {
      upsert: [
        pieceFromShape(s.nodes, {
          pieceId: id,
          componentId,
          name: uniqueName('New piece', ctx.pieces),
          canvas: { x: 0, y: 0 },
        }),
      ],
      remove: [],
      label: 'Make a new piece from a drawn shape',
      select: id,
    };
  }
  const base = ctx.pieces.find((p) => p.pieceId === s.pieceId);
  if (!base) return null;
  const o = ctx.offset(base);
  const piece = { ...base, canvas: base.canvas ?? o };
  const local = shift(s.nodes, { x: -o.x, y: -o.y });
  switch (s.action) {
    case 'cut':
    case 'extend-cut': {
      const res = splitPiece(piece, local, {
        seamName: nextSeamName(ctx.pieces),
        newPieceId: newId(),
      });
      if (!res) return null;
      const name = uniqueName(res.added.name, ctx.pieces);
      return {
        upsert: [res.kept, { ...res.added, name }],
        remove: [],
        label: `Cut ${base.name} into two pieces`,
        select: res.added.pieceId,
        edit: {
          op: 'style_line',
          pieceId: base.pieceId,
          stroke: strokePoints(local),
          name,
        },
      };
    }
    case 'cut-away':
    case 'add': {
      const res = reshapePiece(piece, local);
      if (!res) return null;
      return {
        upsert: [res.piece],
        remove: [],
        label: `${s.action === 'add' ? 'Add to' : 'Cut away part of'} ${base.name}`,
        edit: { op: 'reshape', pieceId: base.pieceId, stroke: strokePoints(local) },
      };
    }
    case 'parallel-line':
    case 'style-line':
      return {
        upsert: [
          addMarking(
            piece,
            local,
            'line',
            s.action === 'parallel-line' && s.meta?.edge
              ? `Stitch ${r1((s.meta.distanceMm ?? 0) / 10)} cm from ${edgeName(s.meta.edge)}`
              : null,
            s.closed,
          ),
        ],
        remove: [],
        label: `Add a line to ${base.name}`,
      };
    case 'facing': {
      if (!s.meta?.edge) return null;
      const f = facingPiece(piece, local, s.meta.edge, {
        newPieceId: newId(),
        name: uniqueName(`${base.name} ${edgeName(s.meta.edge)} facing`, ctx.pieces),
      });
      if (!f) return null;
      const pb = pieceBounds(piece);
      const fb = pieceBounds(f);
      const dx = fb.cx - pb.cx;
      const dy = fb.cy - pb.cy;
      const L = Math.hypot(dx, dy) || 1;
      const dir = { x: dx / L, y: dy / L };
      const depth = Math.abs(dir.x) * fb.width + Math.abs(dir.y) * fb.height + 25;
      return {
        upsert: [{ ...f, canvas: { x: o.x + dir.x * depth, y: o.y + dir.y * depth } }],
        remove: [],
        label: `Make a facing for ${base.name}`,
        select: f.pieceId,
      };
    }
    case 'pocket-mark':
    case 'pocket-piece': {
      const marked = addMarking(piece, local, 'placement', 'Pocket', true);
      if (s.action === 'pocket-mark')
        return { upsert: [marked], remove: [], label: `Mark a pocket on ${base.name}` };
      const id = newId();
      const pb = pieceBounds(piece);
      const sb = pieceBounds({ outline: flattenPath(local).outline });
      const pocket = pieceFromShape(local, {
        pieceId: id,
        componentId: base.componentId,
        name: uniqueName(`${base.name} pocket`, ctx.pieces),
        canvas: { x: o.x + pb.x + pb.width + 40 - sb.x, y: o.y },
        ...(base.seamAllowanceMm !== null ? { seamAllowanceMm: base.seamAllowanceMm } : {}),
      });
      return {
        upsert: [marked, pocket],
        remove: [],
        label: `Add a pocket to ${base.name}`,
        select: id,
      };
    }
  }
  return null;
}

/** A drawn stroke as points (piece coordinates), for recording it as a recipe step. */
const strokePoints = (nodes: readonly Node[]): Pt[] =>
  flattenOpen(nodes).map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));

// ── smart snapping for the pen and the cut line ─────────────────────────────

interface Snap {
  p: Pt;
  label: string | null;
  pieceId: string | null;
  edge: string | null;
  /** Direction of the seam at the snap (for "square to the seam"). */
  tangent?: Pt;
}

function smartSnap(
  raw: Pt,
  pieces: readonly PatternPiece[],
  offset: (p: PatternPiece) => Pt,
  zoom: number,
  from?: Snap | null,
): Snap {
  const tol = 10 / zoom;
  let best: (Snap & { d: number; prio: number }) | null = null;
  const take = (c: Snap & { d: number; prio: number }) => {
    if (c.d > tol) return;
    if (!best || c.prio < best.prio || (c.prio === best.prio && c.d < best.d)) best = c;
  };
  for (const piece of pieces) {
    const o = offset(piece);
    const path = ensurePath(piece);
    path.forEach((n, i) => {
      const q = { x: n.x + o.x, y: n.y + o.y };
      const label = n.seg || path[(i - 1 + path.length) % path.length]!.seg;
      take({
        p: q,
        d: Math.hypot(q.x - raw.x, q.y - raw.y),
        prio: 0,
        label: `Corner${label ? ` · ${edgeName(label)}` : ''}`,
        pieceId: piece.pieceId,
        edge: n.seg || null,
      });
    });
    for (const e of piece.edges ?? []) {
      const pts: Pt[] = [];
      for (let i = e.from, g = 0; g <= piece.outline.length; g++) {
        pts.push(piece.outline[i]!);
        if (i === e.to) break;
        i = (i + 1) % piece.outline.length;
      }
      if (pts.length < 2) continue;
      const mid = flattenOpenPts(pts, 0.5);
      const q = { x: mid.x + o.x, y: mid.y + o.y };
      take({
        p: q,
        d: Math.hypot(q.x - raw.x, q.y - raw.y),
        prio: 1,
        label: `Middle of the ${edgeName(e.name)}`,
        pieceId: piece.pieceId,
        edge: e.name,
      });
    }
    const near = nearestOnPath(path, { x: raw.x - o.x, y: raw.y - o.y });
    const seg = path[near.seg]?.seg ?? '';
    const a = path[near.seg]!;
    const b = path[(near.seg + 1) % path.length]!;
    const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    take({
      p: { x: near.point.x + o.x, y: near.point.y + o.y },
      d: near.d,
      prio: 2,
      label: seg ? `On the ${edgeName(seg)}` : 'On the seam line',
      pieceId: piece.pieceId,
      edge: seg || null,
      tangent: { x: (b.x - a.x) / tl, y: (b.y - a.y) / tl },
    });
  }
  if (best) return best;
  if (from) {
    const dx = raw.x - from.p.x;
    const dy = raw.y - from.p.y;
    const L = Math.hypot(dx, dy);
    if (L * zoom > 12) {
      const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (from.tangent && from.edge) {
        const t = from.tangent;
        const nAng = (Math.atan2(t.x, -t.y) * 180) / Math.PI;
        for (const target of [nAng, nAng + 180]) {
          const diff = ((ang - target + 540) % 360) - 180;
          if (Math.abs(diff) <= 3) {
            const r = (target * Math.PI) / 180;
            return {
              p: { x: from.p.x + Math.cos(r) * L, y: from.p.y + Math.sin(r) * L },
              label: `Square to the ${edgeName(from.edge)}`,
              pieceId: null,
              edge: null,
            };
          }
        }
      }
      const snapA = Math.round(ang / 45) * 45;
      if (Math.abs(ang - snapA) <= 3) {
        const r = (snapA * Math.PI) / 180;
        const kind = ((snapA % 180) + 180) % 180;
        return {
          p: { x: from.p.x + Math.cos(r) * L, y: from.p.y + Math.sin(r) * L },
          label: kind === 0 ? 'Level' : kind === 90 ? 'Upright' : '45°',
          pieceId: null,
          edge: null,
        };
      }
    }
  }
  return { p: raw, label: null, pieceId: null, edge: null };
}

function flattenOpenPts(pts: readonly Pt[], f: number): Pt {
  let total = 0;
  for (let i = 1; i < pts.length; i++)
    total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  let s = 0;
  const L = total * f;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    if (s + d >= L) {
      const t = d ? (L - s) / d : 0;
      return {
        x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t,
        y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t,
      };
    }
    s += d;
  }
  return pts[pts.length - 1]!;
}

// ── the hook ────────────────────────────────────────────────────────────────

interface PenState {
  nodes: Node[];
  dragging: boolean;
  snaps: Snap[];
}
interface CutState {
  a: Snap;
  b: Snap;
}
interface JoinState {
  first: string;
  second: string | null;
  cands: JoinCandidate[];
}

export interface DrawToolsArgs {
  tool: CadTool;
  editable: boolean;
  /** Pieces as committed (changes are built from these). */
  pieces: readonly PatternPiece[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  unit: Unit;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (change: PieceChange) => void;
  /** Visible canvas area (mm), so the suggestion card does not cover the drawing. */
  visible: { x0: number; x1: number };
}

export function useDrawTools(a: DrawToolsArgs) {
  const { tool, pieces, offset, zoom, unit } = a;
  const active = DRAW_TOOLS.has(tool) && a.editable;
  const stroke = useRef<Pt[] | null>(null);
  const [live, setLive] = useState<Pt[] | null>(null);
  const [reading, setReading] = useState<DrawReading | null>(null);
  const [choice, setChoice] = useState(0);
  /** Picked with the arrow keys; Enter applies it (hovering only previews). */
  const [keyChoice, setKeyChoice] = useState(0);
  const [pen, setPen] = useState<PenState | null>(null);
  const [penHover, setPenHover] = useState<Snap | null>(null);
  const [cut, setCut] = useState<CutState | null>(null);
  const [join, setJoin] = useState<JoinState | null>(null);
  const [joinChoice, setJoinChoice] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const reset = () => {
    stroke.current = null;
    setLive(null);
    setReading(null);
    setChoice(0);
    setKeyChoice(0);
    setPen(null);
    setPenHover(null);
    setCut(null);
    setJoin(null);
    setJoinChoice(0);
    setNote(null);
  };
  useEffect(reset, [tool]);

  const ctx = useMemo(
    () => ({
      pieces,
      offset,
      fallbackComponentId:
        pieces.find((p) => p.pieceId === a.selectedId)?.componentId ??
        pieces[0]?.componentId ??
        null,
    }),
    [pieces, offset, a.selectedId],
  );

  const read = (s: CleanStroke) => {
    const r = readDrawing(s, {
      pieces: pieces.map((piece) => ({ piece, offset: offset(piece) })),
      snapMm: 12 / zoom,
      selectedId: a.selectedId,
      edgeLabel: edgeName,
    });
    if (!r.suggestions.length) {
      setNote('Draw on or across a piece, or a closed shape for a new piece.');
      setReading(null);
      return;
    }
    setNote(null);
    setReading(r);
    setChoice(0);
    setKeyChoice(0);
    if (r.pieceId && r.pieceId !== a.selectedId) a.onSelect(r.pieceId);
  };

  // Preview of the highlighted suggestion (stable ids so the preview does not flicker).
  const preview = useMemo(() => {
    const s = reading?.suggestions[choice];
    if (!s) return null;
    let n = 0;
    return applySuggestion(s, {
      ...ctx,
      newId: () => `pat_preview${String(++n).padStart(5, '0')}`,
    });
  }, [reading, choice, ctx]);
  const joinPreview = useMemo(() => {
    if (!join?.second) return null;
    const c = join.cands[joinChoice];
    const A = pieces.find((p) => p.pieceId === join.first);
    const B = pieces.find((p) => p.pieceId === join.second);
    if (!c || !A || !B) return null;
    return { res: joinPieces(A, B, c.edgeA, c.edgeB), A, B, c };
  }, [join, joinChoice, pieces]);
  const matchable = useMemo(() => {
    if (!join || join.second) return new Set<string>();
    const A = pieces.find((p) => p.pieceId === join.first);
    if (!A) return new Set<string>();
    return new Set(
      pieces.filter((p) => p !== A && joinCandidates(A, p).length).map((p) => p.pieceId),
    );
  }, [join, pieces]);

  const choose = (i: number) => {
    const s = reading?.suggestions[i];
    if (!s) return;
    const change = applySuggestion(s, ctx);
    if (!change) {
      setNote('That did not work on this piece — try drawing the line again.');
      return;
    }
    a.onChange(change);
    if (change.select) a.onSelect(change.select);
    setReading(null);
  };
  const doJoin = (i: number) => {
    if (!join?.second) return;
    const c = join.cands[i];
    const A = pieces.find((p) => p.pieceId === join.first);
    const B = pieces.find((p) => p.pieceId === join.second);
    if (!c || !A || !B) return;
    const res = joinPieces(A, B, c.edgeA, c.edgeB);
    if (!res) {
      setNote('These seams cannot be joined.');
      return;
    }
    const keep = res.piece.pieceId === A.pieceId ? A : B;
    const gone = keep === A ? B : A;
    a.onChange({
      upsert: [{ ...res.piece, canvas: keep.canvas ?? offset(keep) }],
      remove: [res.removedId],
      label: `Join ${gone.name} to ${keep.name}`,
      select: keep.pieceId,
      edit: {
        op: 'join',
        pieceId: A.pieceId,
        withPieceId: B.pieceId,
        seam: c.edgeA,
        withSeam: c.edgeB,
      },
    });
    setJoin(null);
  };

  const finishPen = (closed: boolean) => {
    if (!pen) return;
    const ns = pen.nodes.filter(
      (n, i, all) => i === 0 || Math.hypot(n.x - all[i - 1]!.x, n.y - all[i - 1]!.y) * zoom > 3,
    );
    setPen(null);
    setPenHover(null);
    if (ns.length < 2 || (closed && ns.length < 3)) return;
    const flat = closed ? flattenPath(ns).outline : flattenOpen(ns);
    let len = 0;
    for (let i = 1; i < flat.length; i++)
      len += Math.hypot(flat[i]!.x - flat[i - 1]!.x, flat[i]!.y - flat[i - 1]!.y);
    const curved = ns.some((n) => n.in || n.out);
    const xs = flat.map((p) => p.x);
    const ys = flat.map((p) => p.y);
    read({
      kind: closed ? 'shape' : curved ? 'curve' : ns.length === 2 ? 'line' : 'curve',
      closed,
      nodes: ns,
      label: closed ? 'Shape' : ns.length === 2 && !curved ? 'Straight line' : 'Line',
      lengthMm: r1(len),
      ...(closed
        ? {
            sizeMm: {
              w: r1(Math.max(...xs) - Math.min(...xs)),
              h: r1(Math.max(...ys) - Math.min(...ys)),
            },
          }
        : {}),
    });
  };

  /** Pointer down on the canvas (mm). Returns true when a draw tool used it. */
  const down = (p: Pt, piece: PatternPiece | null): boolean => {
    if (!active) return false;
    if (tool === 'pencil') {
      setReading(null);
      stroke.current = [p];
      setLive([p]);
      return true;
    }
    if (tool === 'pen') {
      setReading(null);
      const last = pen?.snaps[pen.snaps.length - 1] ?? null;
      const s = smartSnap(p, pieces, offset, zoom, last);
      if (pen && pen.nodes.length >= 3) {
        const f = pen.nodes[0]!;
        if (Math.hypot(f.x - p.x, f.y - p.y) * zoom <= 10) {
          finishPen(true);
          return true;
        }
      }
      const nd: Node = { x: s.p.x, y: s.p.y, in: null, out: null, smooth: false, seg: '' };
      setPen((cur) => ({
        nodes: [...(cur?.nodes ?? []), nd],
        snaps: [...(cur?.snaps ?? []), s],
        dragging: true,
      }));
      return true;
    }
    if (tool === 'cut') {
      const s = smartSnap(p, pieces, offset, zoom);
      setCut({ a: s, b: s });
      return true;
    }
    if (tool === 'join') {
      if (!piece) {
        setJoin(null);
        return true;
      }
      if (!join || join.second || join.first === piece.pieceId) {
        setJoin({ first: piece.pieceId, second: null, cands: [] });
        a.onSelect(piece.pieceId);
        setNote(null);
        return true;
      }
      const A = pieces.find((x) => x.pieceId === join.first)!;
      const cands = joinCandidates(A, piece);
      if (!cands.length) {
        setNote(`${piece.name} has no seam about as long as a seam of ${A.name}.`);
        return true;
      }
      setNote(null);
      setJoin({ ...join, second: piece.pieceId, cands });
      setJoinChoice(0);
      return true;
    }
    return false;
  };

  const move = (p: Pt, buttons: number): boolean => {
    if (!active) return false;
    if (tool === 'pencil' && stroke.current && buttons & 1) {
      stroke.current.push(p);
      setLive([...stroke.current]);
      return true;
    }
    if (tool === 'pen') {
      if (pen?.dragging && buttons & 1) {
        const i = pen.nodes.length - 1;
        const n = pen.nodes[i]!;
        if (Math.hypot(p.x - n.x, p.y - n.y) * zoom > 4) {
          const nodes = pen.nodes.map((x, k) =>
            k === i
              ? { ...x, out: p, in: { x: 2 * x.x - p.x, y: 2 * x.y - p.y }, smooth: true }
              : x,
          );
          setPen({ ...pen, nodes });
        }
        return true;
      }
      const last = pen?.snaps[pen.snaps.length - 1] ?? null;
      setPenHover(smartSnap(p, pieces, offset, zoom, last));
      return false;
    }
    if (tool === 'cut' && cut && buttons & 1) {
      setCut({ ...cut, b: smartSnap(p, pieces, offset, zoom, cut.a) });
      return true;
    }
    return false;
  };

  const target = (c: CutState): PatternPiece | null => {
    const mid = { x: (c.a.p.x + c.b.p.x) / 2, y: (c.a.p.y + c.b.p.y) / 2 };
    return (
      pieces.find((p) => p.pieceId === c.a.pieceId) ??
      pieces.find((p) => {
        const o = offset(p);
        return pointInPolygon({ x: mid.x - o.x, y: mid.y - o.y }, p.outline);
      }) ??
      null
    );
  };
  const cutPreview = useMemo(() => {
    if (!cut || Math.hypot(cut.b.p.x - cut.a.p.x, cut.b.p.y - cut.a.p.y) * zoom < 8) return null;
    const piece = target(cut);
    if (!piece) return null;
    const nodes = cutAcross(piece, offset(piece), cut.a.p, cut.b.p);
    if (!nodes) return null;
    const s: DrawSuggestion = {
      action: 'cut',
      title: '',
      detail: '',
      pieceId: piece.pieceId,
      nodes,
      closed: false,
    };
    let n = 0;
    const change = applySuggestion(s, {
      ...ctx,
      newId: () => `pat_preview${String(++n).padStart(5, '0')}`,
    });
    return { s, change, piece };
  }, [cut, ctx, zoom]);

  const up = (): boolean => {
    if (!active) return false;
    if (tool === 'pencil' && stroke.current) {
      const pts = stroke.current;
      stroke.current = null;
      setLive(null);
      const s = cleanStroke(pts, zoom);
      if (s) read(s);
      return true;
    }
    if (tool === 'pen' && pen?.dragging) {
      setPen({ ...pen, dragging: false });
      return true;
    }
    if (tool === 'cut' && cut) {
      const pv = cutPreview;
      setCut(null);
      if (!pv) {
        setNote('Drag the line all the way across a piece.');
        return true;
      }
      const change = applySuggestion(pv.s, ctx);
      if (!change) {
        setNote('The line has to cross the piece from one seam to another.');
        return true;
      }
      setNote(null);
      a.onChange(change);
      if (change.select) a.onSelect(change.select);
      return true;
    }
    return false;
  };

  const doubleClick = (): boolean => {
    if (!active || tool !== 'pen' || !pen) return false;
    finishPen(false);
    return true;
  };

  /** Keys while drawing: digits pick a suggestion, Enter takes the highlighted one, Esc drops. */
  const key = (k: string): boolean => {
    if (!active) return false;
    if (reading) {
      if (k === 'escape') {
        setReading(null);
        return true;
      }
      if (k === 'enter') {
        choose(keyChoice);
        return true;
      }
      const n = Number(k);
      if (n >= 1 && n <= reading.suggestions.length) {
        choose(n - 1);
        return true;
      }
      if (k === 'arrowdown' || k === 'arrowup') {
        const len = reading.suggestions.length;
        const next = (keyChoice + (k === 'arrowdown' ? 1 : len - 1)) % len;
        setKeyChoice(next);
        setChoice(next);
        return true;
      }
    }
    if (join?.second) {
      if (k === 'escape') {
        setJoin(null);
        return true;
      }
      if (k === 'enter') {
        doJoin(0);
        return true;
      }
      const n = Number(k);
      if (n >= 1 && n <= join.cands.length) {
        doJoin(n - 1);
        return true;
      }
    }
    if (pen) {
      if (k === 'enter') {
        finishPen(false);
        return true;
      }
      if (k === 'escape') {
        setPen(null);
        return true;
      }
      if (k === 'backspace' || k === 'delete') {
        setPen(
          pen.nodes.length > 1
            ? { ...pen, nodes: pen.nodes.slice(0, -1), snaps: pen.snaps.slice(0, -1) }
            : null,
        );
        return true;
      }
    }
    if (k === 'escape' && (join || cut || note)) {
      setJoin(null);
      setCut(null);
      setNote(null);
      return true;
    }
    return false;
  };

  // ── canvas overlay (mm) ──
  const k = 1 / zoom;
  const fs = 12 * k;
  const ghost = (change: PieceChange | null, colors = ['#2563eb', '#ea580c']) =>
    change
      ? change.upsert.map((p, i) => {
          const orig = pieces.find((x) => x.pieceId === p.pieceId);
          const o = p.canvas ?? (orig ? offset(orig) : { x: 0, y: 0 });
          const c = colors[i % colors.length]!;
          return (
            <g key={`${p.pieceId}-${i}`} transform={`translate(${o.x} ${o.y})`}>
              <polygon
                points={p.outline.map((q) => `${q.x},${q.y}`).join(' ')}
                fill={c}
                fillOpacity={0.12}
                stroke={c}
                strokeWidth={2}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
              {(p.markings ?? []).slice(-1).map((m, j) => (
                <polyline
                  key={j}
                  points={m.points.map((q) => `${q.x},${q.y}`).join(' ')}
                  fill="none"
                  stroke={c}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
          );
        })
      : null;

  const endLabel = (pt: Pt, text: string | null, key: string) =>
    text ? (
      <g key={key}>
        <circle
          cx={pt.x}
          cy={pt.y}
          r={5 * k}
          fill="#fff"
          stroke="#16a34a"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        <text x={pt.x + 8 * k} y={pt.y - 8 * k} fontSize={fs} fill="#15803d" fontWeight={600}>
          {text}
        </text>
      </g>
    ) : null;

  const svg: ReactNode = !active ? null : (
    <g pointerEvents="none" data-testid="draw-layer">
      {live && live.length > 1 ? (
        <polyline
          points={live.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="none"
          stroke="#7c3aed"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          data-testid="pencil-stroke"
        />
      ) : null}
      {reading ? (
        <>
          {ghost(preview)}
          <path
            d={pathD(reading.nodes, reading.stroke.closed)}
            fill="none"
            stroke="#7c3aed"
            strokeWidth={2.5}
            vectorEffect="non-scaling-stroke"
            data-testid="drawn-shape"
          />
          {!reading.stroke.closed
            ? [
                endLabel(
                  reading.nodes[0]!,
                  reading.ends.start ? `on the ${edgeName(reading.ends.start)}` : null,
                  's',
                ),
                endLabel(
                  reading.nodes[reading.nodes.length - 1]!,
                  reading.ends.end ? `on the ${edgeName(reading.ends.end)}` : null,
                  'e',
                ),
              ]
            : null}
        </>
      ) : null}
      {pen ? (
        <>
          <path
            d={pathD(
              penHover && !pen.dragging
                ? [
                    ...pen.nodes,
                    {
                      x: penHover.p.x,
                      y: penHover.p.y,
                      in: null,
                      out: null,
                      smooth: false,
                      seg: '',
                    },
                  ]
                : pen.nodes,
              false,
            )}
            fill="none"
            stroke="#7c3aed"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            data-testid="pen-path"
          />
          {pen.nodes.map((n, i) => (
            <rect
              key={i}
              x={n.x - 3.5 * k}
              y={n.y - 3.5 * k}
              width={7 * k}
              height={7 * k}
              fill={i === 0 ? '#7c3aed' : '#fff'}
              stroke="#7c3aed"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      ) : null}
      {tool === 'pen' && penHover?.label ? endLabel(penHover.p, penHover.label, 'hover') : null}
      {cut ? (
        <>
          {ghost(cutPreview?.change ?? null)}
          <line
            x1={cut.a.p.x}
            y1={cut.a.p.y}
            x2={cut.b.p.x}
            y2={cut.b.p.y}
            stroke="#dc2626"
            strokeWidth={2}
            strokeDasharray="8 5"
            vectorEffect="non-scaling-stroke"
            data-testid="cut-guide"
          />
          {endLabel(cut.a.p, cut.a.label, 'ca')}
          {endLabel(cut.b.p, cut.b.label, 'cb')}
          {cutPreview ? (
            <text
              x={(cut.a.p.x + cut.b.p.x) / 2 + 10 * k}
              y={(cut.a.p.y + cut.b.p.y) / 2 + 18 * k}
              fontSize={fs}
              fill="#b91c1c"
            >
              {cutPreview.change
                ? `Cut ${cutPreview.piece.name}`
                : 'Cross the piece from seam to seam'}
            </text>
          ) : null}
        </>
      ) : null}
      {join
        ? pieces.map((p) => {
            const isFirst = p.pieceId === join.first;
            const ok = matchable.has(p.pieceId);
            if (!isFirst && !ok) return null;
            const o = offset(p);
            return (
              <polygon
                key={p.pieceId}
                transform={`translate(${o.x} ${o.y})`}
                points={p.outline.map((q) => `${q.x},${q.y}`).join(' ')}
                fill={isFirst ? '#2563eb' : '#16a34a'}
                fillOpacity={0.08}
                stroke={isFirst ? '#2563eb' : '#16a34a'}
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
                data-testid={isFirst ? 'join-first' : 'join-match'}
              />
            );
          })
        : null}
      {joinPreview?.res
        ? ghost(
            {
              upsert: [
                {
                  ...joinPreview.res.piece,
                  canvas:
                    (joinPreview.res.piece.pieceId === joinPreview.A.pieceId
                      ? joinPreview.A
                      : joinPreview.B
                    ).canvas ??
                    offset(
                      joinPreview.res.piece.pieceId === joinPreview.A.pieceId
                        ? joinPreview.A
                        : joinPreview.B,
                    ),
                },
              ],
              remove: [],
              label: '',
            },
            ['#16a34a'],
          )
        : null}
    </g>
  );

  // ── floating card (screen) ──
  const focusX = (() => {
    if (reading) {
      const xs = reading.nodes.map((n) => n.x);
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    }
    if (join) {
      const xs = pieces
        .filter((p) => p.pieceId === join.first || p.pieceId === join.second)
        .map((p) => offset(p).x + pieceBounds(p).cx);
      return xs.length ? xs.reduce((s2, x) => s2 + x, 0) / xs.length : null;
    }
    return null;
  })();
  const side: 'left' | 'right' =
    focusX !== null && focusX < (a.visible.x0 + a.visible.x1) / 2 ? 'right' : 'left';
  const panel: ReactNode = !active ? null : reading ? (
    <SuggestionCard
      title={describe(reading, pieces, unit)}
      items={reading.suggestions.map((s) => ({ title: s.title, detail: s.detail }))}
      active={choice}
      onHover={setChoice}
      onPick={choose}
      onClose={() => setReading(null)}
      side={side}
      testId="draw-suggestions"
    />
  ) : join?.second ? (
    <SuggestionCard
      title={`Join ${pieces.find((p) => p.pieceId === join.second)?.name} to ${pieces.find((p) => p.pieceId === join.first)?.name}`}
      items={join.cands.map((c) => ({
        title:
          c.edgeA === c.edgeB
            ? `Along the ${edgeName(c.edgeA)}`
            : `${cap(edgeName(c.edgeA))} to ${edgeName(c.edgeB)}`,
        detail:
          Math.abs(c.lengthA - c.lengthB) < 1
            ? `Both ${fmt(c.lengthA, unit)} ${unit} — they match.`
            : `${fmt(c.lengthA, unit)} and ${fmt(c.lengthB, unit)} ${unit} — ${fmt(Math.abs(c.lengthA - c.lengthB), unit)} ${unit} apart; the ends are averaged.`,
      }))}
      active={joinChoice}
      onHover={setJoinChoice}
      onPick={doJoin}
      onClose={() => setJoin(null)}
      side={side}
      testId="join-suggestions"
    />
  ) : note || hintFor(tool, join, pen) ? (
    <div
      className={cn(
        'pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-md border px-3 py-1.5 text-[12px] shadow-sm',
        note
          ? 'border-amber-300 bg-amber-50 text-amber-900'
          : 'bg-background/95 text-muted-foreground',
      )}
      data-testid="draw-hint"
    >
      {note ?? hintFor(tool, join, pen)}
    </div>
  ) : null;

  return { down, move, up, doubleClick, key, svg, panel, busy: !!(reading || pen || cut || join) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function hintFor(tool: CadTool, join: JoinState | null, pen: PenState | null): string | null {
  if (tool === 'pencil')
    return 'Draw on a piece — across it, along a seam, or a shape. The editor suggests what to do with it.';
  if (tool === 'pen')
    return pen
      ? 'Click for more points (drag for curves) · Enter or double-click to finish · click the first point to close · Backspace removes the last'
      : 'Click to start a line. Points snap to corners, seams and seam middles.';
  if (tool === 'cut') return 'Drag a line across a piece to cut it in two.';
  if (tool === 'join')
    return join
      ? 'Now click the piece to join to it (green pieces fit).'
      : 'Click the first piece.';
  return null;
}

function describe(r: DrawReading, pieces: readonly PatternPiece[], unit: Unit): string {
  const s = r.stroke;
  const piece = pieces.find((p) => p.pieceId === r.pieceId);
  const size =
    s.kind === 'circle'
      ? ` ⌀ ${fmt(s.sizeMm!.w, unit)} ${unit}`
      : s.sizeMm
        ? ` ${fmt(s.sizeMm.w, unit)} × ${fmt(s.sizeMm.h, unit)} ${unit}`
        : ` ${fmt(s.lengthMm, unit)} ${unit}`;
  const where =
    r.ends.start && r.ends.end
      ? ` from the ${edgeName(r.ends.start)} to the ${edgeName(r.ends.end)}`
      : piece
        ? ` on ${piece.name}`
        : '';
  return `${s.label}${size}${where}`;
}

export function SuggestionCard({
  title,
  items,
  active,
  onHover,
  onPick,
  onClose,
  side,
  testId,
  children,
}: {
  side: 'left' | 'right';
  title: string;
  /** Inputs shown under the choices (amounts, depths). */
  children?: ReactNode;
  items: { title: string; detail: string }[];
  active: number;
  onHover: (i: number) => void;
  onPick: (i: number) => void;
  onClose: () => void;
  testId: string;
}) {
  return (
    <div
      className={cn(
        'absolute top-2 z-20 w-[min(380px,calc(100%-32px))] rounded-lg border bg-background p-2 text-[12px] shadow-lg',
        side === 'right' ? 'right-2' : 'left-2',
      )}
      data-side={side}
      data-testid={testId}
      role="dialog"
      aria-label="What should this do?"
    >
      <div className="flex items-center gap-2 px-1 pb-1.5">
        <SparklesIcon className="size-3.5 shrink-0 text-violet-600" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium" data-testid="draw-reading">
          {title}
        </span>
        <button
          type="button"
          className="rounded p-0.5 text-muted-foreground hover:bg-accent"
          onClick={onClose}
          aria-label="Discard"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      <div className="flex flex-col gap-1" role="listbox" aria-label="Suggestions">
        {items.map((it, i) => (
          <button
            key={i}
            type="button"
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => onHover(i)}
            onFocus={() => onHover(i)}
            onClick={() => onPick(i)}
            className={cn(
              'flex items-start gap-2 rounded-md border px-2 py-1.5 text-left transition-colors',
              i === active
                ? 'border-violet-400 bg-violet-50 dark:bg-violet-950/40'
                : 'hover:bg-accent',
            )}
            data-testid="draw-suggestion"
          >
            <kbd className="mt-0.5 rounded border bg-muted px-1 text-[10px] text-muted-foreground">
              {i + 1}
            </kbd>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5 font-medium">
                {it.title}
                {i === 0 ? (
                  <span className="rounded bg-violet-600 px-1 text-[10px] font-normal text-white">
                    Suggested
                  </span>
                ) : null}
              </span>
              <span className="text-muted-foreground">{it.detail}</span>
            </span>
            {i === active ? (
              <CheckIcon className="mt-0.5 size-3.5 text-violet-600" aria-hidden />
            ) : null}
          </button>
        ))}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2 px-1 pt-2">{children}</div>
      ) : null}
      <div className="px-1 pt-1.5 text-[11px] text-muted-foreground">
        Hover to preview · 1–{items.length} or Enter to apply · Esc to discard
      </div>
    </div>
  );
}
