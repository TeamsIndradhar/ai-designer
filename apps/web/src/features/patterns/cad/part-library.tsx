'use client';

import type { PatternPiece, PatternSpec } from '@ai-designer/garment-model';
import {
  effectsLabel,
  partEffects,
  type PartInfo,
  partInfo,
  partPreview,
  partStyles,
  withPartStyle,
} from '@ai-designer/pattern-model';
import { CheckIcon, LibraryIcon, XIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * Part library on the canvas (ADR-073): the editor knows which part a piece is (collar, sleeve,
 * front, legs…). Hovering shows it; clicking opens the part's styles as drawn thumbnails (drafted,
 * no AI); hovering a style previews it on the pattern, clicking redrafts the garment with it.
 */

type Pt = { x: number; y: number };
type Outline = { template: string; name: string; outline: Pt[] }[];

export interface PartLibraryArgs {
  spec: PatternSpec | null | undefined;
  pieces: readonly PatternPiece[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  editable: boolean;
  onStyle?: (spec: PatternSpec, label: string) => void;
}

const templateOf = (p: PatternPiece) => p.draft?.template ?? p.partOf ?? null;

export function usePartLibrary(a: PartLibraryArgs) {
  const [target, setTarget] = useState<{ pieceId: string; part: PartInfo } | null>(null);
  const [group, setGroup] = useState(0);
  const [hot, setHot] = useState<number | null>(null);
  const [hover, setHover] = useState<{ part: PartInfo; at: Pt; name: string } | null>(null);
  const spec = a.spec;

  const infoOf = (p: PatternPiece | null) => (p && spec ? partInfo(spec, templateOf(p)) : null);

  const open = (piece: PatternPiece | null): boolean => {
    const part = infoOf(piece);
    if (!piece || !part || !a.onStyle) return false;
    setTarget({ pieceId: piece.pieceId, part });
    setGroup(0);
    setHot(null);
    return true;
  };
  const openGroup = (piece: PatternPiece, key: string): boolean => {
    if (!open(piece)) return false;
    const part = infoOf(piece)!;
    const i = part.keys.indexOf(key);
    setGroup(Math.max(0, i));
    return true;
  };
  const hoverAt = (piece: PatternPiece | null, at: Pt) => {
    const part = infoOf(piece);
    setHover(part && piece ? { part, at, name: piece.name } : null);
  };
  const close = () => setTarget(null);

  const groups = useMemo(
    () => (target && spec ? partStyles(spec, target.part) : []),
    [target, spec],
  );
  const g = groups[group];
  const thumbs = useMemo<Outline[]>(
    () =>
      target && spec && g
        ? g.options.map((o) => partPreview(spec, target.part, g.key, o.value))
        : [],
    [target, spec, g],
  );

  const pick = (i: number) => {
    if (!target || !spec || !g || !a.onStyle) return;
    const o = g.options[i]!;
    if (o.value === g.current) return;
    a.onStyle(
      withPartStyle(spec, target.part.garment, g.key, o.value),
      `${target.part.title} ${g.label.toLowerCase()}: ${o.label}`,
    );
    setTarget(null);
  };

  // ── preview on the canvas ──
  const k = 1 / a.zoom;
  const ghost = (() => {
    if (!target || hot === null || !thumbs[hot]) return null;
    const own = a.pieces.filter((p) => {
      const info = infoOf(p);
      return info && info.id === target.part.id && info.garment === target.part.garment;
    });
    const anchor = a.pieces.find((p) => p.pieceId === target.pieceId) ?? own[0];
    return thumbs[hot]!.map((t, i) => {
      const same = a.pieces.find((p) => templateOf(p) === t.template) ?? anchor;
      const o = same ? a.offset(same) : { x: 0, y: 0 };
      return (
        <polygon
          key={`${t.template}-${i}`}
          transform={`translate(${o.x} ${o.y})`}
          points={t.outline.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="#7c3aed"
          fillOpacity={0.08}
          stroke="#7c3aed"
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
      );
    });
  })();
  const svg: ReactNode = (
    <g pointerEvents="none" data-testid="part-layer">
      {ghost}
      {hover && !target ? (
        <g data-testid="part-hover">
          <rect
            x={hover.at.x + 10 * k}
            y={hover.at.y + 10 * k}
            width={(hover.part.title.length + 22) * 6.2 * k}
            height={18 * k}
            rx={4 * k}
            fill="#1e293b"
            fillOpacity={0.9}
          />
          <text x={hover.at.x + 16 * k} y={hover.at.y + 23 * k} fontSize={11 * k} fill="#fff">
            {hover.part.title} · click for styles
          </text>
        </g>
      ) : null}
    </g>
  );

  const panel: ReactNode =
    target && g ? (
      <div
        className="absolute top-2 right-2 z-20 flex w-[min(420px,calc(100%-32px))] flex-col gap-2 rounded-lg border bg-background p-2 text-[12px] shadow-lg"
        data-testid="part-library"
        role="dialog"
        aria-label={`${target.part.title} styles`}
      >
        <div className="flex items-center gap-2 px-1">
          <LibraryIcon className="size-3.5 text-violet-600" aria-hidden />
          <span className="font-medium">{target.part.title} styles</span>
          <span className="truncate text-muted-foreground">
            · {a.pieces.find((p) => p.pieceId === target.pieceId)?.name}
          </span>
          <button
            type="button"
            className="ml-auto rounded p-0.5 text-muted-foreground hover:bg-accent"
            onClick={close}
            aria-label="Close"
          >
            <XIcon className="size-3.5" />
          </button>
        </div>
        {groups.length > 1 ? (
          <div className="flex flex-wrap gap-1" role="tablist">
            {groups.map((x, i) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={i === group}
                onClick={() => {
                  setGroup(i);
                  setHot(null);
                }}
                className={cn(
                  'rounded-md px-2 py-0.5',
                  i === group ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
                data-testid={`part-group-${x.key}`}
              >
                {x.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="grid max-h-80 grid-cols-3 gap-1.5 overflow-auto" role="listbox">
          {g.options.map((o, i) => {
            const current = o.value === g.current;
            return (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={current}
                onMouseEnter={() => setHot(i)}
                onMouseLeave={() => setHot(null)}
                onClick={() => pick(i)}
                disabled={!a.editable}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors',
                  current
                    ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/40'
                    : 'hover:bg-accent',
                )}
                data-testid="part-option"
              >
                <Thumb outlines={thumbs[i] ?? []} />
                <span className="flex items-center gap-1 leading-tight">
                  {current ? <CheckIcon className="size-3 text-violet-600" aria-hidden /> : null}
                  {o.label}
                </span>
              </button>
            );
          })}
        </div>
        <p className="px-1 text-[11px] text-muted-foreground" data-testid="part-effects">
          {hot !== null && spec
            ? effectsLabel(partEffects(spec, target.part, g.key, g.options[hot]!.value) ?? []) ||
              'Changes only this part.'
            : 'Hover to preview on the pattern · click to use it (the garment is redrafted; seams stay matched).'}
        </p>
      </div>
    ) : null;

  return { open, openGroup, hoverAt, close, svg, panel, isOpen: !!target, infoOf };
}

/** Small drawing of a part's drafted pieces. */
export function Thumb({ outlines }: { outlines: Outline }) {
  if (!outlines.length)
    return (
      <div className="flex h-14 w-full items-center justify-center text-[10px] text-muted-foreground">
        no piece
      </div>
    );
  // Lay the pieces side by side.
  let x = 0;
  const placed = outlines.map((o) => {
    const xs = o.outline.map((p) => p.x);
    const ys = o.outline.map((p) => p.y);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(...xs) - x0;
    const h = Math.max(...ys) - y0;
    const at = x;
    x += w + 20;
    return { pts: o.outline.map((p) => ({ x: p.x - x0 + at, y: p.y - y0 })), w, h };
  });
  const W = Math.max(1, x - 20);
  const H = Math.max(1, ...placed.map((p) => p.h));
  return (
    <svg viewBox={`-10 -10 ${W + 20} ${H + 20}`} className="h-14 w-full" aria-hidden>
      {placed.map((p, i) => (
        <polygon
          key={i}
          points={p.pts.map((q) => `${q.x},${q.y}`).join(' ')}
          fill="#ede9fe"
          stroke="#6d28d9"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
