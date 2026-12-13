'use client';

import { createPatternPieceId, type PatternPiece } from '@ai-designer/garment-model';
import {
  addDart,
  addExtension,
  addFullness,
  addPleat,
  dartsOf,
  dartToGathers,
  EDGE_LABELS,
  easeSeam,
  ensurePath,
  type ExtensionKind,
  facingDepth,
  makeFacing,
  moveDart,
  nearestOnPath,
  pairsOf,
  pieceBounds,
  type PleatKind,
  pointInPolygon,
  polygonCentroid,
  removeDart,
  resizeDart,
  type SeamPair,
  seamLength,
  seamPoints,
  uniqueName,
} from '@ai-designer/pattern-model';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { fmt, type Unit } from '../options';

import { type PieceChange, SuggestionCard } from './draw-tools';
import type { CadTool } from './tools';

/**
 * Construction tools (ADR-070): darts, pleats, fullness, facings, extensions and ease. Each tool
 * works from one click — on a seam, a dart or a spot on the piece — and answers with a card of
 * ready-made choices (best first, preview on hover) plus the number to adjust when wanted.
 */

type Pt = { x: number; y: number };

export const CONSTRUCT_TOOLS: ReadonlySet<CadTool> = new Set([
  'dart',
  'pleat',
  'fullness',
  'facing',
  'extension',
  'ease',
]);

const edgeName = (n: string) => EDGE_LABELS[n]?.toLowerCase() ?? n.replaceAll('_', ' ');
const cm = (mm: number) => `${Math.round(mm) / 10} cm`;

interface Choice {
  title: string;
  detail: string;
  /** Builds the change (ids stable for previews when `preview`). */
  make: (preview: boolean) => PieceChange | null;
  /** After picking: wait for a click on a seam (move / split a dart). */
  then?: 'move' | 'split';
}

interface Target {
  pieceId: string;
  /** Where the user clicked (piece coordinates). */
  at: Pt;
  edge: string | null;
  dart: number | null;
}

