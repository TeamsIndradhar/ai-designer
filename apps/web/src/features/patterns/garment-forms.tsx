'use client';

import {
  garmentSpec,
  garmentsOf,
  type PatternSpec,
  patternSpecSchema,
  type SetGarment,
} from '@ai-designer/garment-model';
import {
  GARMENT_TYPE_LABEL,
  garmentFamily,
  garmentName,
  type GarmentType,
  garmentTypeOf,
  withGarmentType,
} from '@ai-designer/pattern-model';
import { ChevronDownIcon, ChevronUpIcon, Trash2Icon } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { SimpleSelect } from '@/components/ui/select';
import { cn } from '@/lib/utils';

import { LayersForm, splitLayers } from './layers-form';
import { GARMENT_TYPE_OPTIONS } from './options';
import { OrnamentsForm, splitOrnaments } from './ornaments-form';
import { splitFields, StyleForm } from './pattern-forms';
import { RecipeList } from './recipe-list';
import { TextilesForm } from './textiles-form';

/**
 * Style of every garment of the design (ADR-061): one section per garment of a co-ord set, each
 * with its own type and options: what it has on top, what it could have below; garments can be added to or removed from the set. The first
 * garment's type is chosen in "Garment basics".
 */
export function GarmentStyleForms({
  spec,
  onChange,
  disabled,
  highlight,
  unsure,
}: {
  spec: PatternSpec;
  onChange: (next: PatternSpec, label: string) => void;
  disabled?: boolean;
  /** Fields read from the sketch / guessed, per garment key. */
  highlight?: Readonly<Record<string, readonly string[]>>;
  unsure?: Readonly<Record<string, readonly string[]>>;
}) {
  const garments = garmentsOf(spec);
  const set = garments.length > 1;
  const update = (key: string, next: PatternSpec, label: string) => {
    if (key === 'main')
      onChange(
        {
          ...spec,
          family: next.family,
          style: next.style,
          ...(next.garmentType ? { garmentType: next.garmentType } : {}),
        },
        label,
      );
    else
      onChange(
        {
          ...spec,
          garments: spec.garments.map((g) =>
            g.key === key
              ? {
                  ...g,
                  family: next.family,
                  style: next.style,
                  ...(next.garmentType ? { garmentType: next.garmentType } : {}),
                }
              : g,
          ),
        },
        label,
      );
  };
  const addGarment = (type: GarmentType) => {
    const made = withGarmentType(
      patternSpecSchema.parse({
        family: garmentFamily(type),
        audience: spec.audience,
        size: spec.size,
      }),
      type,
    );
    const used = new Set(garments.map((g) => g.key));
    const base: string = made.family === 'trousers' ? 'bottoms' : made.family;
    let key = base;
    for (let i = 2; used.has(key); i++) key = `${base}_${i}`;
    const g: SetGarment = { key, family: made.family, garmentType: type, style: made.style };
    onChange(
      { ...spec, garments: [...spec.garments, g] },
      `Add ${GARMENT_TYPE_LABEL[type]} to the set`,
    );
  };
  return (
    <div className="@container flex flex-col gap-5" data-testid="garment-style-forms">
      {garments.map((g) => {
        const gs = garmentSpec(spec, g.key);
        const name = garmentName(gs);
        const change = (next: PatternSpec, label: string) =>
          update(g.key, next, set ? `${name}: ${label}` : label);
        const fields = splitFields(gs);
        const layers = splitLayers(gs);
        const ornaments = splitOrnaments(gs);
        const textiles = g.key === 'main' ? (spec.textiles ?? []).length : 0;
        const used = fields.used.length + layers.used.length + ornaments.used.length + textiles;
        const forms = (part: 'used' | 'unused') => (
          <>
            <StyleForm
              spec={gs}
              part={part}
              disabled={disabled}
              highlight={new Set(highlight?.[g.key] ?? [])}
              unsure={new Set(unsure?.[g.key] ?? [])}
              onChange={change}
            />
            <LayersForm spec={gs} part={part} disabled={disabled} onChange={change} />
            <OrnamentsForm spec={gs} part={part} disabled={disabled} onChange={change} />
            {g.key === 'main' ? (
              <TextilesForm spec={spec} part={part} disabled={disabled} onChange={onChange} />
            ) : null}
          </>
        );
        return (
          <section
            key={g.key}
            className={cn('flex flex-col gap-3', set && 'rounded-lg border bg-muted/20 p-3')}
            data-testid={`garment-${g.key}`}
          >
            {set ? (
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[13px] font-semibold">{name}</h3>
                {g.key !== 'main' ? (
                  <>
                    <div className="w-44">
                      <SimpleSelect
                        aria-label={`${name} type`}
                        value={garmentTypeOf(gs)}
                        disabled={!!disabled}
                        onValueChange={(v) => {
                          const type = v as GarmentType;
                          update(
                            g.key,
                            withGarmentType(gs, type),
                            `${name}: ${GARMENT_TYPE_LABEL[type]}`,
                          );
                        }}
                        options={GARMENT_TYPE_OPTIONS}
                      />
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove ${name} from the set`}
                      disabled={disabled}
                      onClick={() =>
                        onChange(
                          { ...spec, garments: spec.garments.filter((x) => x.key !== g.key) },
                          `Remove ${name}`,
                        )
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-col gap-2" data-testid="options-used">
              <h4 className="text-[13px] font-medium">
                In this garment <span className="text-muted-foreground">· {used}</span>
              </h4>
              <div className="columns-1 gap-3 *:mb-3 @lg:columns-2 @4xl:columns-3">
                {forms('used')}
              </div>
            </div>
            <UnusedOptions>{forms('unused')}</UnusedOptions>
            <RecipeList spec={gs} disabled={!!disabled} onChange={change} />
          </section>
        );
      })}
      {garments.length < 4 ? (
        <div className="flex max-w-xs flex-col gap-1">
          <span className="text-[12px] font-medium">Make it a set</span>
          <SimpleSelect
            aria-label="Add a garment to the set"
            data-testid="add-garment"
            value=""
            placeholder="Add another garment…"
            disabled={!!disabled}
            onValueChange={(v) => addGarment(v as GarmentType)}
            options={GARMENT_TYPE_OPTIONS}
          />
        </div>
      ) : null}
    </div>
  );
}

/** What the garment does not have, closed until the user wants to add something (ADR-129). */
function UnusedOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-dashed p-3"
      data-testid="options-unused"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-medium">Not in this garment</h4>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          data-testid="options-unused-toggle"
        >
          {open ? <ChevronUpIcon aria-hidden /> : <ChevronDownIcon aria-hidden />}
          {open ? 'Close' : 'Open'}
        </Button>
      </div>
      <div id={id} hidden={!open}>
        {open ? (
          <div className="flex flex-col gap-2">
            <p className="text-[12px] text-muted-foreground">
              Choose an option to add it; it then moves up to the garment.
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 @2xl:grid-cols-4 @4xl:grid-cols-5">
              {children}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
