'use client';

import {
  type AccessoryClass,
  type Material,
  MOTIF_LABEL,
  newTrimId,
  type PatternMarking,
  type PatternPiece,
  type Trim,
  TRIM_CATALOG,
  trimSchema,
} from '@ai-designer/garment-model';
import {
  isMask,
  markGroups,
  markingAt,
  pocketLinks,
  pointInPolygon,
  seamPoints,
  trimLine,
} from '@ai-designer/pattern-model';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';

import type { PieceChange } from './draw-tools';
import { useSketch } from './sketch-store';
import type { CadTool } from './tools';

/**
 * Masking pencil and eraser: what was chosen in the sidebar is put down anywhere on a piece. A click
 * puts a button, an eyelet, a patch or a label right there; lace and ribbon are drawn freely, or
 * follow a whole edge when it is clicked. Something already there is dragged to another place.
 */

type Pt = { x: number; y: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const r1 = (n: number) => Math.round(n * 10) / 10;
const rp = (p: Pt): Pt => ({ x: r1(p.x), y: r1(p.y) });
/** What is being placed or is there already, and what is picked: clear on any fabric colour. */
const LIT = '#e6007a';
const PICKED = '#ff8a00';
/** The pattern piece that belongs to what is picked (a pocket). */
const PARTNER = '#0066ff';
/** A piece holds at most this many marks. */
const MAX_MARKS = 80;

/** "11 mm, 4 holes" → 11; "8 × 5 cm" → 80 and 50. */
function sizesIn(text: string | null | undefined): [number | null, number | null] {
  const t = text ?? '';
  const two = /(\d+(?:[.,]\d+)?)\s*(?:mm|cm)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm)/i.exec(t);
  const one = /(\d+(?:[.,]\d+)?)\s*(mm|cm)/i.exec(t);
  const mm = (n: string, unit: string) => {
    const v = Number(n.replace(',', '.')) * (unit.toLowerCase() === 'cm' ? 10 : 1);
    return v >= 2 && v <= 1000 ? v : null;
  };
  if (two) return [mm(two[1]!, two[3]!), mm(two[2]!, two[3]!)];
  return one ? [mm(one[1]!, one[2]!), null] : [null, null];
}

/** How big a mask of this kind is: from its material's size, else the usual one (mm). */
function maskSize(cls: AccessoryClass | null, material: Material | null) {
  const [w, h] = sizesIn(material?.size);
  const mark = cls?.mark ?? null;
  return {
    box:
      mark === 'motif'
        ? { w: w ?? 80, h: h ?? w ?? 80 }
        : mark === 'label'
          ? { w: w ?? 40, h: h ?? (w ? w / 2 : 20) }
          : null,
    round: mark === 'button' ? (w ?? 11) : mark === 'hole' ? (w ?? 5) : null,
  };
}

/** The mark of an accessory with its middle at a point of the piece; null for lace (a trim). */
export function maskMark(
  cls: AccessoryClass,
  material: Material | null,
  at: Pt,
  area?: { w: number; h: number } | null,
): PatternMarking | null {
  const { box, round } = maskSize(cls, material);
  const made = material ? { materialId: material.id } : {};
  if (round) {
    const size = `Ø ${r1(round / 10)} cm`;
    return cls.mark === 'button'
      ? { kind: 'button', points: [rp(at)], label: `button ${size}, masked`, ...made }
      : { kind: 'drill', points: [rp(at)], label: `eyelet ${size}`, ...made };
  }
  if (!box) return null;
  const { w, h } = area ?? box;
  const label = cls.markLabel ?? 'patch';
  return {
    kind: 'placement',
    points: [
      { x: at.x - w / 2, y: at.y - h / 2 },
      { x: at.x + w / 2, y: at.y - h / 2 },
      { x: at.x + w / 2, y: at.y + h / 2 },
      { x: at.x - w / 2, y: at.y + h / 2 },
      { x: at.x - w / 2, y: at.y - h / 2 },
    ].map(rp),
    label: cls.mark === 'motif' && !MOTIF_LABEL.test(label) ? 'patch' : label,
    ...made,
  };
}

