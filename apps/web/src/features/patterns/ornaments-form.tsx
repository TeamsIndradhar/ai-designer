'use client';

import {
  type Ornament,
  OrnamentKinds,
  type PatternSpec,
  type RecipeAnchor,
} from '@ai-designer/garment-model';
import { bodyPieces, draftPattern } from '@ai-designer/pattern-model';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';

const KIND_LABEL: Record<Ornament['kind'], string> = {
  bow: 'Bow',
  rosette: 'Rosette',
  flower: 'Fabric flower',
  petals: 'Petals',
};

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
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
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
    <div className="flex flex-col gap-1">
      <Label className="text-[12px]">{label}</Label>
      <SimpleSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        onValueChange={onPick}
        options={options}
      />
    </div>
  );
  return (
    <section className="flex flex-col gap-1.5" data-testid="ornaments-form">
      <h4 className="text-[12px] font-semibold">Bows and flowers</h4>
      {list.map((o, i) => {
        const spot = spotOf(o.at);
        return (
          <div key={o.id} className="grid grid-cols-2 gap-2 rounded-md border p-2">
            <div className="col-span-2 flex items-center justify-between">
              <span className="text-[12px] font-medium">
                {KIND_LABEL[o.kind]}
                <span className="ml-1 rounded bg-status-needs-review/15 px-1 text-[10px] text-status-needs-review">
                  make on the toile
                </span>
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove the ${KIND_LABEL[o.kind].toLowerCase()}`}
                disabled={disabled}
                onClick={() =>
                  set(
                    list.filter((_, j) => j !== i),
                    `Remove ${KIND_LABEL[o.kind].toLowerCase()}`,
                  )
                }
              >
                <Trash2Icon />
              </Button>
            </div>
            {select(
              'On',
              o.piece,
              bodies.map((b) => ({ value: b.template, label: b.name })),
              (v) => patch(i, { piece: v }, `${KIND_LABEL[o.kind]} on ${v.replaceAll('_', ' ')}`),
            )}
            {select(
              'Where',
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
              'Size',
              String(o.sizeMm),
              [60, 90, 120, 150, 200, 260, 350].map((v) => ({
                value: String(v),
                label: `${v / 10} cm`,
              })),
              (v) => patch(i, { sizeMm: Number(v) }, `${KIND_LABEL[o.kind]} ${Number(v) / 10} cm`),
            )}
            {o.kind === 'flower' || o.kind === 'petals'
              ? select(
                  'Petals',
                  String(o.count),
                  [3, 5, 6, 8, 10, 12].map((v) => ({ value: String(v), label: String(v) })),
                  (v) => patch(i, { count: Number(v) }, `${KIND_LABEL[o.kind]}: ${v} petals`),
                )
              : null}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-1.5">
        {OrnamentKinds.map((k) => (
          <Button
            key={k}
            size="sm"
            variant="outline"
            className="h-6 gap-1 px-2 text-xs"
            disabled={disabled || list.length >= 8}
            data-testid={`add-ornament-${k}`}
            onClick={() => {
              const used = new Set(list.map((o) => o.id));
              let n = 1;
              while (used.has(`${k[0]}${n}`)) n++;
              set(
                [
                  ...list,
                  {
                    id: `${k[0]}${n}`,
                    kind: k,
                    piece: bodies[0]!.template,
                    at: SPOTS['cf_waist']!.at,
                    sizeMm: k === 'bow' ? 150 : 100,
                    count: 6,
                    fabric: 'self',
                  },
                ],
                `Add ${KIND_LABEL[k].toLowerCase()}`,
              );
            }}
          >
            <PlusIcon /> {KIND_LABEL[k]}
          </Button>
        ))}
      </div>
    </section>
  );
}
