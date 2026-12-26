'use client';

import { type Layer, LayerFabrics, type PatternSpec } from '@ai-designer/garment-model';
import { bodyPieces, draftPattern } from '@ai-designer/pattern-model';
import { useMemo } from 'react';

import { SimpleSelect } from '@/components/ui/select';

import { OptionCard, OptionCell } from './pattern-forms';

const KIND_LABEL: Record<Layer['kind'], string> = {
  underskirt: 'Underskirt',
  overskirt: 'Overskirt',
  cape: 'Cape',
  drape: 'Ruching (drape)',
};
const FABRIC_LABEL: Record<Layer['fabric'], string> = {
  self: 'Self fabric',
  sheer: 'Sheer (organza, chiffon)',
  tulle: 'Tulle',
  net: 'Net (can-can)',
  lining: 'Lining',
  contrast: 'Contrast',
};
const NEW: Record<Layer['kind'], Layer> = {
  underskirt: {
    id: 'u',
    kind: 'underskirt',
    fabric: 'tulle',
    tiers: 2,
    fullness: 2.5,
    lengthMm: null,
  },
  overskirt: {
    id: 'o',
    kind: 'overskirt',
    fabric: 'sheer',
    shape: 'gathered',
    open: 'none',
    gather: 2,
    lengthMm: null,
  },
  drape: {
    id: 'd',
    kind: 'drape',
    fabric: 'self',
    piece: 'front',
    direction: 'side_seams',
    gather: 1.8,
  },
  cape: {
    id: 'c',
    kind: 'cape',
    fabric: 'sheer',
    fullness: 'circle',
    open: 'front',
    length: 'hip',
    lengthMm: null,
  },
};

export const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

type Opt = { value: string; label: string };
const opts = (o: Record<string, string>): Opt[] =>
  Object.entries(o).map(([value, label]) => ({ value, label }));

/** The layers a garment has, and the ones it could still get. */
export function splitLayers(spec: PatternSpec): { used: Layer['kind'][]; unused: Layer['kind'][] } {
  const layers = spec.style.layers ?? [];
  const skirted =
    spec.family === 'skirt' ||
    (spec.family === 'dress' && spec.style.waistSeam) ||
    (spec.family === 'top' && spec.style.topType === 'kurta' && spec.style.skirt === 'kali');
  const upper = spec.family !== 'skirt' && spec.family !== 'trousers';
  const kinds = (Object.keys(KIND_LABEL) as Layer['kind'][]).filter((k) =>
    k === 'cape' ? upper : k === 'drape' ? true : skirted,
  );
  const has = (k: Layer['kind']) => layers.some((l) => l.kind === k);
  return {
    used: layers.map((l) => l.kind),
    // The engine takes at most three layers.
    unused: layers.length >= 3 ? [] : kinds.filter((k) => !has(k)),
  };
}

/**
 * Layers of a garment (G6, ADR-112): an underskirt, an overskirt and a cape, each with its own
 * fabric; drafted from the garment's own waist, length and neckline.
 */
