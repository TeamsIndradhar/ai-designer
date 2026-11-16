'use client';

import type { PatternPiece } from '@ai-designer/garment-model';
import {
  type BlendSpot,
  blendAcross,
  blendSpots,
  copyNotches,
  cornersToSquare,
  EDGE_LABELS,
  ensurePath,
  fitLength,
  linkedPieces,
  matchingCorner,
  matchSeamLength,
  movedOutline,
  nearestOnPath,
  notchesAlong,
  pairsOf,
  type SeamPair,
  type SeamRef,
  seamPoints,
  squareCorner,
  walkTransform,
} from '@ai-designer/pattern-model';
import { CheckCircle2Icon, FootprintsIcon, XIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { cn } from '@/lib/utils';

import { fmt, type Unit } from '../options';

import type { PieceChange } from './draw-tools';
import type { CadTool } from './tools';

/**
 * Match-seams tools (ADR-069): walk a seam along its partner, square corners, blend curves across
 * a seam. Like the drawing tools they point out what needs doing (markers with the angle or the
 * difference) and preview the fix before it is applied.
 */

type Pt = { x: number; y: number };

export const MATCH_TOOLS: ReadonlySet<CadTool> = new Set(['walk', 'square', 'blend']);

const edgeName = (n: string) => EDGE_LABELS[n]?.toLowerCase() ?? n.replaceAll('_', ' ');

export interface MatchToolsArgs {
  tool: CadTool;
  editable: boolean;
  linked: boolean;
  pieces: readonly PatternPiece[];
  pairs: readonly SeamPair[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  unit: Unit;
  onSelect: (id: string | null) => void;
  onChange: (change: PieceChange) => void;
}

interface Walk {
  ref: SeamRef;
  pair: SeamPair;
  s: number;
}

export function useMatchTools(a: MatchToolsArgs) {
  const { tool, pieces, pairs, offset, zoom, unit } = a;
  const active = MATCH_TOOLS.has(tool);
  const [walk, setWalk] = useState<Walk | null>(null);
  const [hover, setHover] = useState<SeamRef | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    setWalk(null);
    setHover(null);
    setHot(null);
    setNote(null);
  }, [tool]);
  const byId = (id: string) => pieces.find((p) => p.pieceId === id) ?? null;

  // Keep the walk's pair current after edits (lengths change).
  const pair = walk ? (pairs.find((p) => p.id === walk.pair.id) ?? null) : null;

  const seamAt = (p: Pt): SeamRef | null => {
    let best: { ref: SeamRef; d: number } | null = null;
    for (const piece of pieces) {
      const o = offset(piece);
      const path = ensurePath(piece);
      const n = nearestOnPath(path, { x: p.x - o.x, y: p.y - o.y });
      const edge = path[n.seg]?.seg;
      if (edge && n.d * zoom <= 9 && (!best || n.d < best.d))
        best = { ref: { pieceId: piece.pieceId, edge }, d: n.d };
    }
    return best?.ref ?? null;
  };

  const corners = useMemo(
    () =>
      tool === 'square'
        ? pieces.flatMap((piece) => cornersToSquare(piece).map((c) => ({ piece, c })))
        : [],
    [tool, pieces],
  );
  const spots = useMemo(
    () => (tool === 'blend' ? blendSpots(pieces, pairs) : []),
    [tool, pieces, pairs],
  );
  const markerPoints: { p: Pt; i: number }[] =
    tool === 'square'
      ? corners.map(({ piece, c }, i) => ({ p: add(c.point, offset(piece)), i }))
      : tool === 'blend'
        ? spots.flatMap((s, i) => {
            const A = byId(s.a.pieceId);
            const B = byId(s.b.pieceId);
            const pa = A ? ensurePath(A)[s.a.index] : null;
            const pb = B ? ensurePath(B)[s.b.index] : null;
            return [
              ...(A && pa ? [{ p: add(pa, offset(A)), i }] : []),
              ...(B && pb ? [{ p: add(pb, offset(B)), i }] : []),
            ];
          })
        : [];
  const markerAt = (p: Pt) => {
    let best: { i: number; d: number } | null = null;
    for (const m of markerPoints) {
      const d = Math.hypot(m.p.x - p.x, m.p.y - p.y) * zoom;
      if (d <= 14 && (!best || d < best.d)) best = { i: m.i, d };
    }
    return best?.i ?? null;
  };

  const squareChange = (i: number): PieceChange | null => {
    const item = corners[i];
    if (!item) return null;
    const fixed = squareCorner(item.piece, item.c.index);
    if (!fixed) return null;
    const upsert = [fixed];
    if (a.linked)
      for (const partner of linkedPieces(pieces, item.piece.pieceId)) {
        const line = item.c.line.replace('cf', 'cb').replace('front', 'back');
        const j =
          matchingCorner(partner, { curve: item.c.curve, line: item.c.line }) ??
          matchingCorner(partner, { curve: item.c.curve, line });
        const sq = j !== null ? squareCorner(partner, j) : null;
        if (sq) upsert.push(sq);
      }
    return {
      upsert,
      remove: [],
      label: `Square the ${edgeName(item.c.curve)} at the ${edgeName(item.c.line)} of ${item.piece.name}`,
    };
  };
  const blendChange = (i: number): PieceChange | null => {
    const s = spots[i];
    if (!s) return null;
    const res = blendAcross(pieces, s);
    if (!res) return null;
    return { upsert: [res.a, res.b], remove: [], label: `Blend the ${s.label.toLowerCase()}` };
  };
  const preview = useMemo(() => {
    if (hot === null) return null;
    return tool === 'square' ? squareChange(hot) : tool === 'blend' ? blendChange(hot) : null;
  }, [hot, tool, corners, spots, a.linked]);

  const applyAll = () => {
    if (tool === 'square') {
      let next = [...pieces];
      const touched = new Set<string>();
      for (const piece of pieces) {
        let cur = piece;
        for (let k = 0; k < 8; k++) {
          const c = cornersToSquare(cur)[0];
          if (!c) break;
          const f = squareCorner(cur, c.index);
          if (!f) break;
          cur = f;
          touched.add(piece.pieceId);
        }
        next = next.map((p) => (p.pieceId === piece.pieceId ? cur : p));
      }
      const upsert = next.filter((p) => touched.has(p.pieceId));
      if (upsert.length)
        a.onChange({ upsert, remove: [], label: `Square ${corners.length} corners` });
    } else if (tool === 'blend') {
      let cur = [...pieces];
      const touched = new Set<string>();
      for (let k = 0; k < 12; k++) {
        const s = blendSpots(cur, pairs)[0];
        if (!s) break;
        const r = blendAcross(cur, s);
        if (!r) break;
        cur = cur.map((p) =>
          p.pieceId === r.a.pieceId ? r.a : p.pieceId === r.b.pieceId ? r.b : p,
        );
        touched.add(r.a.pieceId).add(r.b.pieceId);
      }
      const upsert = cur.filter((p) => touched.has(p.pieceId));
      if (upsert.length)
        a.onChange({ upsert, remove: [], label: `Blend ${spots.length} curves across seams` });
    }
    setHot(null);
  };

  const down = (p: Pt): boolean => {
    if (!active) return false;
    if (tool === 'walk') {
      const ref = seamAt(p);
      if (!ref) {
        setWalk(null);
        return false;
      }
      const found = pairsOf(pairs, ref)[0];
      a.onSelect(ref.pieceId);
      if (!found) {
        setWalk(null);
        setNote(`The editor does not know which seam the ${edgeName(ref.edge)} is sewn to.`);
        return true;
      }
      setNote(null);
      setWalk({ ref, pair: found, s: 0 });
      return true;
    }
    if (!a.editable) return false;
    const i = markerAt(p);
    if (i === null) return false;
    const change = tool === 'square' ? squareChange(i) : blendChange(i);
    if (change) a.onChange(change);
    setHot(null);
    return true;
  };
  const move = (p: Pt) => {
    if (!active) return;
    if (tool === 'walk') setHover(seamAt(p));
    else setHot(markerAt(p));
  };
  const key = (k: string) => {
    if (!active) return false;
    if (k === 'escape' && (walk || note)) {
      setWalk(null);
      setNote(null);
      return true;
    }
    return false;
  };

  // ── walk geometry ──
  const other = (() => {
    if (!walk || !pair) return null;
    const mine = (r: SeamRef) => r.pieceId === walk.ref.pieceId && r.edge === walk.ref.edge;
    const inA = pair.a.some(mine);
    const theirs = inA ? pair.b : pair.a;
    const ours = inA ? pair.a : pair.b;
    return { inA, theirs, ours, single: theirs.length === 1 && ours.length === 1 };
  })();
  const walkLen = (() => {
    if (!walk) return 0;
    const piece = byId(walk.ref.pieceId);
    const sp = piece ? seamPoints(piece, walk.ref.edge) : null;
    if (!sp) return 0;
    let L = 0;
    for (let i = 1; i < sp.points.length; i++)
      L += Math.hypot(sp.points[i]!.x - sp.points[i - 1]!.x, sp.points[i]!.y - sp.points[i - 1]!.y);
    return L;
  })();
  const ghost = (() => {
    if (!walk || !other?.single) return null;
    const A = byId(walk.ref.pieceId);
    const B = byId(other.theirs[0]!.pieceId);
    if (!A || !B) return null;
    const f = walkTransform(A, walk.ref.edge, B, other.theirs[0]!.edge, walk.s);
    if (!f) return null;
    const o = offset(A);
    const sp = seamPoints(B, other.theirs[0]!.edge);
    return {
      outline: movedOutline(B, f).map((q) => add(q, o)),
      seam: (sp?.points ?? []).map((q) => add(f(q), o)),
      notches: B.notches
        .filter((n) => notchesAlong({ ...B, notches: [n] }, other.theirs[0]!.edge).length)
        .map((n) => add(f(n), o)),
      B,
    };
  })();

  const k = 1 / zoom;
  const fs = 12 * k;
  const highlight = (ref: SeamRef, color: string, width: number, key: string) => {
    const piece = byId(ref.pieceId);
    const sp = piece ? seamPoints(piece, ref.edge) : null;
    if (!piece || !sp) return null;
    const o = offset(piece);
    return (
      <polyline
        key={key}
        points={sp.points.map((q) => `${q.x + o.x},${q.y + o.y}`).join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  };

  const svg: ReactNode = !active ? null : (
    <g pointerEvents="none" data-testid="match-layer">
      {tool === 'walk' &&
      hover &&
      (!walk || hover.edge !== walk.ref.edge || hover.pieceId !== walk.ref.pieceId)
        ? highlight(hover, '#fb923c', 2.5, 'hover')
        : null}
      {walk && pair && other
        ? [
            ...other.ours.map((r, i) => highlight(r, '#ea580c', 4, `o${i}`)),
            ...other.theirs.map((r, i) => highlight(r, '#16a34a', 4, `t${i}`)),
          ]
        : null}
      {ghost ? (
        <g data-testid="walk-ghost">
          <polygon
            points={ghost.outline.map((q) => `${q.x},${q.y}`).join(' ')}
            fill="#16a34a"
            fillOpacity={0.08}
            stroke="#16a34a"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={ghost.seam.map((q) => `${q.x},${q.y}`).join(' ')}
            fill="none"
            stroke="#16a34a"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
          />
          {ghost.notches.map((n, i) => (
            <circle key={i} cx={n.x} cy={n.y} r={4 * k} fill="#16a34a" />
          ))}
        </g>
      ) : null}
      {preview
        ? preview.upsert.map((p) => {
            const orig = byId(p.pieceId);
            const o = orig ? offset(orig) : { x: 0, y: 0 };
            return (
              <polygon
                key={p.pieceId}
                transform={`translate(${o.x} ${o.y})`}
                points={p.outline.map((q) => `${q.x},${q.y}`).join(' ')}
                fill="none"
                stroke="#7c3aed"
                strokeWidth={2}
                strokeDasharray="5 3"
                vectorEffect="non-scaling-stroke"
              />
            );
          })
        : null}
      {markerPoints.map((m, j) => {
        const label = tool === 'square' ? `${corners[m.i]!.c.angle}°` : `${spots[m.i]!.kink}° kink`;
        const on = hot === m.i;
        return (
          <g key={j} data-testid={tool === 'square' ? 'corner-marker' : 'blend-marker'}>
            <circle
              cx={m.p.x}
              cy={m.p.y}
              r={(on ? 8 : 6) * k}
              fill={on ? '#7c3aed' : '#fff'}
              fillOpacity={on ? 0.25 : 1}
              stroke={tool === 'square' ? '#ea580c' : '#7c3aed'}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={m.p.x + 9 * k}
              y={m.p.y - 9 * k}
              fontSize={fs}
              fill={tool === 'square' ? '#c2410c' : '#6d28d9'}
              fontWeight={600}
            >
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );

  // ── panel ──
  let panel: ReactNode = null;
  if (active && tool === 'walk' && walk && pair && other) {
    const A = byId(walk.ref.pieceId)!;
    const names = (refs: SeamRef[]) =>
      refs.map((r) => `${byId(r.pieceId)?.name ?? '?'} ${edgeName(r.edge)}`).join(' + ');
    const len = (refs: SeamRef[]) => (refs === pair.a ? pair.lengthA : pair.lengthB);
    const ok = pair.status === 'ok';
    const theirsPiece = other.single ? byId(other.theirs[0]!.pieceId) : null;
    const nOurs = other.single ? notchesAlong(A, walk.ref.edge) : [];
    const nTheirs = theirsPiece ? notchesAlong(theirsPiece, other.theirs[0]!.edge) : [];
    const lined = nOurs.filter((d) => nTheirs.some((t) => Math.abs(t - d) < 3)).length;
    const matchTo = (side: 'a' | 'b') => {
      const ref = (side === 'a' ? pair.a : pair.b)[0]!;
      const piece = byId(ref.pieceId)!;
      a.onChange({
        upsert: [matchSeamLength(piece, ref.edge, fitLength(pair, side))],
        remove: [],
        label: `Match the ${pair.label.toLowerCase()}: change ${piece.name}`,
      });
    };
    const copyTo = (to: SeamRef, from: SeamRef) => {
      const res = copyNotches(byId(from.pieceId)!, from.edge, byId(to.pieceId)!, to.edge);
      if (res.added)
        a.onChange({
          upsert: [res.piece],
          remove: [],
          label: `Copy ${res.added} notch${res.added > 1 ? 'es' : ''} to ${byId(to.pieceId)!.name}`,
        });
      else setNote('Those notches are already there.');
    };
    const theirSide: 'a' | 'b' = other.inA ? 'b' : 'a';
    const ourSide: 'a' | 'b' = other.inA ? 'a' : 'b';
    panel = (
      <Card testId="walk-panel" onClose={() => setWalk(null)}>
        <div className="flex items-center gap-2 font-medium">
          <FootprintsIcon className="size-3.5 text-emerald-600" aria-hidden />
          {pair.label}
          <span
            className={cn(
              'ml-auto rounded px-1.5 text-[11px]',
              ok
                ? 'bg-emerald-100 text-emerald-800'
                : pair.status === 'warning'
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-red-100 text-red-800',
            )}
            data-testid="walk-status"
          >
            {ok ? 'They fit' : pair.status === 'warning' ? 'Check' : 'Does not fit'}
          </span>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-x-3 text-[12px]">
          <span className="text-orange-700">{names(other.ours)}</span>
          <span className="tabular-nums">
            {fmt(len(other.ours), unit)} {unit}
          </span>
          <span className="text-emerald-700">{names(other.theirs)}</span>
          <span className="tabular-nums">
            {fmt(len(other.theirs), unit)} {unit}
          </span>
        </div>
        <p className="text-[12px] text-muted-foreground" data-testid="walk-difference">
          Difference {fmt(Math.abs(pair.difference), unit)} {unit}
          {pair.range[0] === -pair.range[1]
            ? ` (fits within ±${fmt(pair.range[1], unit)} ${unit})`
            : ` (fits between ${fmt(pair.range[0], unit)} and ${fmt(pair.range[1], unit)} ${unit})`}
          . {pair.hint}
        </p>
        {other.single ? (
          <>
            <label className="flex items-center gap-2 text-[12px]">
              Walk
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.round(walkLen))}
                value={Math.round(walk.s)}
                onChange={(e) => setWalk({ ...walk, s: Number(e.target.value) })}
                className="flex-1"
                aria-label="Walk along the seam"
                data-testid="walk-slider"
              />
              <span className="w-14 text-right tabular-nums">{fmt(walk.s, unit)}</span>
            </label>
            <p className="text-[12px]" data-testid="walk-notches">
              Notches: {nOurs.length} here, {nTheirs.length} on the other
              {nOurs.length || nTheirs.length
                ? ` — ${lined === Math.max(nOurs.length, nTheirs.length) ? 'they line up' : `${Math.max(nOurs.length, nTheirs.length) - lined} not lined up`}`
                : ''}
            </p>
            {a.editable ? (
              <div className="flex flex-wrap gap-1">
                {!ok ? (
                  <>
                    <PanelButton
                      primary
                      onClick={() => matchTo(theirSide)}
                      testId="walk-match-other"
                    >
                      Make {byId(other.theirs[0]!.pieceId)?.name} match
                    </PanelButton>
                    <PanelButton onClick={() => matchTo(ourSide)} testId="walk-match-this">
                      Make {A.name} match
                    </PanelButton>
                  </>
                ) : null}
                {nOurs.length ? (
                  <PanelButton
                    onClick={() => copyTo(other.theirs[0]!, walk.ref)}
                    testId="walk-copy-notches"
                  >
                    Copy notches → {byId(other.theirs[0]!.pieceId)?.name}
                  </PanelButton>
                ) : null}
                {nTheirs.length ? (
                  <PanelButton onClick={() => copyTo(walk.ref, other.theirs[0]!)}>
                    Copy notches → {A.name}
                  </PanelButton>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-[12px] text-muted-foreground">
            Several pieces make up this seam, so it is compared as a whole.
          </p>
        )}
      </Card>
    );
  } else if (active && (tool === 'square' || tool === 'blend')) {
    const n = tool === 'square' ? corners.length : spots.length;
    panel = (
      <Card testId="match-summary">
        {n ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {tool === 'square'
                ? `${n} corner${n > 1 ? 's are' : ' is'} not square (curves should meet a seam at 90°).`
                : `${n} curve${n > 1 ? 's kink' : ' kinks'} where pieces are sewn together.`}{' '}
              <span className="text-muted-foreground">
                Hover a marker to preview, click to fix.
              </span>
            </span>
            {a.editable ? (
              <PanelButton primary onClick={applyAll} testId="match-fix-all">
                {tool === 'square' ? 'Square all' : 'Blend all'}
              </PanelButton>
            ) : null}
          </div>
        ) : (
          <span className="flex items-center gap-1.5 text-emerald-700" data-testid="match-all-good">
            <CheckCircle2Icon className="size-3.5" aria-hidden />
            {tool === 'square'
              ? 'All corners are square.'
              : 'Curves run smoothly across the seams.'}
          </span>
        )}
      </Card>
    );
  } else if (active && tool === 'walk') {
    panel = (
      <Card testId="match-summary">
        {note ?? 'Click a seam: its partner lights up, and you can walk one along the other.'}
      </Card>
    );
  }

  return { down, move, key, svg, panel, busy: !!walk || !!note };
}

const add = (p: Pt, o: Pt): Pt => ({ x: p.x + o.x, y: p.y + o.y });

function Card({
  children,
  testId,
  onClose,
}: {
  children: ReactNode;
  testId: string;
  onClose?: () => void;
}) {
  return (
    <div
      className="absolute top-2 right-2 z-20 flex w-[min(440px,calc(100%-32px))] flex-col gap-1.5 rounded-lg border bg-background p-2 text-[12px] shadow-lg"
      data-testid={testId}
    >
      {onClose ? (
        <button
          type="button"
          className="absolute top-1.5 right-1.5 rounded p-0.5 text-muted-foreground hover:bg-accent"
          onClick={onClose}
          aria-label="Close"
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
      {children}
    </div>
  );
}

function PanelButton({
  children,
  onClick,
  primary,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'h-6 rounded-md border px-2 text-[12px]',
        primary ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent',
      )}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

export type { BlendSpot };
