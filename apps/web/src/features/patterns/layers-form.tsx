'use client';

import { type Layer, LayerFabrics, type PatternSpec } from '@ai-designer/garment-model';
import { bodyPieces, draftPattern } from '@ai-designer/pattern-model';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';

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

type Opt = { value: string; label: string };
const opts = (o: Record<string, string>): Opt[] =>
  Object.entries(o).map(([value, label]) => ({ value, label }));

/**
 * Layers of a garment (G6, ADR-112): an underskirt, an overskirt and a cape, each with its own
 * fabric; drafted from the garment's own waist, length and neckline.
 */
export function LayersForm({
  spec,
  onChange,
  disabled,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
}) {
  const layers = spec.style.layers ?? [];
  const bodies = useMemo(() => bodyPieces(draftPattern(spec)), [spec]);
  const skirted =
    spec.family === 'skirt' ||
    (spec.family === 'dress' && spec.style.waistSeam) ||
    (spec.family === 'top' && spec.style.topType === 'kurta' && spec.style.skirt === 'kali');
  const upper = spec.family !== 'skirt' && spec.family !== 'trousers';
  const kinds = (Object.keys(KIND_LABEL) as Layer['kind'][]).filter((k) =>
    k === 'cape' ? upper : k === 'drape' ? bodies.length > 0 : skirted,
  );
  if (!kinds.length && !layers.length) return null;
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
    <div className="flex flex-col gap-1">
      <Label className="text-[12px]">{label}</Label>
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
    </div>
  );
  return (
    <section className="flex flex-col gap-1.5" data-testid="layers-form">
      <h4 className="text-[12px] font-semibold">Layers</h4>
      {layers.map((l, i) => (
        <div key={l.kind} className="grid grid-cols-2 gap-2 rounded-md border p-2">
          <div className="col-span-2 flex items-center justify-between">
            <span className="text-[12px] font-medium">{KIND_LABEL[l.kind]}</span>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Remove the ${KIND_LABEL[l.kind].toLowerCase()}`}
              disabled={disabled}
              onClick={() =>
                set(
                  layers.filter((_, j) => j !== i),
                  `Remove the ${KIND_LABEL[l.kind].toLowerCase()}`,
                )
              }
            >
              <Trash2Icon />
            </Button>
          </div>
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
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5">
        {kinds
          .filter((k) => !layers.some((l) => l.kind === k))
          .map((k) => (
            <Button
              key={k}
              size="sm"
              variant="outline"
              className="h-6 gap-1 px-2 text-xs"
              disabled={disabled || layers.length >= 3}
              data-testid={`add-layer-${k}`}
              onClick={() =>
                set(
                  [
                    ...layers,
                    k === 'drape' && bodies[0]
                      ? ({ ...NEW.drape, piece: bodies[0].template } as Layer)
                      : NEW[k],
                  ],
                  `Add ${KIND_LABEL[k].toLowerCase()}`,
                )
              }
            >
              <PlusIcon /> {KIND_LABEL[k]}
            </Button>
          ))}
      </div>
    </section>
  );
}