export interface ConstructToolsArgs {
  tool: CadTool;
  editable: boolean;
  pieces: readonly PatternPiece[];
  pairs: readonly SeamPair[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  unit: Unit;
  onSelect: (id: string | null) => void;
  onChange: (change: PieceChange) => void;
  visible: { x0: number; x1: number };
}

export function useConstructTools(a: ConstructToolsArgs) {
  const { tool, pieces, pairs, offset, zoom, unit } = a;
  const active = CONSTRUCT_TOOLS.has(tool) && a.editable;
  const [target, setTarget] = useState<Target | null>(null);
  const [choice, setChoice] = useState(0);
  const [amount, setAmount] = useState<number | null>(null);
  const [slashes, setSlashes] = useState(3);
  const [pending, setPending] = useState<{
    pieceId: string;
    dart: number;
    fraction: number;
  } | null>(null);
  const [hoverAt, setHoverAt] = useState<{ pieceId: string; at: Pt; edge: string | null } | null>(
    null,
  );
  useEffect(() => {
    setTarget(null);
    setPending(null);
    setHoverAt(null);
    setAmount(null);
  }, [tool]);
  const byId = (id: string) => pieces.find((p) => p.pieceId === id) ?? null;

  /** What is under a canvas point: a dart, else a seam, else just a spot on a piece. */
  const hit = (p: Pt): Target | null => {
    for (const piece of pieces) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      for (const d of dartsOf(piece)) {
        const near = (q: Pt, r: Pt) => {
          const ab = { x: r.x - q.x, y: r.y - q.y };
          const L2 = ab.x * ab.x + ab.y * ab.y || 1;
          const t = Math.min(
            1,
            Math.max(0, ((local.x - q.x) * ab.x + (local.y - q.y) * ab.y) / L2),
          );
          return Math.hypot(q.x + ab.x * t - local.x, q.y + ab.y * t - local.y) * zoom;
        };
        if (Math.min(near(d.legA, d.apex), near(d.apex, d.legB)) <= 7)
          return { pieceId: piece.pieceId, at: local, edge: d.edge, dart: d.index };
      }
    }
    for (const piece of pieces) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      const path = ensurePath(piece);
      const n = nearestOnPath(path, local);
      if (n.d * zoom <= 9)
        return { pieceId: piece.pieceId, at: n.point, edge: path[n.seg]?.seg || null, dart: null };
    }
    for (const piece of pieces) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      if (pointInPolygon(local, piece.outline))
        return { pieceId: piece.pieceId, at: local, edge: null, dart: null };
    }
    return null;
  };

  const choices: Choice[] = useMemo(() => {
    if (!target) return [];
    const piece = byId(target.pieceId);
    if (!piece) return [];
    const one = (
      next: PatternPiece | null,
      label: string,
      edit?: PieceChange['edit'],
    ): PieceChange | null =>
      next ? { upsert: [next], remove: [], label, ...(edit ? { edit } : {}) } : null;
    const darts = dartsOf(piece);
    switch (tool) {
      case 'dart': {
        if (target.dart !== null) {
          const d = darts.find((x) => x.index === target.dart);
          if (!d) return [];
          const name = d.label ?? 'dart';
          const w = amount ?? d.widthMm;
          return [
            {
              title: `Move the ${name}`,
              detail: 'Then click the seam it should open on — the fit stays the same.',
              make: () => null,
              then: 'move',
            },
            {
              title: `Split the ${name}`,
              detail: 'Half stays, half opens on the seam you click next.',
              make: () => null,
              then: 'split',
            },
            {
              title: w !== d.widthMm ? `Make it ${cm(w)} wide` : 'Make it narrower',
              detail:
                w !== d.widthMm
                  ? `Now ${cm(d.widthMm)}.`
                  : `${cm(d.widthMm)} → ${cm(Math.max(2, d.widthMm - 5))}: a softer, looser fit.`,
              make: () =>
                one(
                  resizeDart(piece, d.index, {
                    widthMm: w !== d.widthMm ? w : Math.max(2, d.widthMm - 5),
                  }),
                  `Resize the ${name} of ${piece.name}`,
                ),
            },
            {
              title: 'Turn it into gathers',
              detail: 'Same shaping, gathered instead of stitched as a dart.',
              make: () =>
                one(
                  dartToGathers(piece, d.index),
                  `Turn the ${name} of ${piece.name} into gathers`,
                ),
            },
            {
              title: 'Remove it',
              detail: `The ${edgeName(d.edge)} gets ${cm(d.widthMm)} longer to sew; the piece fits looser.`,
              make: () => one(removeDart(piece, d.index), `Remove the ${name} of ${piece.name}`),
            },
          ];
        }
        if (!target.edge) return [];
        const main = darts.find((x) => x.edge !== target.edge) ?? darts[0];
        const out: Choice[] = [];
        if (main && main.edge !== target.edge) {
          const name = main.label ?? 'dart';
          out.push(
            {
              title: `Move the ${name} to the ${edgeName(target.edge)}`,
              detail: 'Pivoted around its point, so the fit does not change.',
              make: () =>
                one(
                  moveDart(piece, main.index, target.at),
                  `Move the ${name} of ${piece.name} to the ${edgeName(target.edge!)}`,
                  {
                    op: 'move_dart',
                    pieceId: piece.pieceId,
                    dart: main.index,
                    to: target.at,
                    fraction: 1,
                  },
                ),
            },
            {
              title: `Split the ${name}: half here`,
              detail: `Half stays on the ${edgeName(main.edge)}, half opens on the ${edgeName(target.edge)}.`,
              make: () =>
                one(
                  moveDart(piece, main.index, target.at, 0.5),
                  `Split the ${name} of ${piece.name}`,
                  {
                    op: 'move_dart',
                    pieceId: piece.pieceId,
                    dart: main.index,
                    to: target.at,
                    fraction: 0.5,
                  },
                ),
            },
          );
        }
        const w = amount ?? 15;
        const apex = main
          ? main.apex
          : (() => {
              const c = polygonCentroid(piece.outline);
              return {
                x: target.at.x + (c.x - target.at.x) * 0.45,
                y: target.at.y + (c.y - target.at.y) * 0.45,
              };
            })();
        out.push({
          title: `Add a new dart here (${cm(w)})`,
          detail: main
            ? `Pointing at the ${main.label ?? 'dart'} point.`
            : 'Pointing into the piece; drag its point later with Points.',
          make: () => one(addDart(piece, target.at, apex, w), `Add a dart to ${piece.name}`),
        });
        return out;
      }
      case 'pleat': {
        const b = pieceBounds(piece);
        const centred = Math.abs(target.at.x - b.cx) < b.width * 0.1;
        const kinds: { k: PleatKind; t: string; d: string }[] = [
          { k: 'knife', t: 'Knife pleat', d: 'All folds lie the same way.' },
          {
            k: 'box',
            t: 'Box pleat',
            d: 'Two folds turned away from each other — good at a centre.',
          },
          {
            k: 'inverted',
            t: 'Inverted pleat',
            d: 'Two folds meeting in the middle (a kick pleat).',
          },
          { k: 'tuck', t: 'Tuck', d: 'A small fold stitched down 8 cm, released below.' },
        ];
        if (centred) [kinds[0], kinds[1]] = [kinds[1]!, kinds[0]!];
        return kinds.map(({ k, t, d }) => {
          const depth = amount ?? (k === 'tuck' ? 10 : 30);
          return {
            title: `${t} — ${cm(depth)} deep`,
            detail: `${d} Uses ${cm(2 * depth)} of fabric.`,
            make: () =>
              one(
                addPleat(piece, target.at, depth, k),
                `Add a ${t.toLowerCase()} to ${piece.name}`,
              ),
          };
        });
      }
      case 'fullness': {
        if (!target.edge) return [];
        const L = seamLength(piece, target.edge);
        const top = /waist|neck|top|yoke|cap/.test(target.edge);
        const what = top
          ? `fullness for gathers at the ${edgeName(target.edge)}`
          : `flare at the ${edgeName(target.edge)}`;
        const presets = amount ? [amount] : [Math.round(L * 0.25), Math.round(L * 0.6)];
        return presets.map((amt, i) => ({
          title: `${amount ? 'Add' : i === 0 ? 'A little' : 'A lot of'} ${what}: +${cm(amt)}`,
          detail: `${slashes} slash${slashes > 1 ? 'es' : ''} spread evenly; the opposite seam stays the same length.`,
          make: () =>
            one(addFullness(piece, target.edge!, amt, slashes), `Add ${what} to ${piece.name}`, {
              op: 'add_fullness',
              pieceId: piece.pieceId,
              seam: target.edge!,
              amountMm: amt,
              slashes,
            }),
        }));
      }
      case 'facing': {
        if (!target.edge) return [];
        const depth = amount ?? facingDepth(target.edge);
        return [
          {
            title: `Make a ${edgeName(target.edge)} facing, ${cm(depth)} deep`,
            detail: 'A new piece shaped like the seam; this piece stays as it is.',
            make: (preview) => {
              const id = preview ? 'pat_preview00001' : createPatternPieceId();
              const f = makeFacing(
                piece,
                target.edge!,
                depth,
                id,
                uniqueName(`${piece.name} ${edgeName(target.edge!)} facing`, pieces),
              );
              if (!f) return null;
              const o = offset(piece);
              const pb = pieceBounds(piece);
              return {
                upsert: [{ ...f, canvas: { x: o.x + pb.width + 40, y: o.y } }],
                remove: [],
                label: `Make a facing for ${piece.name}`,
                select: preview ? undefined : id,
              };
            },
          },
        ];
      }
      case 'extension': {
        if (!target.edge) return [];
        const opts: { k: ExtensionKind; t: string; d: string; w: number }[] = [
          {
            k: 'button_stand',
            t: 'Button stand',
            d: 'Room for buttons and buttonholes past the centre line.',
            w: amount ?? 20,
          },
          {
            k: 'grown_on_placket',
            t: 'Grown-on placket',
            d: 'Stand plus a facing folded back, cut in one with the front.',
            w: amount ?? 20,
          },
          { k: 'wrap', t: 'Wrap overlap', d: 'A wide overlap for a wrap front.', w: amount ?? 80 },
        ];
        return opts.map(({ k, t, d, w }) => ({
          title: `${t} — ${cm(w)}`,
          detail: `${d}${piece.foldLine ? ' The piece is no longer cut on the fold (left and right).' : ''}`,
          make: () =>
            one(
              addExtension(piece, target.edge!, k, w),
              `Add a ${t.toLowerCase()} to ${piece.name}`,
              { op: 'extension', pieceId: piece.pieceId, seam: target.edge!, kind: k, widthMm: w },
            ),
        }));
      }
      case 'ease': {
        if (!target.edge) return [];
        const L = seamLength(piece, target.edge);
        const pair = pairsOf(pairs, { pieceId: piece.pieceId, edge: target.edge })[0];
        const out: Choice[] = [];
        if (pair) {
          const inA = pair.a.some((r) => r.pieceId === piece.pieceId && r.edge === target.edge);
          const mid = (pair.range[0] + pair.range[1]) / 2;
          const other = inA ? pair.lengthB : pair.lengthA;
          const mine = inA ? pair.lengthA : pair.lengthB;
          // b − a should be `mid`.
          const goal = inA ? other - mid : other + mid;
          const fit = L + (goal - mine);
          if (Math.abs(fit - L) > 0.5)
            out.push({
              title: `Ease to fit the ${pair.label.toLowerCase()}: ${cm(fit)}`,
              detail: `Now ${cm(L)}; ${pair.hint}`,
              make: () =>
                one(
                  easeSeam(piece, target.edge!, fit),
                  `Ease the ${edgeName(target.edge!)} of ${piece.name}`,
                ),
            });
          const same = L + (other - mine);
          if (Math.abs(same - L) > 0.5 && Math.abs(same - fit) > 0.5)
            out.push({
              title: `No ease: same length as the other side (${cm(same)})`,
              detail: 'Sews flat without easing.',
              make: () =>
                one(
                  easeSeam(piece, target.edge!, same),
                  `Remove the ease of the ${edgeName(target.edge!)} of ${piece.name}`,
                ),
            });
        }
        const custom = amount ?? L + 10;
        out.push({
          title: `${amount ? 'Set' : 'Let out'} the ${edgeName(target.edge)} to ${cm(custom)}`,
          detail: `Now ${cm(L)}. The ends stay where they are; the curve bows out or in.`,
          make: () =>
            one(
              easeSeam(piece, target.edge!, custom),
              `Ease the ${edgeName(target.edge!)} of ${piece.name}`,
            ),
        });
        return out;
      }
    }
    return [];
  }, [target, tool, amount, slashes, pieces, pairs]);

  const preview = useMemo(
    () => (choices[choice] ? choices[choice]!.make(true) : null),
    [choices, choice],
  );
  const pendingPreview = useMemo(() => {
    if (!pending || !hoverAt || hoverAt.pieceId !== pending.pieceId || !hoverAt.edge) return null;
    const piece = byId(pending.pieceId);
    return piece ? moveDart(piece, pending.dart, hoverAt.at, pending.fraction) : null;
  }, [pending, hoverAt, pieces]);

  const pick = (i: number) => {
    const c = choices[i];
    if (!c || !target) return;
    if (c.then) {
      setPending({
        pieceId: target.pieceId,
        dart: target.dart!,
        fraction: c.then === 'split' ? 0.5 : 1,
      });
      setTarget(null);
      return;
    }
    const change = c.make(false);
    if (change) {
      a.onChange(change);
      if (change.select) a.onSelect(change.select);
    }
    setTarget(null);
    setAmount(null);
  };

  const down = (p: Pt): boolean => {
    if (!active) return false;
    const h = hit(p);
    if (pending) {
      const piece = byId(pending.pieceId);
      if (h && piece && h.pieceId === pending.pieceId && h.edge && h.dart === null) {
        const next = moveDart(piece, pending.dart, h.at, pending.fraction);
        if (next)
          a.onChange({
            upsert: [next],
            remove: [],
            label: `${pending.fraction < 1 ? 'Split' : 'Move'} a dart of ${piece.name} to the ${edgeName(h.edge)}`,
            edit: {
              op: 'move_dart',
              pieceId: piece.pieceId,
              dart: pending.dart,
              to: h.at,
              fraction: pending.fraction,
            },
          });
      }
      setPending(null);
      return true;
    }
    if (!h) {
      setTarget(null);
      return false;
    }
    const needsSeam = tool !== 'pleat';
    if (needsSeam && !h.edge) {
      a.onSelect(h.pieceId);
      setTarget(null);
      return true;
    }
    a.onSelect(h.pieceId);
    setAmount(null);
    setChoice(0);
    setTarget(h);
    return true;
  };
  const move = (p: Pt) => {
    if (!active) return;
    const h = hit(p);
    setHoverAt(h ? { pieceId: h.pieceId, at: h.at, edge: h.edge } : null);
  };
  const key = (k: string): boolean => {
    if (!active) return false;
    if (k === 'escape' && (target || pending)) {
      setTarget(null);
      setPending(null);
      return true;
    }
    if (target && k === 'enter') {
      pick(0);
      return true;
    }
    const n = Number(k);
    if (target && n >= 1 && n <= choices.length) {
      pick(n - 1);
      return true;
    }
    return false;
  };

  // ── overlay (canvas mm) ──
  const k = 1 / zoom;
  const ghost = (pc: PatternPiece, key: string, color = '#7c3aed') => {
    const orig = byId(pc.pieceId);
    const o = pc.canvas && !orig ? pc.canvas : orig ? offset(orig) : (pc.canvas ?? { x: 0, y: 0 });
    return (
      <g key={key} transform={`translate(${o.x} ${o.y})`}>
        <polygon
          points={pc.outline.map((q) => `${q.x},${q.y}`).join(' ')}
          fill={color}
          fillOpacity={0.1}
          stroke={color}
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
        {(pc.markings ?? []).map((m, i) => (
          <polyline
            key={i}
            points={m.points.map((q) => `${q.x},${q.y}`).join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
    );
  };
  const dartMarkers =
    tool === 'dart'
      ? pieces.flatMap((piece) =>
          dartsOf(piece).map((d) => {
            const o = offset(piece);
            return (
              <g key={`${piece.pieceId}-${d.index}`} data-testid="dart-marker">
                <polyline
                  points={[d.legA, d.apex, d.legB]
                    .map((q) => `${q.x + o.x},${q.y + o.y}`)
                    .join(' ')}
                  fill="none"
                  stroke={
                    target?.dart === d.index && target.pieceId === piece.pieceId
                      ? '#7c3aed'
                      : '#dc2626'
                  }
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={d.apex.x + o.x + 6 * k}
                  y={d.apex.y + o.y - 6 * k}
                  fontSize={11 * k}
                  fill="#b91c1c"
                >
                  {d.label ?? 'dart'} · {cm(d.widthMm)}
                </text>
              </g>
            );
          }),
        )
      : null;
  const hoverSeam =
    hoverAt?.edge && tool !== 'pleat'
      ? (() => {
          const piece = byId(hoverAt.pieceId);
          const sp = piece ? seamPoints(piece, hoverAt.edge) : null;
          if (!piece || !sp) return null;
          const o = offset(piece);
          return (
            <polyline
              points={sp.points.map((q) => `${q.x + o.x},${q.y + o.y}`).join(' ')}
              fill="none"
              stroke="#fb923c"
              strokeWidth={3}
              vectorEffect="non-scaling-stroke"
              data-testid="construct-hover"
            />
          );
        })()
      : null;
  const pleatGuide =
    tool === 'pleat' && hoverAt && !target
      ? (() => {
          const piece = byId(hoverAt.pieceId);
          if (!piece) return null;
          const o = offset(piece);
          const b = pieceBounds(piece);
          return (
            <line
              x1={hoverAt.at.x + o.x}
              y1={b.y + o.y}
              x2={hoverAt.at.x + o.x}
              y2={b.y + b.height + o.y}
              stroke="#db2777"
              strokeDasharray="6 4"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          );
        })()
      : null;
  const svg: ReactNode = !active ? null : (
    <g pointerEvents="none" data-testid="construct-layer">
      {dartMarkers}
      {hoverSeam}
      {pleatGuide}
      {preview?.upsert.map((pc, i) => ghost(pc, `p${i}`))}
      {pendingPreview ? ghost(pendingPreview, 'pending', '#16a34a') : null}
    </g>
  );

  // ── panel ──
  const focusX = target ? offset(byId(target.pieceId)!).x + target.at.x : null;
  const side: 'left' | 'right' =
    focusX !== null && focusX < (a.visible.x0 + a.visible.x1) / 2 ? 'right' : 'left';
  const piece = target ? byId(target.pieceId) : null;
  const amountLabel: Record<string, string> = {
    dart: target?.dart !== null ? 'Width' : 'New dart width',
    pleat: 'Depth',
    fullness: 'Amount',
    facing: 'Depth',
    extension: 'Width',
    ease: 'Seam length',
  };
  let panel: ReactNode = null;
  if (active && target && piece && choices.length) {
    panel = (
      <SuggestionCard
        title={
          target.dart !== null
            ? `${dartsOf(piece).find((d) => d.index === target.dart)?.label ?? 'Dart'} on ${piece.name}`
            : target.edge
              ? `${cap(edgeName(target.edge))} of ${piece.name} · ${fmt(seamLength(piece, target.edge), unit)} ${unit}`
              : piece.name
        }
        items={choices.map((c) => ({ title: c.title, detail: c.detail }))}
        active={choice}
        onHover={setChoice}
        onPick={pick}
        onClose={() => setTarget(null)}
        side={side}
        testId="construct-suggestions"
      >
        <label className="flex items-center gap-1.5">
          {amountLabel[tool]}
          <input
            type="number"
            step={unit === 'mm' ? 1 : 0.5}
            className="h-6 w-20 rounded border px-1 text-right"
            placeholder="auto"
            value={amount === null ? '' : Number(fmt(amount, unit))}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setAmount(
                Number.isFinite(v) && v > 0
                  ? unit === 'mm'
                    ? v
                    : unit === 'in'
                      ? v * 25.4
                      : v * 10
                  : null,
              );
            }}
            aria-label={amountLabel[tool]}
            data-testid="construct-amount"
          />
          {unit}
        </label>
        {tool === 'fullness' ? (
          <label className="flex items-center gap-1.5">
            Slashes
            <input
              type="number"
              min={1}
              max={8}
              className="h-6 w-12 rounded border px-1 text-right"
              value={slashes}
              onChange={(e) => setSlashes(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
              aria-label="Slashes"
            />
          </label>
        ) : null}
      </SuggestionCard>
    );
  } else if (active) {
    const hints: Record<string, string> = {
      dart: pending
        ? 'Now click the seam where the dart should open.'
        : 'Click a dart to move, split, resize or remove it — or click a seam to move a dart there or add one.',
      pleat: 'Click on a piece where the pleat should go.',
      fullness: 'Click the seam that should get fuller (a hem for flare, a waist for gathers).',
      facing: 'Click the seam to face: neckline, armhole, hem or front edge.',
      extension: 'Click the straight edge to extend (usually the centre front).',
      ease: 'Click a seam to let it out or in — e.g. a sleeve cap to ease into the armhole.',
    };
    panel = (
      <div
        className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-md border bg-background/95 px-3 py-1.5 text-[12px] text-muted-foreground shadow-sm"
        data-testid="construct-hint"
      >
        {hints[tool]}
      </div>
    );
  }

  return { down, move, key, svg, panel, busy: !!(target || pending) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
