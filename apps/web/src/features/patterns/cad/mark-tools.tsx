'use client';

import {
  accessoryClass,
  type Material,
  MOTIF_LABEL,
  type PatternMarking,
  type PatternPiece,
} from '@ai-designer/garment-model';
import {
  addButtons,
  addDrills,
  addExtension,
  addGather,
  addNote,
  addPlacement,
  addPlacementLine,
  addTopstitch,
  buttonLayout,
  centreLine,
  drillSuggestions,
  EDGE_LABELS,
  ensurePath,
  labelSpot,
  markingAt,
  nearestOnPath,
  pieceBounds,
  pointInPolygon,
  removeMarking,
} from '@ai-designer/pattern-model';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { type Unit } from '../options';

import { type PieceChange, SuggestionCard } from './draw-tools';
import { type MarkMaterialKind, useSketch } from './sketch-store';
import type { CadTool } from './tools';

/**
 * Markings tools (ADR-071): buttons and buttonholes, drill holes, pocket and label placement, text
 * notes, topstitching and gathers. One click; a card with the usual choices first (the editor
 * works out button spacing, where drill holes are missing, where a label goes), preview on hover.
 */

type Pt = { x: number; y: number };

export const MARK_TOOLS: ReadonlySet<CadTool> = new Set([
  'buttons',
  'drill',
  'placement',
  'motif',
  'note',
  'stitch',
]);

const KINDS: Record<string, string[]> = {
  buttons: ['button', 'buttonhole'],
  drill: ['drill'],
  placement: ['placement'],
  motif: ['placement'],
  note: ['text'],
  stitch: ['stitch', 'gather'],
};
const edgeName = (n: string) => EDGE_LABELS[n]?.toLowerCase() ?? n.replaceAll('_', ' ');
const cm = (mm: number) => `${Math.round(mm) / 10} cm`;
const QUICK_NOTES = [
  'Interface',
  'Right side up',
  'Match the stripes',
  'Cut 1 pair',
  'Nap: one way',
];

interface Target {
  pieceId: string;
  at: Pt;
  edge: string | null;
  /** An existing marking was clicked. */
  mark: number | null;
  /** A suggested drill spot was clicked. */
  suggested: boolean;
}
interface Choice {
  title: string;
  detail: string;
  make: () => PieceChange | null;
}

export interface MarkToolsArgs {
  tool: CadTool;
  editable: boolean;
  pieces: readonly PatternPiece[];
  offset: (p: PatternPiece) => Pt;
  zoom: number;
  unit: Unit;
  family?: string;
  onSelect: (id: string | null) => void;
  onChange: (change: PieceChange) => void;
  visible: { x0: number; x1: number };
  /** The design's materials: what the next mark is made of (ADR-133, ADR-134). */
  materials?: readonly Material[];
}

