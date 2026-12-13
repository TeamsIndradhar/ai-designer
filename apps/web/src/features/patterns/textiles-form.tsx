'use client';

import {
  type PatternSpec,
  type TextileItem,
  TextileFinishes,
  TextileKinds,
} from '@ai-designer/garment-model';
import { textileSize } from '@ai-designer/pattern-model';
import { PlusIcon, Trash2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';

const KIND_LABEL: Record<TextileItem['kind'], string> = { dupatta: 'Dupatta', saree: 'Saree' };
const FINISH_LABEL: Record<TextileItem['finish'], string> = {
  none: 'None',
  rolled: 'Rolled hem',
  tassels: 'Tassels',
  lace: 'Lace edging',
  fringe: 'Fringe',
};
const BORDERS = [0, 25, 50, 75, 100, 150];

/**
 * Dupattas and sarees worn with the outfit (G4 part 2, ADR-108): not cut from a pattern — their
 * size, border and finish go to the bill of materials.
 */
export function TextilesForm({
  spec,
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
}) {
  const items = spec.textiles ?? [];
  const set = (list: TextileItem[], label: string) => {
    const next: PatternSpec = { ...spec };
    if (list.length) next.textiles = list;
    else delete next.textiles;
    onChange(next, label);
  };
  const patch = (i: number, p: Partial<TextileItem>, label: string) =>
    set(
      items.map((t, j) => (j === i ? { ...t, ...p } : t)),
      label,
    );
  const cm = (mm: number) => String(Math.round(mm / 10));
  return (
    <section className="flex flex-col gap-2" data-testid="textiles-form">
      <h3 className="text-[12px] font-semibold">Dupatta / saree</h3>
      {items.map((t, i) => {
        const size = textileSize(t, spec.audience);
        const name = KIND_LABEL[t.kind];
        const length = (field: 'lengthMm' | 'widthMm', label: string) => (
          <div className="flex flex-col gap-1">
            <Label className="text-[12px]">{label} (cm)</Label>
            <Input
              aria-label={`${name} ${label.toLowerCase()}`}
              className="h-7 text-[12px]"
              defaultValue={cm(size[field])}
              disabled={disabled}
              onBlur={(e) => {
                const v = Number(e.target.value.replace(',', '.'));
                if (Number.isFinite(v) && v > 0 && Math.round(v * 10) !== size[field])
                  patch(
                    i,
                    { [field]: Math.round(v * 10) },
                    `${name} ${label.toLowerCase()} ${v} cm`,
                  );
              }}
            />
          </div>
        );
        return (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-md border p-2">
            <div className="col-span-2 flex items-center justify-between">
              <span className="text-[12px] font-medium">{name}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove the ${name.toLowerCase()}`}
                disabled={disabled}
                onClick={() =>
                  set(
                    items.filter((_, j) => j !== i),
                    `Remove ${name}`,
                  )
                }
              >
                <Trash2Icon />
              </Button>
            </div>
            {length('lengthMm', 'Length')}
            {length('widthMm', 'Width')}
            <div className="flex flex-col gap-1">
              <Label className="text-[12px]">Border</Label>
              <SimpleSelect
                aria-label={`${name} border`}
                value={String(t.borderMm)}
                disabled={disabled}
                onValueChange={(v) => patch(i, { borderMm: Number(v) }, `${name} border ${v} mm`)}
                options={BORDERS.map((b) => ({
                  value: String(b),
                  label: b ? `${b / 10} cm` : 'None',
                }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[12px]">Finish</Label>
              <SimpleSelect
                aria-label={`${name} finish`}
                value={t.finish}
                disabled={disabled}
                onValueChange={(v) =>
                  patch(
                    i,
                    { finish: v as TextileItem['finish'] },
                    `${name} finish: ${FINISH_LABEL[v as TextileItem['finish']]}`,
                  )
                }
                options={TextileFinishes.map((f) => ({ value: f, label: FINISH_LABEL[f] }))}
              />
            </div>
          </div>
        );
      })}
      {items.length < 3 ? (
        <div className="flex flex-wrap gap-1.5">
          {TextileKinds.map((k) => (
            <Button
              key={k}
              size="sm"
              variant="outline"
              className="h-6 gap-1 px-2 text-xs"
              disabled={disabled}
              data-testid={`add-textile-${k}`}
              onClick={() =>
                set(
                  [
                    ...items,
                    { kind: k, lengthMm: null, widthMm: null, borderMm: 0, finish: 'rolled' },
                  ],
                  `Add ${KIND_LABEL[k]}`,
                )
              }
            >
              <PlusIcon /> {KIND_LABEL[k]}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
