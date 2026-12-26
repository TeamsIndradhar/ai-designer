'use client';

import {
  type PatternSpec,
  type TextileItem,
  TextileFinishes,
  TextileKinds,
} from '@ai-designer/garment-model';
import { textileSize } from '@ai-designer/pattern-model';

import { SimpleSelect } from '@/components/ui/select';

import { YES_NO } from './layers-form';
import { OptionCard, OptionCell } from './pattern-forms';

const KIND_LABEL: Record<TextileItem['kind'], string> = { dupatta: 'Dupatta', saree: 'Saree' };
const FINISH_LABEL: Record<TextileItem['finish'], string> = {
  none: 'None',
  rolled: 'Rolled hem',
  tassels: 'Tassels',
  lace: 'Lace edging',
  fringe: 'Fringe',
};
/** Usual sizes (cm); the current one is always offered too. */
const LENGTHS: Record<TextileItem['kind'], number[]> = {
  dupatta: [150, 180, 200, 225, 250, 275, 300],
  saree: [450, 500, 550, 600, 650, 700],
};
const WIDTHS = [35, 50, 75, 90, 100, 110, 115, 120];
const BORDERS = [0, 25, 50, 75, 100, 150];

/**
 * Dupattas and sarees worn with the outfit (G4 part 2, ADR-108): not cut from a pattern — their
 * size, border and finish go to the bill of materials.
 */
export function TextilesForm({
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
  const toggle = (k: TextileItem['kind'], on: boolean) => (
    <OptionCell key={k} label={part === 'used' ? 'With this outfit' : KIND_LABEL[k]}>
      <SimpleSelect
        aria-label={KIND_LABEL[k]}
        data-testid={`textile-${k}`}
        value={on ? 'yes' : 'no'}
        disabled={!!disabled}
        onValueChange={(v) => {
          if ((v === 'yes') === on) return;
          if (v === 'no')
            set(
              items.filter((t) => t.kind !== k),
              `Remove ${KIND_LABEL[k]}`,
            );
          else
            set(
              [...items, { kind: k, lengthMm: null, widthMm: null, borderMm: 0, finish: 'rolled' }],
              `Add ${KIND_LABEL[k]}`,
            );
        }}
        options={YES_NO}
      />
    </OptionCell>
  );
  if (part === 'unused')
    return (
      <>
        {TextileKinds.filter((k) => !items.some((t) => t.kind === k)).map((k) => toggle(k, false))}
      </>
    );
  return (
    <>
      {items.map((t, i) => {
        const size = textileSize(t, spec.audience);
        const name = KIND_LABEL[t.kind];
        const length = (field: 'lengthMm' | 'widthMm', label: string, usual: number[]) => {
          const now = Math.round(size[field]) / 10;
          return (
            <OptionCell label={label}>
              <SimpleSelect
                aria-label={`${name} ${label.toLowerCase()}`}
                value={String(now)}
                disabled={!!disabled}
                onValueChange={(v) =>
                  patch(
                    i,
                    { [field]: Math.round(Number(v) * 10) },
                    `${name} ${label.toLowerCase()} ${v} cm`,
                  )
                }
                options={[...new Set([...usual, now])]
                  .sort((a, b) => a - b)
                  .map((v) => ({ value: String(v), label: `${v} cm` }))}
              />
            </OptionCell>
          );
        };
        return (
          <OptionCard key={i} title={name}>
            {toggle(t.kind, true)}
            {length('lengthMm', 'Length', LENGTHS[t.kind])}
            {length('widthMm', 'Width', WIDTHS)}
            <OptionCell label="Border">
              <SimpleSelect
                aria-label={`${name} border`}
                value={String(t.borderMm)}
                disabled={!!disabled}
                onValueChange={(v) => patch(i, { borderMm: Number(v) }, `${name} border ${v} mm`)}
                options={BORDERS.map((b) => ({
                  value: String(b),
                  label: b ? `${b / 10} cm` : 'None',
                }))}
              />
            </OptionCell>
            <OptionCell label="Finish">
              <SimpleSelect
                aria-label={`${name} finish`}
                value={t.finish}
                disabled={!!disabled}
                onValueChange={(v) =>
                  patch(
                    i,
                    { finish: v as TextileItem['finish'] },
                    `${name} finish: ${FINISH_LABEL[v as TextileItem['finish']]}`,
                  )
                }
                options={TextileFinishes.map((f) => ({ value: f, label: FINISH_LABEL[f] }))}
              />
            </OptionCell>
          </OptionCard>
        );
      })}
    </>
  );
}
