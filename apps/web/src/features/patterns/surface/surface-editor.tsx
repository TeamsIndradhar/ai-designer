'use client';

import {
  type PartSurface,
  type PartSurfaceInput,
  partSurfaceSchema,
  type PrintKind,
} from '@ai-designer/garment-model';
import { colorName, PALETTE, PRINT_LABELS } from '@ai-designer/pattern-model';
import { ImageUpIcon, Loader2Icon, PaletteIcon, Undo2Icon, XIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import { assetContentUrl } from '@/features/assets/api';
import { useUpload } from '@/features/assets/use-upload';
import { cn } from '@/lib/utils';

import { SurfaceSwatch } from './paint';

/**
 * Colour, print and fabric of the whole garment or of one part (ADR-079): palette swatches and any
 * colour, a print (stripes, checks, dots, floral…) with its colours, size and direction, and a
 * fabric — its name and an uploaded picture. Used in the editor's Library tab and in the wizard.
 */

const PRINTS = (Object.keys(PRINT_LABELS) as PrintKind[]).filter((k) => k !== 'custom');
const DIRECTED = new Set<PrintKind>(['stripes', 'checks', 'geometric', 'animal']);

export function fabricUrlFor(orgId: string) {
  return (assetId: string) => assetContentUrl(orgId, assetId, 'preview_1024');
}

/** A text field that commits on blur / Enter (one change, one undo step). */
function CommitInput({
  value,
  onCommit,
  ...rest
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder: string;
  disabled?: boolean;
  'aria-label': string;
  'data-testid'?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Input
      {...rest}
      className="h-7 text-[12px]"
      value={draft}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function SurfaceEditor({
  orgId,
  value,
  inherited,
  onChange,
  disabled,
  scope,
}: {
  orgId: string;
  /** This garment's / part's own surface (null: none of its own). */
  value: PartSurface | null;
  /** What a part shows without its own (the garment's); omit for the whole garment. */
  inherited?: PartSurface | null;
  /** null: remove (a part is then like the garment). */
  onChange: (next: PartSurfaceInput | null) => void;
  disabled?: boolean;
  /** "whole garment", "collar" — for labels. */
  scope: string;
}) {
  const fabricUrl = fabricUrlFor(orgId);
  const shown = value ?? inherited ?? null;
  // A part's own colour starts from the garment's colour, plain (a white collar on a floral dress).
  const base = partSurfaceSchema.parse(
    value ?? (inherited ? { ...inherited, print: null, fabricAssetId: null } : {}),
  );
  const set = (patch: Partial<PartSurface>) => onChange({ ...base, ...patch });
  const print = base.print;
  const colorInput = useId();
  // The upload settles later: apply it to the surface as it is then.
  const latest = useRef(set);
  useEffect(() => {
    latest.current = set;
  });
  const { items, upload } = useUpload(orgId, {
    assetType: 'fabric_image',
    onSettled: (asset) => {
      if (asset.status === 'ready') latest.current({ fabricAssetId: asset.id });
    },
  });
  const uploading = items.some((i) => !['ready', 'rejected', 'failed'].includes(i.phase));
  const failed = items.at(-1)?.phase === 'rejected' || items.at(-1)?.phase === 'failed';

  return (
    <div
      className={cn('flex min-w-0 flex-col gap-2', disabled && 'pointer-events-none opacity-60')}
      data-testid="surface-editor"
    >
      <div className="flex items-center gap-2">
        <SurfaceSwatch surface={shown} fabricUrl={fabricUrl} className="size-10 shrink-0 rounded" />
        <div className="min-w-0 flex-1 text-[11px] leading-tight">
          <div className="truncate font-medium" data-testid="surface-summary">
            {shown
              ? [
                  shown.colorName ?? (shown.color ? colorName(shown.color) : null),
                  shown.print && shown.print.kind !== 'solid'
                    ? PRINT_LABELS[shown.print.kind]
                    : null,
                  shown.fabricName,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Fabric picture'
              : 'No colour yet'}
          </div>
          <div className="text-muted-foreground">
            {value ? `Own colour for the ${scope}` : inherited ? 'Same as the garment' : ' '}
          </div>
        </div>
        {value ? (
          <button
            type="button"
            className="rounded p-1 text-muted-foreground hover:bg-accent"
            onClick={() => onChange(null)}
            title={inherited !== undefined ? 'Same as the garment' : 'Remove the colour'}
            aria-label={inherited !== undefined ? 'Same as the garment' : 'Remove the colour'}
            data-testid="surface-reset"
          >
            <Undo2Icon className="size-3.5" />
          </button>
        ) : null}
      </div>

      <div role="group" aria-label={`Colour of the ${scope}`} className="flex flex-wrap gap-1">
        {PALETTE.map((c) => (
          <button
            key={c.hex}
            type="button"
            title={c.name}
            aria-label={c.name}
            aria-pressed={base.color === c.hex}
            onClick={() => set({ color: c.hex, colorName: c.name })}
            className={cn(
              'size-5 rounded-full border border-slate-300',
              base.color === c.hex && 'ring-2 ring-primary ring-offset-1',
            )}
            style={{ background: c.hex }}
            data-testid="surface-color"
          />
        ))}
        <label
          htmlFor={colorInput}
          title="Any colour"
          className="relative flex size-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-400 text-muted-foreground"
        >
          <PaletteIcon className="size-3" aria-hidden />
          <input
            id={colorInput}
            type="color"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={base.color ?? '#ffffff'}
            aria-label="Any colour"
            data-testid="surface-custom-color"
            onChange={(e) => set({ color: e.target.value, colorName: null })}
          />
        </label>
      </div>
      <CommitInput
        value={base.colorName ?? ''}
        placeholder={base.color ? `Colour name (${colorName(base.color)})` : 'Colour name'}
        aria-label="Colour name"
        onCommit={(v) => set({ colorName: v.trim() || null })}
        data-testid="surface-color-name"
      />

      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">Print</span>
        <div role="group" aria-label="Print" className="flex flex-wrap gap-1">
          {PRINTS.map((k) => {
            const on = (print?.kind ?? 'solid') === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({
                    print:
                      k === 'solid'
                        ? null
                        : {
                            kind: k,
                            colors: print?.colors.length ? print.colors : [],
                            scaleMm: print?.scaleMm ?? (k === 'stripes' ? 10 : 20),
                            direction: print?.direction ?? 'vertical',
                          },
                    color: base.color ?? '#ffffff',
                  })
                }
                className={cn(
                  'rounded border px-1.5 py-0.5 text-[11px]',
                  on ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
                data-testid={`surface-print-${k}`}
              >
                {PRINT_LABELS[k]}
              </button>
            );
          })}
        </div>
        {print && print.kind !== 'solid' ? (
          <div className="flex flex-col gap-1.5 rounded-md bg-muted/40 p-1.5">
            <div className="flex items-center gap-1.5">
              <span className="w-12 text-[11px] text-muted-foreground">Colours</span>
              {[0, 1].map((i) => (
                <input
                  key={i}
                  type="color"
                  aria-label={`Print colour ${i + 1}`}
                  className="h-5 w-7 cursor-pointer rounded border bg-transparent"
                  value={print.colors[i] ?? (i === 0 ? '#1f2937' : (print.colors[0] ?? '#1f2937'))}
                  onChange={(e) => {
                    const colors = [...print.colors];
                    while (colors.length < i) colors.push(colors[0] ?? '#1f2937');
                    colors[i] = e.target.value;
                    set({ print: { ...print, colors } });
                  }}
                  data-testid={`surface-print-color-${i}`}
                />
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-[11px]">
              <span className="w-12 text-muted-foreground">Size</span>
              <input
                type="range"
                min={2}
                max={80}
                step={1}
                value={print.scaleMm}
                onChange={(e) => set({ print: { ...print, scaleMm: Number(e.target.value) } })}
                className="min-w-0 flex-1"
                aria-label="Print size (mm)"
                data-testid="surface-print-scale"
              />
              <span className="w-10 text-right tabular-nums">{print.scaleMm} mm</span>
            </label>
            {DIRECTED.has(print.kind) ? (
              <div
                className="flex flex-wrap items-center gap-1.5 text-[11px]"
                role="group"
                aria-label="Direction"
              >
                <span className="w-12 text-muted-foreground">Direction</span>
                {(['vertical', 'horizontal', 'diagonal'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={print.direction === d}
                    onClick={() => set({ print: { ...print, direction: d } })}
                    className={cn(
                      'rounded px-1 py-0.5 capitalize',
                      print.direction === d
                        ? 'bg-primary text-primary-foreground'
                        : 'hover:bg-accent',
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-muted-foreground">Fabric</span>
        <CommitInput
          value={base.fabricName ?? ''}
          placeholder="e.g. Cotton poplin 120 gsm"
          aria-label="Fabric name"
          onCommit={(v) => set({ fabricName: v.trim() || null })}
          data-testid="surface-fabric-name"
        />
        {base.fabricAssetId ? (
          <div className="flex items-center gap-2" data-testid="surface-fabric">
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated asset URL */}
            <img
              src={fabricUrl(base.fabricAssetId)}
              alt="Fabric"
              className="size-10 rounded border object-cover"
            />
            <span className="flex-1 text-[11px] text-muted-foreground">
              Fabric picture — drawn on the flat and used for the images.
            </span>
            <button
              type="button"
              className="rounded p-1 text-muted-foreground hover:bg-accent"
              onClick={() => set({ fabricAssetId: null })}
              aria-label="Remove the fabric picture"
              data-testid="surface-fabric-remove"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        ) : (
          <label
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-[11px] text-muted-foreground hover:bg-accent"
            data-testid="surface-fabric-upload"
          >
            {uploading ? (
              <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <ImageUpIcon className="size-3.5" aria-hidden />
            )}
            {uploading ? 'Uploading…' : 'Attach a fabric or print picture'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Fabric picture"
              onChange={(e) => {
                const f = e.target.files;
                if (f?.length) void upload([f[0]!]);
                e.target.value = '';
              }}
            />
          </label>
        )}
        {failed ? (
          <span className="text-[11px] text-destructive">That picture could not be used.</span>
        ) : null}
      </div>
    </div>
  );
}
