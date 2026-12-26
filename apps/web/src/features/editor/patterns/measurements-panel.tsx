'use client';

import type { PatternPiece } from '@ai-designer/garment-model';
import {
  measureKey,
  measurePiece,
  type MeasureTarget,
  measureValue,
  movingEnd,
  setMeasurementKeeping,
} from '@ai-designer/pattern-model';
import { LockIcon, LockOpenIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { fmt, parseLength, type Unit } from '@/features/patterns/options';
import { cn } from '@/lib/utils';

import { useChangePieces, usePatternUi } from './pattern-ui';

/**
 * Measurements of the selected piece in one place (owner request R4, ADR-096): overall size, every
 * edge (length, slant, curve depth, angle to the grain), the corner angles, construction (darts,
 * notches, buttons, pleats) and how each seam matches its partner. Lengths, depths, angles, width
 * and length can be typed; the piece changes as little as it can, locked values stay (or the change
 * is refused with the reason), and each change is one undo step. Joined pieces that no longer fit
 * are asked about in Messages.
 */

const name = (edge: string) => edge.replace(/_/g, ' ');

export function MeasurementsPanel({
  piece,
  pieces,
  unit,
  disabled,
}: {
  piece: PatternPiece;
  pieces: readonly PatternPiece[];
  unit: Unit;
  disabled: boolean;
}) {
  const m = useMemo(() => measurePiece(piece, pieces), [piece, pieces]);
  const changePieces = useChangePieces();
  const { setMeasureHover } = usePatternUi();
  // Locks per piece (UI state; kept while the editor is open).
  const [locks, setLocks] = useState<Record<string, Record<string, MeasureTarget>>>({});
  const mine = locks[piece.pieceId] ?? {};
  const [error, setError] = useState<string | null>(null);

  const labelOf = (t: MeasureTarget) =>
    t.kind === 'width'
      ? 'width'
      : t.kind === 'length'
        ? 'length'
        : t.kind === 'edge-length'
          ? `${name(t.edge)} length`
          : t.kind === 'edge-depth'
            ? `${name(t.edge)} curve depth`
            : `corner ${m.corners.find((c) => c.node === t.node)?.label ?? ''}`;
  const show = (t: MeasureTarget, v: number) =>
    t.kind === 'corner' ? `${v.toFixed(1)}°` : `${fmt(v, unit)} ${unit}`;

  const set = (t: MeasureTarget, value: number): boolean => {
    setError(null);
    const before = measureValue(m, t);
    if (before === null || Math.abs(before - value) < 0.05) return false;
    const r = setMeasurementKeeping(piece, t, value, Object.values(mine));
    if (!r.ok) {
      setError(
        `Not changed — locked ${r.broken
          .map(
            (b) =>
              `${labelOf(b.target)} would go ${show(b.target, b.from)} → ${show(b.target, b.to)}`,
          )
          .join('; ')}.`,
      );
      return false;
    }
    const got = measureValue(measurePiece(r.piece), t);
    changePieces({
      upsert: [r.piece],
      remove: [],
      label: `${piece.name}: ${labelOf(t)} ${show(t, before)} → ${show(t, got ?? value)}`,
    });
    return true;
  };
  const toggleLock = (t: MeasureTarget) => {
    const k = measureKey(t);
    const next = { ...mine };
    if (next[k]) delete next[k];
    else next[k] = t;
    setLocks({ ...locks, [piece.pieceId]: next });
  };

  const row = (
    t: MeasureTarget,
    label: ReactNode,
    value: number,
    extra?: ReactNode,
    hover?: { edge?: string; point?: { x: number; y: number } },
  ) => {
    const k = measureKey(t);
    const locked = !!mine[k];
    return (
      <div
        key={k}
        className="flex items-center gap-1.5 py-0.5"
        data-testid="measure-row"
        data-key={k}
        onMouseEnter={() => hover && setMeasureHover({ pieceId: piece.pieceId, ...hover })}
        onMouseLeave={() => setMeasureHover(null)}
      >
        <span className="min-w-0 flex-1 truncate capitalize">{label}</span>
        {extra ? <span className="shrink-0 text-[10px] text-muted-foreground">{extra}</span> : null}
        <ValueInput
          key={`${k}:${value}`}
          value={value}
          unit={t.kind === 'corner' ? 'deg' : unit}
          disabled={disabled || locked}
          onCommit={(v) => set(t, v)}
          testId={`measure-${k}`}
        />
        <button
          type="button"
          className={cn(
            'rounded p-0.5',
            locked ? 'text-primary' : 'text-muted-foreground hover:bg-accent',
          )}
          aria-pressed={locked}
          aria-label={`${locked ? 'Unlock' : 'Lock'} ${typeof label === 'string' ? label : k}`}
          title={locked ? 'Locked: kept while other values change' : 'Lock this value'}
          onClick={() => toggleLock(t)}
          data-testid={`lock-${k}`}
        >
          {locked ? <LockIcon className="size-3" /> : <LockOpenIcon className="size-3" />}
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 text-[12px]" data-testid="measurements-panel">
      {error ? (
        <p
          className="rounded-md border border-destructive/50 p-2 text-[11px] text-destructive"
          data-testid="measure-error"
        >
          {error}
        </p>
      ) : null}
      <Group title="Overall">
        {row({ kind: 'width' }, 'Width', m.widthMm)}
        {row({ kind: 'length' }, 'Length (along the grain)', m.lengthMm)}
        <div className="flex justify-between py-0.5 text-muted-foreground">
          <span>Area</span>
          <span data-testid="measure-area">{m.areaCm2} cm²</span>
        </div>
      </Group>

      <Group title="Edges">
        {m.edges.map((e) => (
          <div
            key={e.edge}
            className="flex flex-col border-b pb-1 last:border-0"
            data-testid="measure-edge"
            data-edge={e.edge}
          >
            {row(
              { kind: 'edge-length', edge: e.edge },
              name(e.edge),
              e.lengthMm,
              e.straight
                ? e.grainAngleDeg !== null
                  ? `straight · ${e.grainAngleDeg}° to grain`
                  : 'straight'
                : `slant ${fmt(e.chordMm, unit)}`,
              { edge: e.edge },
            )}
            {!e.straight
              ? row(
                  { kind: 'edge-depth', edge: e.edge },
                  `↳ ${name(e.edge)} curve depth`,
                  e.depthMm,
                  undefined,
                  {
                    edge: e.edge,
                  },
                )
              : null}
            <span className="pl-3 text-[10px] text-muted-foreground">
              Changing the length moves its {movingEnd(piece, e.edge) === 'end' ? 'last' : 'first'}{' '}
              point.
            </span>
          </div>
        ))}
      </Group>

      <Group title="Corners">
        {m.corners.map((c) =>
          row({ kind: 'corner', node: c.node }, c.label, c.angleDeg, 'inside', { point: c.at }),
        )}
      </Group>

      {m.darts.length || m.notches.length || m.buttons.length || m.pleats.length ? (
        <Group title="Construction">
          {m.darts.map((d, i) => (
            <Info
              key={`d${i}`}
              label={d.label}
              value={`intake ${fmt(d.widthMm, unit)} · legs ${fmt(d.lengthMm, unit)} ${unit}`}
            />
          ))}
          {m.pleats.map((p, i) => (
            <Info key={`p${i}`} label={p.label} value={`depth ${fmt(p.depthMm, unit)} ${unit}`} />
          ))}
          {m.notches.map((n, i) => (
            <Info
              key={`n${i}`}
              label={`Notch on the ${name(n.edge)}`}
              value={`${fmt(n.fromStartMm, unit)} ${unit} from its start`}
              onHover={(on) => setMeasureHover(on ? { pieceId: piece.pieceId, point: n.at } : null)}
            />
          ))}
          {m.buttons.map((b, i) => (
            <Info
              key={`b${i}`}
              label={`${b.count} buttons`}
              value={b.spacingMm !== null ? `${fmt(b.spacingMm, unit)} ${unit} apart` : ''}
            />
          ))}
        </Group>
      ) : null}

      {m.matching.length ? (
        <Group title="Matching">
          {m.matching.map((x) => (
            <div
              key={`${x.edge}${x.partner}`}
              className="flex flex-col py-0.5"
              data-testid="measure-match"
            >
              <span className="capitalize">
                {name(x.edge)} ↔ {x.partner}
              </span>
              <span
                className={cn(
                  'text-[11px]',
                  x.status === 'ok' ? 'text-muted-foreground' : 'text-destructive',
                )}
              >
                {Math.abs(x.differenceMm) < 0.5
                  ? 'Same length'
                  : `${fmt(Math.abs(x.differenceMm), unit)} ${unit} ${x.differenceMm > 0 ? 'longer' : 'shorter'} than its partner`}
                {x.status === 'ok' ? '' : ' — does not fit'}
              </span>
            </div>
          ))}
        </Group>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col" aria-label={title}>
      <h3 className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Info({
  label,
  value,
  onHover,
}: {
  label: string;
  value: string;
  onHover?: (on: boolean) => void;
}) {
  return (
    <div
      className="flex justify-between gap-2 py-0.5"
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span className="shrink-0 text-muted-foreground">{value}</span>
    </div>
  );
}

/** A value typed in the user's unit (or degrees); Enter or leaving the field sets it. */
function ValueInput({
  value,
  unit,
  disabled,
  onCommit,
  testId,
}: {
  value: number;
  unit: Unit | 'deg';
  disabled: boolean;
  /** False when the value was not taken (the field shows the current value again). */
  onCommit: (mmOrDeg: number) => boolean;
  testId: string;
}) {
  const shown = unit === 'deg' ? value.toFixed(1) : fmt(value, unit);
  const [text, setText] = useState(shown);
  const commit = () => {
    const v = unit === 'deg' ? Number.parseFloat(text.replace(',', '.')) : parseLength(text, unit);
    if (v === null || !Number.isFinite(v) || v <= 0) {
      setText(shown);
      return;
    }
    if (text !== shown && !onCommit(v)) setText(shown);
  };
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <input
        className="h-6 w-16 rounded border bg-background px-1 text-right text-[12px] disabled:opacity-60"
        value={text}
        disabled={disabled}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
          if (e.key === 'Escape') setText(shown);
          e.stopPropagation();
        }}
        data-testid={testId}
      />
      <span className="w-5 text-[10px] text-muted-foreground">{unit === 'deg' ? '°' : unit}</span>
    </span>
  );
}