/** The drawn line without jitter: points a little apart, each averaged with its neighbours. */
function smooth(raw: readonly Pt[], gap: number): Pt[] {
  const pts = raw.filter((p, i) => i === 0 || i === raw.length - 1 || dist(p, raw[i - 1]!) > 0.01);
  const out: Pt[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1]!, p) >= gap) out.push(p);
  const last = pts[pts.length - 1]!;
  if (out.length > 1) out[out.length - 1] = last;
  else if (dist(out[0]!, last) > 0.5) out.push(last);
  return out.map((p, i) => {
    const a = out[i - 1];
    const b = out[i + 1];
    return a && b ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 } : p;
  });
}

const toLine = (p: Pt, line: readonly Pt[]): number => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = Math.min(
      1,
      Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2),
    );
    best = Math.min(best, dist(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  }
  return best;
};

export interface MaskToolsArgs {
  tool: CadTool;
  onTool: (t: CadTool) => void;
  editable: boolean;
  pieces: readonly PatternPiece[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  onChange: (change: PieceChange) => void;
  trims: readonly Trim[];
  onTrims?: (next: Trim[], label: string) => void;
  materials: readonly Material[];
  /** The piece picked on the canvas: a pocket shows its place too. */
  selectedId: string | null;
}

interface Drag {
  pieceId: string;
  /** The mark, with the buttonhole next to a button. */
  indexes: number[];
  from: Pt;
  by: Pt;
}

export function useMaskTools(a: MaskToolsArgs) {
  const { tool, pieces, offset, zoom } = a;
  const active = a.editable && (tool === 'mask' || tool === 'mask-erase');
  const sk = useSketch();
  const cls = sk.maskClass;
  const material = cls
    ? (a.materials.find((m) => m.id === sk.markMaterial[cls.mark]) ?? null)
    : null;
  const name = material?.name ?? cls?.label ?? '';
  const stroke = useRef<{ piece: PatternPiece; points: Pt[] } | null>(null);
  const [live, setLive] = useState<Pt[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [at, setAt] = useState<Pt | null>(null);
  /** Not on the other half of the piece or its mirror image. */
  const [oneSide, setOneSide] = useState(false);
  useEffect(() => {
    stroke.current = null;
    setLive(null);
    setDrag(null);
    setAt(null);
  }, [tool]);

  const local = (piece: PatternPiece, p: Pt): Pt => {
    const o = offset(piece);
    return { x: p.x - o.x, y: p.y - o.y };
  };
  const pieceAt = (p: Pt) =>
    [...pieces].reverse().find((x) => pointInPolygon(local(x, p), x.outline)) ?? null;

  // What the pencil puts down, at its real size.
  const mark = cls?.mark ?? null;
  const { box, round } = maskSize(cls, material);

  /** A mark already there, under the pointer. */
  const markAt = (p: Pt): { piece: PatternPiece; index: number } | null => {
    for (const piece of pieces) {
      const q = local(piece, p);
      const marks = piece.markings ?? [];
      const near = markingAt(piece, q, Math.max(8 / zoom, 5), ['button', 'drill', 'placement']);
      if (near !== null && (isMask(marks[near]!) || marks[near]!.kind === 'button'))
        return { piece, index: near };
      const inside = marks.findLastIndex(
        (m) => m.kind === 'placement' && isMask(m) && pointInPolygon(q, m.points),
      );
      if (inside >= 0) return { piece, index: inside };
    }
    return null;
  };
  const trimAt = (p: Pt): Trim | null =>
    [...a.trims].reverse().find((t) => {
      const piece = pieces.find((x) => x.pieceId === t.pieceId);
      if (!piece) return false;
      const line = trimLine(piece, t);
      return (
        toLine(local(piece, p), t.closed ? [...line, line[0]!] : line) <
        Math.max(8 / zoom, t.widthMm)
      );
    }) ?? null;
  /** A button with its buttonhole. */
  const together = (piece: PatternPiece, index: number): number[] => {
    const marks = piece.markings ?? [];
    const m = marks[index]!;
    if (m.kind !== 'button') return [index];
    return [
      index,
      ...marks.flatMap((x, i) =>
        x.kind === 'buttonhole' && x.points.some((q) => dist(q, m.points[0]!) < 5) ? [i] : [],
      ),
    ];
  };
  const save = (piece: PatternPiece, markings: PatternMarking[], label: string) =>
    a.onChange({
      upsert: [{ ...piece, markings, source: 'user', status: 'needs_review' }],
      remove: [],
      label,
    });

  const addMark = (piece: PatternPiece, m: PatternMarking) => {
    const marks = piece.markings ?? [];
    if (marks.length >= MAX_MARKS) {
      toast.info(`${piece.name} has ${MAX_MARKS} marks already, the most a piece can hold.`);
      return;
    }
    save(
      piece,
      [...marks, { ...m, ...(oneSide ? { oneSide: true } : {}) }],
      `Mask ${name} on ${piece.name}`,
    );
  };
  const putAt = (piece: PatternPiece, q: Pt) => {
    const m = cls ? maskMark(cls, material, q) : null;
    if (m) addMark(piece, m);
  };
  const putBox = (piece: PatternPiece, x: number, y: number, bw: number, bh: number) => {
    const m = cls
      ? maskMark(cls, material, { x: x + bw / 2, y: y + bh / 2 }, { w: bw, h: bh })
      : null;
    if (m) addMark(piece, m);
  };
  const addTrim = (piece: PatternPiece, line: Pick<Trim, 'edge' | 'points' | 'closed'>) => {
    const t = trimSchema.parse({
      id: newTrimId(),
      kind: sk.trimKind,
      widthMm: sk.trimWidthMm,
      color: material?.color ?? sk.trimColor,
      ...(material
        ? { source: 'bought' as const, materialId: material.id, name: material.name }
        : {}),
      createdAt: new Date().toISOString(),
      pieceId: piece.pieceId,
      ...line,
    });
    a.onTrims?.(
      [...a.trims, t],
      `Mask ${name || TRIM_CATALOG[sk.trimKind].label} on ${piece.name}`,
    );
  };
  /** The edge of a piece under the pointer. */
  const edgeAt = (p: Pt) => {
    let best: { piece: PatternPiece; edge: string; points: Pt[]; d: number } | null = null;
    for (const piece of pieces) {
      const q = local(piece, p);
      for (const edge of new Set((piece.edges ?? []).map((e) => e.name))) {
        const points = seamPoints(piece, edge)?.points;
        if (!points || points.length < 2) continue;
        const d = toLine(q, points);
        if (d * zoom <= 10 && (!best || d < best.d)) best = { piece, edge, points, d };
      }
    }
    return best as { piece: PatternPiece; edge: string; points: Pt[]; d: number } | null;
  };

  const down = (p: Pt): boolean => {
    if (!active) return false;
    if (tool === 'mask-erase') {
      const hit = markAt(p);
      if (hit) {
        const gone = new Set(together(hit.piece, hit.index));
        save(
          hit.piece,
          (hit.piece.markings ?? []).filter((_, i) => !gone.has(i)),
          `Erase a mask from ${hit.piece.name}`,
        );
        return true;
      }
      const t = trimAt(p);
      if (t)
        a.onTrims?.(
          a.trims.filter((x) => x.id !== t.id),
          `Erase ${t.name || TRIM_CATALOG[t.kind].label.toLowerCase()}`,
        );
      return !!t || !!pieceAt(p);
    }
    // Lace may cross what is there; anything else is picked up and moved.
    const hit = mark === 'trim' ? null : markAt(p);
    if (hit) {
      setDrag({
        pieceId: hit.piece.pieceId,
        indexes: together(hit.piece, hit.index),
        from: p,
        by: { x: 0, y: 0 },
      });
      return true;
    }
    const piece = pieceAt(p) ?? (mark === 'trim' ? (edgeAt(p)?.piece ?? null) : null);
    if (!piece) return false;
    if (!cls) {
      toast.info('First choose in the sidebar what to put on the garment.');
      return true;
    }
    stroke.current = { piece, points: [p] };
    setLive([p]);
    return true;
  };

  const move = (p: Pt, buttons: number): boolean => {
    if (!active) return false;
    setAt(p);
    if (!(buttons & 1)) return false;
    if (drag) {
      setDrag({ ...drag, by: { x: p.x - drag.from.x, y: p.y - drag.from.y } });
      return true;
    }
    if (!stroke.current) return false;
    const pts = stroke.current.points;
    if (dist(pts[pts.length - 1]!, p) * zoom >= 1) {
      pts.push(p);
      setLive([...pts]);
    }
    return true;
  };

  const up = (): boolean => {
    if (!active) return false;
    if (drag) {
      const piece = pieces.find((x) => x.pieceId === drag.pieceId);
      const d = drag;
      setDrag(null);
      if (!piece || Math.hypot(d.by.x, d.by.y) * zoom < 3) return true;
      const own = new Set(d.indexes);
      const moved = (piece.markings ?? []).map((m, i) =>
        own.has(i)
          ? { ...m, points: m.points.map((q) => rp({ x: q.x + d.by.x, y: q.y + d.by.y })) }
          : m,
      );
      const pts = moved[d.indexes[0]!]!.points;
      const middle = {
        x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2,
        y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2,
      };
      if (!pointInPolygon(middle, piece.outline)) {
        toast.info(`Keep it on ${piece.name}. To remove it, use the eraser.`);
        return true;
      }
      save(piece, moved, `Move a mask on ${piece.name}`);
      return true;
    }
    const s = stroke.current;
    if (!s) return false;
    stroke.current = null;
    setLive(null);
    const first = s.points[0]!;
    const last = s.points[s.points.length - 1]!;
    const xs = s.points.map((q) => q.x);
    const ys = s.points.map((q) => q.y);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    const clicked = Math.max(spanX, spanY) * zoom < 5;
    if (mark === 'trim') {
      if (clicked) {
        const e = edgeAt(first);
        if (e)
          addTrim(e.piece, {
            edge: e.edge,
            points: e.points.slice(0, 1500).map(rp),
            closed: false,
          });
        else
          toast.info(`Draw where the ${name.toLowerCase()} goes, or click an edge of the piece.`);
        return true;
      }
      const pts = smooth(
        s.points.map((q) => local(s.piece, q)),
        Math.max(1, 2 / zoom),
      ).filter((q) => pointInPolygon(q, s.piece.outline));
      if (pts.length < 2) return true;
      const closed =
        pts.length >= 8 && dist(pts[0]!, pts[pts.length - 1]!) < Math.max(8, 12 / zoom);
      addTrim(s.piece, { edge: null, points: pts.slice(0, 1500).map(rp), closed });
      return true;
    }
    // A patch, embroidery or label drawn as an area takes that size; a click its usual one.
    if (box && !clicked && spanX >= 8 && spanY >= 8) {
      const o = local(s.piece, { x: Math.min(...xs), y: Math.min(...ys) });
      putBox(s.piece, o.x, o.y, spanX, spanY);
      return true;
    }
    const q = local(s.piece, last);
    if (pointInPolygon(q, s.piece.outline)) putAt(s.piece, q);
    return true;
  };

  // ── on the canvas ──
  const violet = { stroke: LIT, strokeWidth: 3, vectorEffect: 'non-scaling-stroke' as const };
  const ghost = (c: Pt): ReactNode =>
    round ? (
      <circle
        cx={c.x}
        cy={c.y}
        r={Math.max(round / 2, 6 / zoom)}
        fill={LIT}
        fillOpacity={0.35}
        {...violet}
      />
    ) : box ? (
      <rect
        x={c.x - box.w / 2}
        y={c.y - box.h / 2}
        width={box.w}
        height={box.h}
        fill={LIT}
        fillOpacity={0.25}
        {...violet}
      />
    ) : null;
  const dragged = drag ? pieces.find((x) => x.pieceId === drag.pieceId) : null;
  /** A glow round what is on the garment: the picked one strong, the rest while masking. */
  const glow = (
    key: string,
    points: readonly Pt[],
    o: Pt,
    picked: boolean,
    wide = 0,
  ): ReactNode => {
    const line = {
      stroke: picked ? PICKED : LIT,
      strokeOpacity: picked ? 0.9 : 0.45,
      ...(picked ? { 'data-testid': 'mask-picked' } : {}),
    };
    return points.length === 1 ? (
      <circle
        key={key}
        cx={points[0]!.x + o.x}
        cy={points[0]!.y + o.y}
        r={Math.max(8, (picked ? 11 : 8) / zoom)}
        fill={picked ? PICKED : LIT}
        fillOpacity={picked ? 0.35 : 0.15}
        strokeWidth={(picked ? 3 : 2) / zoom}
        {...line}
      />
    ) : (
      <polyline
        key={key}
        points={points.map((q) => `${q.x + o.x},${q.y + o.y}`).join(' ')}
        fill="none"
        strokeWidth={wide + (picked ? 8 : 4) / zoom}
        strokeLinejoin="round"
        strokeLinecap="round"
        {...line}
        {...(wide ? { strokeOpacity: picked ? 0.55 : 0.25 } : {})}
      />
    );
  };
  const glows: ReactNode[] = [];
  for (const piece of pieces) {
    const o = offset(piece);
    const marks = piece.markings ?? [];
    const group = sk.selectedMark
      ? markGroups(piece).find((g) => g.key === sk.selectedMark)
      : undefined;
    marks.forEach((m, i) => {
      const picked = !!group?.indexes.includes(i);
      if (picked || (active && isMask(m)))
        glows.push(glow(`${piece.pieceId}-${i}`, m.points, o, picked));
    });
    for (const t of a.trims.filter((x) => x.pieceId === piece.pieceId)) {
      const picked = sk.selectedTrim === t.id;
      if (!picked && !active) continue;
      const line = trimLine(piece, t);
      glows.push(glow(t.id, t.closed ? [...line, line[0]!] : line, o, picked, t.widthMm));
    }
  }
  // A pocket: its pattern piece in blue, its place on the garment in orange, and a line between.
  const links = useMemo(() => pocketLinks(pieces), [pieces]);
  const joined: ReactNode[] = [];
  for (const l of links) {
    const pocket = pieces.find((x) => x.pieceId === l.pocketId);
    const base = pieces.find((x) => x.pieceId === l.pieceId);
    const m = base?.markings?.[l.index];
    if (!pocket || !base || !m) continue;
    const picked =
      !!sk.selectedMark &&
      markGroups(base).some((g) => g.key === sk.selectedMark && g.indexes.includes(l.index));
    if (!picked && a.selectedId !== l.pocketId) continue;
    const po = offset(pocket);
    const bo = offset(base);
    const outline = pocket.outline.map((q) => ({ x: q.x + po.x, y: q.y + po.y }));
    const place = m.points.map((q) => ({ x: q.x + bo.x, y: q.y + bo.y }));
    const middle = (ps: readonly Pt[]): Pt => ({
      x: (Math.min(...ps.map((q) => q.x)) + Math.max(...ps.map((q) => q.x))) / 2,
      y: (Math.min(...ps.map((q) => q.y)) + Math.max(...ps.map((q) => q.y))) / 2,
    });
    const from = middle(outline);
    const to = middle(place);
    const tag = (at: Pt, text: string, color: string) => (
      <text
        x={at.x}
        y={at.y}
        textAnchor="middle"
        fontSize={12 / zoom}
        fontWeight={700}
        fill={color}
        stroke="#ffffff"
        strokeWidth={4 / zoom}
        paintOrder="stroke"
      >
        {text}
      </text>
    );
    joined.push(
      <g key={`${l.pieceId}-${l.index}`} data-testid="pocket-link">
        <polygon
          points={outline.map((q) => `${q.x},${q.y}`).join(' ')}
          fill={PARTNER}
          fillOpacity={0.18}
          stroke={PARTNER}
          strokeWidth={4 / zoom}
        />
        {picked ? null : glow(`${l.pieceId}-place`, m.points, bo, true)}
        <line
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke={PARTNER}
          strokeWidth={2 / zoom}
          strokeDasharray={`${8 / zoom} ${5 / zoom}`}
        />
        <circle cx={to.x} cy={to.y} r={5 / zoom} fill={PICKED} />
        {tag({ x: from.x, y: from.y - 8 / zoom }, `${pocket.name}: pattern`, PARTNER)}
        {tag({ x: to.x, y: to.y - 12 / zoom }, `Goes here, on ${base.name}`, '#b45309')}
      </g>,
    );
  }
  const svg: ReactNode = (
    <g pointerEvents="none" data-testid="mask-layer">
      {glows}
      {joined}
      {!active ? null : live && mark === 'trim' ? (
        <polyline
          points={live.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="none"
          stroke={LIT}
          strokeWidth={Math.max(sk.trimWidthMm, 5 / zoom)}
          strokeOpacity={0.6}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : live && box && live.length > 2 ? (
        <rect
          x={Math.min(...live.map((q) => q.x))}
          y={Math.min(...live.map((q) => q.y))}
          width={Math.max(...live.map((q) => q.x)) - Math.min(...live.map((q) => q.x))}
          height={Math.max(...live.map((q) => q.y)) - Math.min(...live.map((q) => q.y))}
          fill={LIT}
          fillOpacity={0.25}
          {...violet}
        />
      ) : tool === 'mask' && at && cls && !drag && pieceAt(at) ? (
        ghost(at)
      ) : null}
      {drag && dragged
        ? drag.indexes.map((i) => {
            const m = dragged.markings?.[i];
            const o = offset(dragged);
            if (!m) return null;
            const pts = m.points.map((q) => ({
              x: q.x + o.x + drag.by.x,
              y: q.y + o.y + drag.by.y,
            }));
            return pts.length === 1 ? (
              <circle
                key={i}
                cx={pts[0]!.x}
                cy={pts[0]!.y}
                r={Math.max(6, 7 / zoom)}
                fill={LIT}
                fillOpacity={0.35}
                {...violet}
              />
            ) : (
              <polyline
                key={i}
                points={pts.map((q) => `${q.x},${q.y}`).join(' ')}
                fill="none"
                {...violet}
              />
            );
          })
        : null}
    </g>
  );

  const hint =
    tool === 'mask-erase'
      ? 'Click what to take off the garment.'
      : !cls
        ? 'Choose in the sidebar what to put on the garment.'
        : mark === 'trim'
          ? `${name}: draw it anywhere on the pattern, or click an edge.`
          : box
            ? `${name}: click where it goes, or draw its area. Drag one to move it.`
            : `${name}: click anywhere on the pattern. Drag one to move it.`;
  const panel: ReactNode = !active ? null : (
    <div
      className="absolute top-8 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-md border bg-background/95 py-1 pr-1 pl-3 text-[12px] shadow-sm"
      data-testid="mask-bar"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span>{hint}</span>
      {tool === 'mask' && cls && mark !== 'trim' ? (
        <label className="flex items-center gap-1 whitespace-nowrap">
          <input
            type="checkbox"
            checked={oneSide}
            onChange={(e) => setOneSide(e.target.checked)}
            data-testid="mask-one-side"
          />
          This side only
        </label>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-[11px]"
        onClick={() => a.onTool(tool === 'mask' ? 'mask-erase' : 'mask')}
        data-testid="mask-switch"
      >
        {tool === 'mask' ? 'Eraser' : 'Pencil'}
      </Button>
      <Button
        size="sm"
        className="h-7 px-2 text-[11px]"
        onClick={() => a.onTool('select')}
        data-testid="mask-done"
      >
        Done
      </Button>
    </div>
  );
  return { down, move, up, svg, panel };
}