export function LayersForm({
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
  const layers = spec.style.layers ?? [];
  const bodies = useMemo(() => bodyPieces(draftPattern(spec)), [spec]);
  const set = (next: Layer[], label: string) => {
    const style = { ...spec.style };
    if (next.length) style.layers = next;
    else delete style.layers;
    onChange({ ...spec, style }, label);
  };
  const patch = (i: number, p: Partial<Layer>, label: string) =>
    set(
      layers.map((l, j) => (j === i ? ({ ...l, ...p } as Layer) : l)),
      label,
    );
  const field = (
    i: number,
    l: Layer,
    key: string,
    label: string,
    options: Opt[],
    value: string,
  ) => (
    <OptionCell label={label}>
      <SimpleSelect
        aria-label={`${KIND_LABEL[l.kind]} ${label.toLowerCase()}`}
        value={value}
        disabled={disabled}
        onValueChange={(v) =>
          patch(
            i,
            { [key]: /^\d+(\.\d+)?$/.test(v) ? Number(v) : v } as Partial<Layer>,
            `${KIND_LABEL[l.kind]}: ${label.toLowerCase()} ${options.find((o) => o.value === v)?.label ?? v}`,
          )
        }
        options={options}
      />
    </OptionCell>
  );
  const toggle = (k: Layer['kind'], on: boolean) => (
    <OptionCell key={k} label={part === 'used' ? 'In this garment' : KIND_LABEL[k]}>
      <SimpleSelect
        aria-label={KIND_LABEL[k]}
        data-testid={`layer-${k}`}
        value={on ? 'yes' : 'no'}
        disabled={!!disabled || (k === 'drape' && !bodies.length)}
        onValueChange={(v) => {
          if ((v === 'yes') === on) return;
          if (v === 'no')
            set(
              layers.filter((l) => l.kind !== k),
              `Remove the ${KIND_LABEL[k].toLowerCase()}`,
            );
          else
            set(
              [
                ...layers,
                k === 'drape' && bodies[0]
                  ? ({ ...NEW.drape, piece: bodies[0].template } as Layer)
                  : NEW[k],
              ],
              `Add ${KIND_LABEL[k].toLowerCase()}`,
            );
        }}
        options={YES_NO}
      />
    </OptionCell>
  );
  if (part === 'unused') return <>{splitLayers(spec).unused.map((k) => toggle(k, false))}</>;
  return (
    <>
      {layers.map((l, i) => (
        <OptionCard key={l.kind} title={KIND_LABEL[l.kind]}>
          {toggle(l.kind, true)}
          {field(
            i,
            l,
            'fabric',
            'Fabric',
            LayerFabrics.map((f) => ({ value: f, label: FABRIC_LABEL[f] })),
            l.fabric,
          )}
          {l.kind === 'underskirt'
            ? field(i, l, 'tiers', 'Tiers', opts({ 1: '1', 2: '2', 3: '3' }), String(l.tiers))
            : null}
          {l.kind === 'overskirt' ? (
            <>
              {field(
                i,
                l,
                'shape',
                'Shape',
                opts({ gathered: 'Gathered', half_circle: 'Half circle', circle: 'Full circle' }),
                l.shape,
              )}
              {field(
                i,
                l,
                'open',
                'Opening',
                opts({ none: 'Closed', front: 'Open at the front' }),
                l.open,
              )}
            </>
          ) : null}
          {l.kind === 'drape' ? (
            <>
              {field(
                i,
                l,
                'piece',
                'Piece',
                bodies.map((b) => ({ value: b.template, label: b.name })),
                l.piece,
              )}
              {field(
                i,
                l,
                'direction',
                'Gathers',
                opts({ side_seams: 'Into the side seams', top_bottom: 'At the top and bottom' }),
                l.direction,
              )}
              {field(
                i,
                l,
                'gather',
                'Fullness',
                opts({ 1.4: '× 1.4', 1.8: '× 1.8', 2.2: '× 2.2', 2.6: '× 2.6' }),
                String(l.gather),
              )}
            </>
          ) : null}
          {l.kind === 'cape' ? (
            <>
              {field(
                i,
                l,
                'fullness',
                'Fullness',
                opts({ half_circle: 'Half circle', circle: 'Full circle' }),
                l.fullness,
              )}
              {field(
                i,
                l,
                'open',
                'Opening',
                opts({ front: 'At the front', back: 'At the back' }),
                l.open,
              )}
              {field(
                i,
                l,
                'length',
                'Length',
                opts({
                  shoulder: 'Shoulder',
                  elbow: 'Elbow',
                  waist: 'Waist',
                  hip: 'Hip',
                  knee: 'Knee',
                  floor: 'Floor',
                }),
                l.length,
              )}
            </>
          ) : null}
        </OptionCard>
      ))}
    </>
  );
}
