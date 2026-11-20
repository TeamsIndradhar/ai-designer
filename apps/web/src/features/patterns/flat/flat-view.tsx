'use client';

import type { GarmentSurface, PatternPiece, Trim } from '@ai-designer/garment-model';
import {
  boundsWithTrims,
  type FlatDrawing,
  type FlatShape,
  type FlatView,
  flatPainter,
  flatSvg,
  type FlatTrim,
  flatTrims,
  garmentFlats,
  overlapFor,
  type Paint,
  paintFill,
} from '@ai-designer/pattern-model';
import { DownloadIcon, ShirtIcon, XIcon } from 'lucide-react';
import { Fragment, type ReactNode, useMemo, useState } from 'react';

import { cn } from '@/lib/utils';

import { PaintDef } from '../surface/paint';

/**
 * Garment flat beside the pattern (ADR-065): the front and back technical flat drawn from the
 * pieces themselves — no AI, redrawn on every change (move a pocket, lengthen a sleeve, flare a
 * skirt and the drawing follows). One flat per garment of a set.
 */

export interface FlatGroup {
  key: string;
  name: string | null;
  pieces: readonly PatternPiece[];
}

type Mode = 'both' | FlatView;

export function FlatPanel({
  groups,
  audience,
  designName,
  onClose,
  children,
  hot,
  onPick,
  surfaces,
  fabricUrl,
  trims,
}: {
  /** Trims on the pieces (ADR-083), drawn on the flat. */
  trims?: readonly Trim[] | undefined;
  hot?: (pieceId: string) => boolean;
  onPick?: (pieceId: string) => void;
  /** Colours, prints and fabrics per garment (ADR-079). */
  surfaces?: Record<string, GarmentSurface> | undefined;
  fabricUrl?: (assetId: string) => string | null;
  children?: ReactNode;
  groups: FlatGroup[];
  audience: string | null | undefined;
  designName: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('both');
  const overlap = overlapFor(audience);
  const flats = useMemo(
    () =>
      groups.map((g) => {
        const f = garmentFlats(g.pieces, { overlap });
        return {
          ...g,
          flats: f,
          trims: {
            front: flatTrims(f.front, g.pieces, trims),
            back: flatTrims(f.back, g.pieces, trims),
          },
          paint: flatPainter(surfaces?.[g.key], fabricUrl),
        };
      }),
    [groups, overlap, surfaces, fabricUrl, trims],
  );
  const notDrawn = flats.flatMap((g) => g.flats.notDrawn);
  const download = (
    d: FlatDrawing,
    name: string | null,
    paint: Painter,
    ft: readonly FlatTrim[],
  ) => {
    const blob = new Blob([flatSvg(d, { paint, trims: ft })], {
      type: 'image/svg+xml',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${[designName, name, d.view]
      .filter(Boolean)
      .join('-')
      .replace(/[^\w-]+/g, '_')}-flat.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <aside
      className="flex w-64 shrink-0 flex-col gap-2 overflow-auto border-l bg-muted/30 p-2 text-[12px]"
      aria-label="Garment flat"
      data-testid="flat-panel"
    >
      <div className="flex items-center gap-1.5">
        <ShirtIcon className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium">Garment flat</span>
        <span className="text-[10px] text-muted-foreground">live</span>
        <button
          type="button"
          className="ml-auto rounded p-0.5 text-muted-foreground hover:bg-accent"
          onClick={onClose}
          aria-label="Hide garment flat"
          data-testid="flat-close"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      <div className="flex rounded-md border bg-background p-0.5" role="group" aria-label="View">
        {(['both', 'front', 'back'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              'flex-1 rounded px-2 py-0.5 capitalize',
              mode === m ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
            )}
            data-testid={`flat-mode-${m}`}
          >
            {m}
          </button>
        ))}
      </div>
      {flats.map((g) => (
        <Fragment key={g.key}>
          {flats.length > 1 && g.name ? (
            <div className="mt-1 text-[11px] font-semibold text-muted-foreground">{g.name}</div>
          ) : null}
          {(mode === 'both' ? (['front', 'back'] as const) : [mode]).map((v) => {
            const d = g.flats[v];
            return (
              <figure key={v} className="flex flex-col gap-1">
                <div className="relative rounded-md border bg-white">
                  {d.shapes.length ? (
                    <FlatSvg
                      drawing={d}
                      paint={g.paint}
                      trims={g.trims[v]}
                      {...(hot ? { hot } : {})}
                      {...(onPick ? { onPick } : {})}
                    />
                  ) : (
                    <div className="flex h-32 items-center justify-center px-3 text-center text-[11px] text-muted-foreground">
                      This garment&apos;s flat comes in a later step.
                    </div>
                  )}
                  {d.shapes.length ? (
                    <button
                      type="button"
                      className="absolute right-1 bottom-1 rounded p-1 text-slate-500 hover:bg-slate-100"
                      onClick={() => download(d, g.name, g.paint, g.trims[v])}
                      aria-label={`Download ${v} flat (SVG)`}
                      title="Download SVG"
                    >
                      <DownloadIcon className="size-3.5" />
                    </button>
                  ) : null}
                </div>
                <figcaption className="text-[11px] text-muted-foreground capitalize">
                  {v}
                </figcaption>
              </figure>
            );
          })}
        </Fragment>
      ))}
      {notDrawn.length ? (
        <p className="text-[11px] text-muted-foreground" data-testid="flat-not-drawn">
          Not drawn yet: {notDrawn.map((n) => n.name).join(', ')}.
        </p>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        Drawn from the pattern pieces: every line is a measurement, and it changes as you edit.
      </p>
      {children}
    </aside>
  );
}

const STROKE: Record<FlatDrawing['lines'][number]['kind'], { w: number; dash?: string }> = {
  seam: { w: 1 },
  dart: { w: 1 },
  stitch: { w: 0.8, dash: '3 2' },
  fold: { w: 0.7, dash: '6 3' },
  pleat: { w: 0.8 },
  gather: { w: 0.6 },
  zip: { w: 1.2, dash: '1.5 1' },
};

const P = (ps: readonly { x: number; y: number }[]) => ps.map((p) => `${p.x},${p.y}`).join(' ');

type Painter = ((shape: FlatShape) => Paint) | null;

/** Same drawing as `flatSvg`, as React elements. */
export function FlatSvg({
  drawing: d,
  hot,
  onPick,
  paint,
  trims,
}: {
  drawing: FlatDrawing;
  /** Trims on top (ADR-083, `flatTrims`). */
  trims?: readonly FlatTrim[];
  /** Colours and prints per shape (ADR-079); default white. */
  paint?: Painter;
  /** Shapes of the part selected in the editor (ADR-077): highlighted. */
  hot?: (pieceId: string) => boolean;
  /** Click on a shape: select its piece in the editor. */
  onPick?: (pieceId: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const pad = 20;
  const b = boundsWithTrims(d.bounds, trims);
  const items: React.ReactNode[] = [];
  const paints = d.shapes.map((s) => paint?.(s) ?? ({ kind: 'none' } as Paint));
  const defs = [...new Map(paints.map((p) => [paintFill(p), p])).values()];
  for (let i = 0; i <= d.shapes.length; i++) {
    const s = d.shapes[i - 1];
    if (s)
      items.push(
        <polygon
          key={`s${i}`}
          points={P(s.points)}
          fill={paintFill(paints[i - 1]!)}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          data-role={s.role}
          data-fill={paintFill(paints[i - 1]!)}
          data-piece-id={s.pieceId}
          data-testid="flat-shape"
          className={onPick ? 'cursor-pointer' : undefined}
          onClick={onPick ? () => onPick(s.pieceId) : undefined}
          onPointerEnter={onPick ? () => setOver(s.pieceId) : undefined}
          onPointerLeave={onPick ? () => setOver(null) : undefined}
        >
          <title>{s.name}</title>
        </polygon>,
      );
    d.lines.forEach((l, j) => {
      if (l.over !== i) return;
      const st = STROKE[l.kind];
      items.push(
        <polyline
          key={`l${i}-${j}`}
          points={P(l.points)}
          fill="none"
          strokeWidth={st.w}
          strokeDasharray={st.dash}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
          data-kind={l.kind}
        />,
      );
    });
    d.marks.forEach((m, j) => {
      if (m.over !== i) return;
      items.push(
        m.kind === 'button' ? (
          <circle
            pointerEvents="none"
            key={`m${i}-${j}`}
            cx={m.at.x}
            cy={m.at.y}
            r={m.size}
            fill="#fff"
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <line
            pointerEvents="none"
            key={`m${i}-${j}`}
            x1={m.at.x}
            y1={m.at.y - m.size}
            x2={m.at.x}
            y2={m.at.y + m.size}
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
        ),
      );
    });
  }
  return (
    <svg
      viewBox={`${b.x - pad} ${b.y - pad} ${b.width + 2 * pad} ${b.height + 2 * pad}`}
      className="block max-h-72 w-full"
      fill="none"
      stroke="#111"
      strokeLinejoin="round"
      strokeLinecap="round"
      role="img"
      aria-label={`${d.view} flat`}
      data-testid={`flat-${d.view}`}
    >
      {defs.length ? (
        <defs>
          {defs.map((p) => (
            <PaintDef key={paintFill(p)} paint={p} />
          ))}
        </defs>
      ) : null}
      <g>
        {d.shapes.map((s, i) => (
          <polygon
            key={i}
            points={P(s.points)}
            strokeWidth={3.2}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
      <g>{items}</g>
      {trims?.length ? (
        <g pointerEvents="none" data-testid="flat-trims">
          {trims.map((t) => (
            <g key={t.trimId} data-trim={t.kind}>
              {t.prims.map((p, i) => (
                <path
                  key={i}
                  d={p.d}
                  fill={p.fill ?? 'none'}
                  stroke={p.stroke ?? 'none'}
                  strokeWidth={p.w}
                  strokeDasharray={p.dash}
                  opacity={p.opacity}
                />
              ))}
            </g>
          ))}
        </g>
      ) : null}
      <g pointerEvents="none" data-testid="flat-hot">
        {d.shapes.map((s, i) =>
          hot?.(s.pieceId) || over === s.pieceId ? (
            <polygon
              key={i}
              points={P(s.points)}
              fill="#7c3aed"
              fillOpacity={hot?.(s.pieceId) ? 0.2 : 0.08}
              stroke="#7c3aed"
              strokeWidth={hot?.(s.pieceId) ? 2 : 1.2}
              vectorEffect="non-scaling-stroke"
              data-hot-piece={s.pieceId}
            />
          ) : null,
        )}
      </g>
    </svg>
  );
}
