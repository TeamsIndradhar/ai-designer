'use client';

import {
  type Ornament,
  OrnamentKinds,
  type PatternSpec,
  type RecipeAnchor,
} from '@ai-designer/garment-model';
import { bodyPieces, draftPattern } from '@ai-designer/pattern-model';
import { Fragment, useMemo } from 'react';

import { SimpleSelect } from '@/components/ui/select';

import { OptionCard, OptionCell } from './pattern-forms';

const KIND_LABEL: Record<Ornament['kind'], string> = {
  bow: 'Bow',
  rosette: 'Rosette',
  flower: 'Fabric flower',
  petals: 'Petals',
};

const MAX = 8;

/** The kinds a garment has, and the ones it could get. */
export function splitOrnaments(spec: PatternSpec) {
  const list = spec.style.ornaments ?? [];
  const has = (k: Ornament['kind']) => list.some((o) => o.kind === k);
  return {
    used: OrnamentKinds.filter(has),
    unused: list.length >= MAX ? [] : OrnamentKinds.filter((k) => !has(k)),
  };
}

/** Where on the piece, as anchors (the recipe anchors, G5). */
const SPOTS: Record<string, { label: string; at: RecipeAnchor }> = {
  cf_waist: { label: 'Centre waist', at: { landmark: 'cf_waist' } },
  side_waist: {
    label: 'Waist, at the side',
    at: { landmark: 'side_waist', offset: { x: -40, y: -20 } },
  },
  shoulder: { label: 'Shoulder', at: { seam: 'shoulder', at: 0.6, offset: { x: 0, y: 30 } } },
  neckline: { label: 'Neckline', at: { seam: 'neck', at: 0.6, offset: { x: 10, y: 20 } } },
  hem: { label: 'Above the hem', at: { landmark: 'side_hem', offset: { x: -60, y: -120 } } },
};
const spotOf = (a: RecipeAnchor) =>
  Object.entries(SPOTS).find(([, s]) => JSON.stringify(s.at) === JSON.stringify(a))?.[0] ??
  'custom';

/**
 * Sculptural trims of a garment (G6 part 2, ADR-113): bows, rosettes, flowers and petals on a piece
 * — approximate pieces + a placement mark, to be made on the toile.
 */
export function OrnamentsForm({
  spec,
  part,
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  part: 'used' | 'unused';
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean | undefined;
}) {
  const list = spec.style.ornaments ?? [];
  const bodies = useMemo(() => bodyPieces(draftPattern(spec)), [spec]);
  if (!bodies.length) return null;
  const set = (next: Ornament[], label: string) => {
    const style = { ...spec.style };
    if (next.length) style.ornaments = next;
    else delete style.ornaments;
    onChange({ ...spec, style }, label);
  };
  const patch = (i: number, p: Partial<Ornament>, label: string) =>
    set(
      list.map((o, j) => (j === i ? { ...o, ...p } : o)),
      label,
    );
  const select = (
    label: string,
    value: string,
    options: { value: string; label: string }[],
    onPick: (v: string) => void,
  ) => (
    <OptionCell label={label}>
      <SimpleSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        onValueChange={onPick}
        options={options}
      />
    </OptionCell>
  );
  /** How many of a kind: "None" takes them off. */
  const count = (k: Ornament['kind']) => {
    const mine = list.filter((o) => o.kind === k);
    const room = MAX - (list.length - mine.length);
    return (
      <OptionCell key={k} label={part === 'used' ? 'How many' : KIND_LABEL[k]}>
        <SimpleSelect
          aria-label={KIND_LABEL[k]}
          data-testid={`ornament-${k}`}
          value={String(mine.length)}
          disabled={!!disabled}
          onValueChange={(v) => {
            const n = Number(v);
            const next = [...list];
            while (next.filter((o) => o.kind === k).length > n)
              next.splice(
                next.findLastIndex((o) => o.kind === k),
                1,
              );
            while (next.filter((o) => o.kind === k).length < n) {
              const used = new Set(next.map((o) => o.id));
              let id = 1;
              while (used.has(`${k[0]}${id}`)) id++;
              next.push({
                id: `${k[0]}${id}`,
                kind: k,
                piece: bodies[0]!.template,
                at: SPOTS['cf_waist']!.at,
                sizeMm: k === 'bow' ? 150 : 100,
                count: 6,
                fabric: 'self',
              });
            }
            set(next, `${KIND_LABEL[k]}: ${n || 'none'}`);
          }}
          options={Array.from({ length: Math.min(room, 6) + 1 }, (_, i) => ({
            value: String(i),
            label: i ? String(i) : 'None',
          }))}
        />
      </OptionCell>
    );
  };
  if (part === 'unused') return <>{splitOrnaments(spec).unused.map(count)}</>;
  return (
    <>
      {splitOrnaments(spec).used.map((k) => {
        const many = list.filter((o) => o.kind === k).length > 1;
        let n = 0;
        return (
          <OptionCard key={k} title={KIND_LABEL[k]}>
            {count(k)}
            <p className="self-end text-[11px] text-status-needs-review">Make it on the toile</p>
            {list.map((o, i) => {
              if (o.kind !== k) return null;
              n += 1;
              const no = n;
              const nth = (label: string) => (many ? `${label} (${no})` : label);
              const spot = spotOf(o.at);
              return (
                <Fragment key={o.id}>
                  {select(
                    nth('On'),
                    o.piece,
                    bodies.map((b) => ({ value: b.template, label: b.name })),
                    (v) =>
                      patch(i, { piece: v }, `${KIND_LABEL[o.kind]} on ${v.replaceAll('_', ' ')}`),
                  )}
                  {select(
                    nth('Where'),
                    spot,
                    [
                      ...Object.entries(SPOTS).map(([value, s]) => ({ value, label: s.label })),
                      ...(spot === 'custom' ? [{ value: 'custom', label: 'As drawn' }] : []),
                    ],
                    (v) =>
                      SPOTS[v] &&
                      patch(
                        i,
                        { at: SPOTS[v]!.at },
                        `${KIND_LABEL[o.kind]}: ${SPOTS[v]!.label.toLowerCase()}`,
                      ),
                  )}
                  {select(
                    nth('Size'),
                    String(o.sizeMm),
                    [60, 90, 120, 150, 200, 260, 350].map((v) => ({
                      value: String(v),
                      label: `${v / 10} cm`,
                    })),
                    (v) =>
                      patch(i, { sizeMm: Number(v) }, `${KIND_LABEL[o.kind]} ${Number(v) / 10} cm`),
                  )}
                  {o.kind === 'flower' || o.kind === 'petals'
                    ? select(
                        nth('Petals'),
                        String(o.count),
                        [3, 5, 6, 8, 10, 12].map((v) => ({ value: String(v), label: String(v) })),
                        (v) => patch(i, { count: Number(v) }, `${KIND_LABEL[o.kind]}: ${v} petals`),
                      )
                    : null}
                </Fragment>
              );
            })}
          </OptionCard>
        );
      })}
    </>
  );
}