export function useMarkTools(a: MarkToolsArgs) {
  const { tool, pieces, offset, zoom } = a;
  const active = MARK_TOOLS.has(tool) && a.editable;
  const [target, setTarget] = useState<Target | null>(null);
  const noteInput = useRef<HTMLInputElement>(null);
  const noteShown = tool === 'note' && !!target && target.mark === null;
  // Focus without scrolling the canvas under the rulers (autoFocus does).
  useEffect(() => {
    if (noteShown) noteInput.current?.focus({ preventScroll: true });
  }, [noteShown]);
  const [choice, setChoice] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const [sizeMm, setSize] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const madeOf = useSketch((s) => s.markMaterial);
  const made = (kind: MarkMaterialKind) => {
    const m = a.materials?.find((x) => x.id === madeOf[kind]);
    const cls = m ? accessoryClass(m) : null;
    return m ? { name: m.name, cls, sizeMm: sizeIn(m.size) } : null;
  };
  const [text, setText] = useState('');
  useEffect(() => {
    setTarget(null);
    setCount(null);
    setSize(null);
    setHeight(null);
  }, [tool]);
  const byId = (id: string) => pieces.find((p) => p.pieceId === id) ?? null;

  const suggestions = useMemo(
    () =>
      tool === 'drill'
        ? pieces.flatMap((piece) => drillSuggestions(piece).map((p) => ({ piece, p })))
        : [],
    [tool, pieces],
  );

  const hit = (p: Pt): Target | null => {
    for (const piece of pieces) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      const m = markingAt(piece, local, 7 / zoom, KINDS[tool]);
      if (m !== null)
        return { pieceId: piece.pieceId, at: local, edge: null, mark: m, suggested: false };
      if (
        tool === 'drill' &&
        suggestions.some(
          (s) => s.piece === piece && Math.hypot(s.p.x - local.x, s.p.y - local.y) * zoom <= 10,
        )
      )
        return { pieceId: piece.pieceId, at: local, edge: null, mark: null, suggested: true };
    }
    for (const piece of pieces) {
      const o = offset(piece);
      const local = { x: p.x - o.x, y: p.y - o.y };
      const path = ensurePath(piece);
      const n = nearestOnPath(path, local);
      if (tool === 'stitch' && n.d * zoom <= 9)
        return {
          pieceId: piece.pieceId,
          at: n.point,
          edge: path[n.seg]?.seg || null,
          mark: null,
          suggested: false,
        };
      if (pointInPolygon(local, piece.outline))
        return { pieceId: piece.pieceId, at: local, edge: null, mark: null, suggested: false };
    }
    return null;
  };

  const choices: Choice[] = useMemo(() => {
    if (!target) return [];
    const piece = byId(target.pieceId);
    if (!piece) return [];
    const one = (next: PatternPiece | null, label: string): PieceChange | null =>
      next ? { upsert: [next], remove: [], label } : null;
    if (target.mark !== null) {
      const m = piece.markings?.[target.mark];
      if (!m) return [];
      const what = m.kind === 'text' ? `note “${m.label}”` : (m.label ?? m.kind);
      const out: Choice[] = [
        {
          title: `Remove the ${what}`,
          detail: 'Only this marking is removed.',
          make: () =>
            one(removeMarking(piece, target.mark!), `Remove a marking from ${piece.name}`),
        },
      ];
      if (m.kind === 'button' || m.kind === 'buttonhole') {
        out.push({
          title: 'Remove all buttons and buttonholes',
          detail: `From ${piece.name}.`,
          make: () =>
            one(
              {
                ...piece,
                markings: (piece.markings ?? []).filter(
                  (x) => x.kind !== 'button' && x.kind !== 'buttonhole',
                ),
                source: 'user',
                status: 'needs_review',
              },
              `Remove the buttons from ${piece.name}`,
            ),
        });
      }
      return out;
    }
    switch (tool) {
      case 'buttons': {
        const own = made('button');
        // Snaps and hooks are marked like buttons, without buttonholes.
        const plain = !!own && own.cls?.type === 'other';
        const size = sizeMm ?? own?.sizeMm ?? null;
        const cl = centreLine(piece);
        if (!cl) return [];
        if (cl.needsStand) {
          const withStand = addExtension(
            piece,
            ['cf', 'centre_front', 'center_front', 'front_edge'].find((e) =>
              ensurePath(piece).some((n) => n.seg === e),
            ) ?? 'cf',
            'button_stand',
          );
          const lay = withStand
            ? buttonLayout(withStand, {
                family: a.family,
                ...(count ? { count } : {}),
                ...(size ? { sizeMm: size } : {}),
              })
            : null;
          return [
            {
              title: lay
                ? `Add a 2 cm button stand and ${lay.count} buttons`
                : 'Add a 2 cm button stand',
              detail:
                'Buttons need an overlap past the centre front; the piece becomes a left/right pair.',
              make: () =>
                withStand
                  ? one(
                      lay ? addButtons(withStand, lay) : withStand,
                      `Add a button stand and buttons to ${piece.name}`,
                    )
                  : null,
            },
            {
              title: 'Add the button stand only',
              detail: 'Place the buttons afterwards.',
              make: () => one(withStand, `Add a button stand to ${piece.name}`),
            },
          ];
        }
        const base = buttonLayout(piece, { family: a.family, ...(size ? { sizeMm: size } : {}) });
        if (!base) return [];
        const n = count ?? base.count;
        const out: Choice[] = [];
        for (const c of count ? [n] : [n, n - 1, n + 1]) {
          const lay = buttonLayout(piece, {
            family: a.family,
            count: c,
            ...(size ? { sizeMm: size } : {}),
          });
          if (!lay) continue;
          out.push({
            title: `${lay.count} buttons, ${cm(lay.spacingMm)} apart, Ø ${cm(lay.sizeMm)}`,
            detail:
              'On the centre front, the first just below the neckline; buttonholes start 3 mm past it.',
            make: () => one(addButtons(piece, lay), `Place ${lay.count} buttons on ${piece.name}`),
          });
        }
        const lay = buttonLayout(piece, {
          family: a.family,
          count: n,
          ...(size ? { sizeMm: size } : {}),
        });
        if (lay)
          out.push({
            title: plain
              ? `${lay.count} × ${own.name}, ${cm(lay.spacingMm)} apart`
              : 'Buttons only (no buttonholes)',
            detail: plain
              ? 'Spaced along the centre front, without buttonholes.'
              : 'For the side that gets the buttons.',
            make: () =>
              one(
                addButtons(piece, lay, false),
                `Place ${plain ? own.name : 'buttons'} on ${piece.name}`,
              ),
          });
        return plain ? out.slice(-1) : out;
      }
      case 'drill': {
        const mine = suggestions.filter((s) => s.piece === piece).map((s) => s.p);
        const out: Choice[] = [];
        if (mine.length)
          out.push({
            title: `Drill holes at the dart points (${mine.length})`,
            detail: '1 cm inside each dart point, where they are missing.',
            make: () => one(addDrills(piece, mine), `Add drill holes to ${piece.name}`),
          });
        out.push({
          title: 'A drill hole here',
          detail: 'Marks a point inside the piece (pocket corner, dart point…).',
          make: () => one(addDrills(piece, [target.at]), `Add a drill hole to ${piece.name}`),
        });
        if (!target.suggested && out.length > 1) [out[0], out[1]] = [out[1]!, out[0]!];
        const own = made('hole');
        const d = sizeMm ?? own?.sizeMm ?? 5;
        out[own ? 'unshift' : 'push']({
          title: `${own ? own.name : 'An eyelet'} here, Ø ${cm(d)}`,
          detail: 'A hole with a metal ring. Counted in the bill of materials with its material.',
          make: () =>
            one(
              addDrills(piece, [target.at], `eyelet Ø ${cm(d)}`),
              `Add an eyelet to ${piece.name}`,
            ),
        });
        return out;
      }
      case 'placement': {
        const t = piece.draft?.template ?? piece.partOf ?? '';
        const w = sizeMm ?? 120;
        const own = made('label');
        const out: Choice[] = [];
        const spot = /back|yoke/.test(t) ? labelSpot(piece) : null;
        if (spot)
          out.push({
            title: 'Brand label at the centre back',
            detail: '4 × 2 cm, 2 cm below the neckline.',
            make: () =>
              one(addPlacement(piece, spot, 40, 20, 'label'), `Place a label on ${piece.name}`),
          });
        out.push(
          {
            title:
              /front/.test(t) && !/trouser|skirt/.test(t)
                ? `Chest pocket ${cm(w)} × ${cm(w * 1.15)} here`
                : `Patch pocket ${cm(w)} × ${cm(w * 1.15)} here`,
            detail: 'Placement box with drill holes at the top corners.',
            make: () =>
              one(
                addPlacement(piece, target.at, w, w * 1.15, 'pocket', true),
                `Place a pocket on ${piece.name}`,
              ),
          },
          {
            title: `Welt pocket opening ${cm(w + 20)} here`,
            detail: 'A level placement line.',
            make: () =>
              one(
                addPlacementLine(piece, target.at, w + 20, 'welt pocket'),
                `Place a welt pocket on ${piece.name}`,
              ),
          },
          {
            title: 'Label here (4 × 2 cm)',
            detail: 'Brand, size or care label.',
            make: () =>
              one(
                addPlacement(piece, target.at, 40, 20, 'label'),
                `Place a label on ${piece.name}`,
              ),
          },
        );
        // A label was picked: the places for a label only.
        return own ? out.filter((c) => /label/i.test(c.title)) : out;
      }
      case 'motif': {
        const own = made('motif');
        const w = sizeMm ?? own?.sizeMm ?? 80;
        const h = height ?? w;
        const middle = { x: centreX(piece), y: target.at.y };
        const centred = Math.abs(middle.x - target.at.x) < 25;
        const at = centred ? middle : target.at;
        const make = (what: string, where: Pt) => () =>
          one(addPlacement(piece, where, w, h, what), `Place the ${what} on ${piece.name}`);
        const where = centred ? 'centred on the piece' : 'here';
        // The class of the picked accessory says what it is; otherwise it is asked.
        const label = own?.cls?.markLabel;
        const kinds = label ? [label] : ['embroidery', 'print', 'patch'];
        const nameOf = (what: string) => (label ? own.name : cap(what));
        return [
          ...kinds.map((what) => ({
            title: `${nameOf(what)} ${cm(w)} × ${cm(h)}, ${where}`,
            detail: label
              ? 'Shown on the pattern with its picture, in this size.'
              : what === 'patch'
                ? 'A patch or appliqué sewn on.'
                : 'Shown as its box; the artwork is the picture of its material.',
            make: make(what, at),
          })),
          ...(centred
            ? []
            : [
                {
                  title: `${nameOf(kinds[0]!)}, centred on the piece`,
                  detail: 'At this height, in the middle.',
                  make: make(kinds[0]!, middle),
                },
              ]),
        ];
      }
      case 'note':
        return QUICK_NOTES.map((n) => ({
          title: n,
          detail: 'Written on the piece.',
          make: () => one(addNote(piece, target.at, n), `Add a note to ${piece.name}`),
        }));
      case 'stitch': {
        if (!target.edge) return [];
        const d = sizeMm ?? 6;
        return [
          {
            title: `Topstitch ${d} mm from the ${edgeName(target.edge)}`,
            detail: 'A stitch line along the seam, inside the piece.',
            make: () =>
              one(
                addTopstitch(piece, target.edge!, d),
                `Topstitch the ${edgeName(target.edge!)} of ${piece.name}`,
              ),
          },
          {
            title: `Edge stitch 2 mm from the ${edgeName(target.edge)}`,
            detail: 'Close to the edge.',
            make: () =>
              one(
                addTopstitch(piece, target.edge!, 2),
                `Edge stitch the ${edgeName(target.edge!)} of ${piece.name}`,
              ),
          },
          {
            title: `Gather the ${edgeName(target.edge)}`,
            detail: 'Gathering rows marked along the seam.',
            make: () =>
              one(
                addGather(piece, target.edge!),
                `Gather the ${edgeName(target.edge!)} of ${piece.name}`,
              ),
          },
        ];
      }
    }
    return [];
  }, [target, tool, count, sizeMm, height, pieces, suggestions, a.family, madeOf, a.materials]);

  const preview = useMemo(() => choices[choice]?.make() ?? null, [choices, choice]);

  const pick = (i: number) => {
    const c = choices[i];
    if (!c) return;
    const change = c.make();
    if (change) a.onChange(withMaterials(change, byId, madeOf));
    setTarget(null);
  };
  const addText = () => {
    const piece = target ? byId(target.pieceId) : null;
    if (!piece || !target || !text.trim()) return;
    a.onChange({
      upsert: [addNote(piece, target.at, text)],
      remove: [],
      label: `Add a note to ${piece.name}`,
    });
    setText('');
    setTarget(null);
  };

  const down = (p: Pt): boolean => {
    if (!active) return false;
    const h = hit(p);
    if (!h) {
      setTarget(null);
      return false;
    }
    if (tool === 'stitch' && !h.edge && h.mark === null) {
      a.onSelect(h.pieceId);
      setTarget(null);
      return true;
    }
    a.onSelect(h.pieceId);
    setChoice(0);
    setTarget(h);
    return true;
  };
  const key = (k: string): boolean => {
    if (!active || !target) return false;
    if (k === 'escape') {
      setTarget(null);
      return true;
    }
    if (k === 'enter' && tool !== 'note') {
      pick(0);
      return true;
    }
    const n = Number(k);
    if (tool !== 'note' && n >= 1 && n <= choices.length) {
      pick(n - 1);
      return true;
    }
    return false;
  };

  // ── overlay ──
  const k = 1 / zoom;
  const svg: ReactNode = !active ? null : (
    <g pointerEvents="none" data-testid="mark-layer">
      {suggestions.map((s, i) => {
        const o = offset(s.piece);
        return (
          <g key={i} data-testid="drill-suggestion">
            <circle
              cx={s.p.x + o.x}
              cy={s.p.y + o.y}
              r={6 * k}
              fill="#fff"
              fillOpacity={0.6}
              stroke="#ea580c"
              strokeWidth={1.5}
              strokeDasharray="3 2"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
      {preview?.upsert.map((pc) => {
        const orig = byId(pc.pieceId);
        const o = orig ? offset(orig) : { x: 0, y: 0 };
        const before = new Set((orig?.markings ?? []).map((m) => JSON.stringify(m)));
        return (
          <g key={pc.pieceId} transform={`translate(${o.x} ${o.y})`}>
            {pc.outline !== orig?.outline ? (
              <polygon
                points={pc.outline.map((q) => `${q.x},${q.y}`).join(' ')}
                fill="none"
                stroke="#7c3aed"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {(pc.markings ?? [])
              .filter((m) => !before.has(JSON.stringify(m)))
              .map((m, i) =>
                m.points.length === 1 ? (
                  <circle
                    key={i}
                    cx={m.points[0]!.x}
                    cy={m.points[0]!.y}
                    r={4 * k}
                    fill="none"
                    stroke="#7c3aed"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                ) : (
                  <polyline
                    key={i}
                    points={m.points.map((q) => `${q.x},${q.y}`).join(' ')}
                    fill="none"
                    stroke="#7c3aed"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                ),
              )}
          </g>
        );
      })}
    </g>
  );

  // ── panel ──
  const piece = target ? byId(target.pieceId) : null;
  const focusX = target && piece ? offset(piece).x + target.at.x : null;
  const side: 'left' | 'right' =
    focusX !== null && focusX < (a.visible.x0 + a.visible.x1) / 2 ? 'right' : 'left';
  let panel: ReactNode = null;
  if (active && target && piece && (choices.length || tool === 'note')) {
    panel = (
      <SuggestionCard
        title={target.edge ? `${cap(edgeName(target.edge))} of ${piece.name}` : piece.name}
        items={choices.map((c) => ({ title: c.title, detail: c.detail }))}
        active={choice}
        onHover={setChoice}
        onPick={pick}
        onClose={() => setTarget(null)}
        side={side}
        testId="mark-suggestions"
      >
        {tool === 'buttons' && target.mark === null ? (
          <>
            <label className="flex items-center gap-1.5">
              Buttons
              <input
                type="number"
                min={2}
                max={14}
                className="h-6 w-14 rounded border px-1 text-right"
                placeholder="auto"
                value={count ?? ''}
                onChange={(e) => setCount(Number(e.target.value) || null)}
                aria-label="Number of buttons"
                data-testid="button-count"
              />
            </label>
            <label className="flex items-center gap-1.5">
              Size
              <input
                type="number"
                min={5}
                max={40}
                className="h-6 w-14 rounded border px-1 text-right"
                placeholder="auto"
                value={sizeMm ?? ''}
                onChange={(e) => setSize(Number(e.target.value) || null)}
                aria-label="Button size (mm)"
                data-testid="button-size"
              />
              mm
            </label>
          </>
        ) : null}
        {tool === 'motif' && target.mark === null ? (
          <>
            {(
              [
                ['Width', sizeMm, setSize, 'motif-width'],
                ['Height', height, setHeight, 'motif-height'],
              ] as const
            ).map(([label, v, set, id]) => (
              <label key={id} className="flex items-center gap-1.5">
                {label}
                <input
                  type="number"
                  min={5}
                  max={1000}
                  className="h-6 w-16 rounded border px-1 text-right"
                  placeholder={String(sizeMm ?? made('motif')?.sizeMm ?? 80)}
                  value={v ?? ''}
                  onChange={(e) => set(Number(e.target.value) || null)}
                  aria-label={`${label} of the design (mm)`}
                  data-testid={id}
                />
                mm
              </label>
            ))}
          </>
        ) : null}
        {tool === 'drill' && target.mark === null ? (
          <label className="flex items-center gap-1.5">
            Eyelet Ø
            <input
              type="number"
              min={2}
              max={60}
              className="h-6 w-14 rounded border px-1 text-right"
              placeholder="5"
              value={sizeMm ?? ''}
              onChange={(e) => setSize(Number(e.target.value) || null)}
              aria-label="Eyelet size (mm)"
              data-testid="eyelet-size"
            />
            mm
          </label>
        ) : null}
        {tool === 'placement' && target.mark === null ? (
          <label className="flex items-center gap-1.5">
            Width
            <input
              type="number"
              min={10}
              max={400}
              className="h-6 w-16 rounded border px-1 text-right"
              placeholder="120"
              value={sizeMm ?? ''}
              onChange={(e) => setSize(Number(e.target.value) || null)}
              aria-label="Pocket width (mm)"
            />
            mm
          </label>
        ) : null}
        {tool === 'stitch' && target.mark === null ? (
          <label className="flex items-center gap-1.5">
            Distance
            <input
              type="number"
              min={1}
              max={50}
              className="h-6 w-14 rounded border px-1 text-right"
              placeholder="6"
              value={sizeMm ?? ''}
              onChange={(e) => setSize(Number(e.target.value) || null)}
              aria-label="Topstitch distance (mm)"
            />
            mm
          </label>
        ) : null}
        {tool === 'note' && target.mark === null ? (
          <form
            className="flex flex-1 items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              addText();
            }}
          >
            <input
              ref={noteInput}
              className="h-6 min-w-0 flex-1 rounded border px-1"
              placeholder="Your note…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Note text"
              data-testid="note-text"
              maxLength={80}
            />
            <button
              type="submit"
              className="h-6 rounded-md border border-primary bg-primary px-2 text-primary-foreground"
              data-testid="note-add"
            >
              Add
            </button>
          </form>
        ) : null}
      </SuggestionCard>
    );
  } else if (active) {
    const hints: Record<string, string> = {
      buttons:
        'Click a front piece: the editor spaces the buttons along the centre front (and adds a button stand if there is none).',
      drill: suggestions.length
        ? `${suggestions.length} dart point${suggestions.length > 1 ? 's have' : ' has'} no drill hole (orange) — click one, or anywhere for a drill hole.`
        : 'Click inside a piece to add a hole or an eyelet.',
      motif:
        'Click where the embroidery, print or patch goes. Near the middle it is centred on the piece.',
      placement:
        'Click where a pocket or label goes (on a back piece the brand label is suggested at the centre back).',
      note: 'Click on a piece to write a note on it.',
      stitch: 'Click a seam to topstitch, edge stitch or gather it.',
    };
    panel = (
      <div
        className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-md border bg-background/95 px-3 py-1.5 text-[12px] text-muted-foreground shadow-sm"
        data-testid="mark-hint"
      >
        {hints[tool]}
      </div>
    );
  }

  return { down, key, svg, panel, busy: !!target };
}

/** "11 mm, 4 holes" → 11; "8 cm" → 80. */
const sizeIn = (text: string | null): number | null => {
  const m = /(\d+(?:[.,]\d+)?)\s*(mm|cm)/i.exec(text ?? '');
  const n = m ? Number(m[1]!.replace(',', '.')) * (m[2]!.toLowerCase() === 'cm' ? 10 : 1) : 0;
  return n >= 2 && n <= 1000 ? n : null;
};

/** The middle of a piece: its fold when it is drawn as a half. */
const centreX = (p: PatternPiece): number => {
  if (p.foldLine) return (p.foldLine.from.x + p.foldLine.to.x) / 2;
  const b = pieceBounds(p);
  return b.x + b.width / 2;
};

/** What a mark is made of, if it is something that is bought. */
export function markMaterialKind(m: PatternMarking): MarkMaterialKind | null {
  const label = m.label ?? '';
  if (m.kind === 'button') return 'button';
  if (m.kind === 'drill') return /^eyelet/.test(label) ? 'hole' : null;
  if (m.kind === 'placement')
    return MOTIF_LABEL.test(label) ? 'motif' : /label/.test(label) ? 'label' : null;
  return null;
}

/** New marks take the material picked for their kind (ADR-133). */
function withMaterials(
  change: PieceChange,
  before: (id: string) => PatternPiece | null,
  madeOf: Partial<Record<MarkMaterialKind, string | null>>,
): PieceChange {
  return {
    ...change,
    upsert: change.upsert.map((p) => {
      const old = new Set(before(p.pieceId)?.markings ?? []);
      return {
        ...p,
        ...(p.markings
          ? {
              markings: p.markings.map((m) => {
                const kind = old.has(m) ? null : markMaterialKind(m);
                const id = kind ? madeOf[kind] : null;
                return id ? { ...m, materialId: id } : m;
              }),
            }
          : {}),
      };
    }),
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
