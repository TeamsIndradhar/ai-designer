'use client';

import { materialQuantity, materialUnit } from '@ai-designer/design-ai';
import {
  type AccessoryClass,
  accessoryClass,
  accessoryClasses,
  type Material,
  materialSchema,
  ownAccessoryClass,
} from '@ai-designer/garment-model';
import { BookmarkPlusIcon, ChevronDownIcon, MousePointerClickIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { libraryBody, useSaveToLibrary } from '@/features/media-library/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { useSketch } from '@/features/patterns/cad/sketch-store';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { useEditor, useEditorStore } from '../store-context';

import { MaterialFields, MaterialThumb, NewMaterialCard, useMaterials } from './materials-panel';
import { patchMaterial, usePatternUi, useSetMaterials } from './pattern-ui';
import { ReferencesFor } from './reference-strip';

/**
 * Accessories (ADR-134): what Masking puts on the garment, with its picture, supplier,
 * price and quantity. One is chosen (or added) by its class first and placed on the pattern next;
 * its details can be changed wherever it is seen.
 */

/** Starts the tool that puts an accessory on the pattern. */
export function usePlaceAccessory() {
  const ui = usePatternUi();
  return (cls: AccessoryClass, m: Material | null) => {
    const sk = useSketch.getState();
    if (cls.mark === 'trim') {
      if (cls.trimKind) sk.pickTrim(cls.trimKind);
      const width = /(\d+(?:[.,]\d+)?)\s*(mm|cm)/i.exec(m?.size ?? '');
      const mm = width
        ? Number(width[1]!.replace(',', '.')) * (width[2]!.toLowerCase() === 'cm' ? 10 : 1)
        : 0;
      sk.set({
        trimLibrary: null,
        ...(mm >= 1 && mm <= 200 ? { trimWidthMm: mm } : {}),
        ...(m?.color ? { trimColor: m.color } : {}),
      });
    }
    sk.set({ markMaterial: { ...sk.markMaterial, [cls.mark]: m?.id ?? null } });
    sk.set({ maskClass: cls });
    ui.setTool('mask', 'details');
  };
}

const priceOf = (m: Material): string | null =>
  m.price === null
    ? null
    : `${m.currency ?? 'INR'} ${m.price.toFixed(2)}/${materialUnit(m.type) === 'm' ? 'm' : 'pc'}`;

/** What to put on the garment: a class, then one of its accessories, then the pattern. */
export function AccessoryChooser() {
  const materials = useMaterials();
  const store = useEditorStore();
  const place = usePlaceAccessory();
  const { tool } = usePatternUi();
  const picked = useSketch((s) => s.markMaterial);
  const masked = useSketch((s) => s.maskClass);
  const placing = (c: AccessoryClass) => tool === 'mask' && masked?.id === c.id;
  const [open, setOpen] = useState<AccessoryClass | null>(null);
  const [adding, setAdding] = useState(false);
  const [own, setOwn] = useState<{ name: string; perMetre: boolean } | null>(null);
  const classes = useMemo(() => accessoryClasses(materials), [materials]);
  const of = (c: AccessoryClass) => materials.filter((m) => inClass(m, c));
  const choose = (c: AccessoryClass) => {
    setOwn(null);
    if (open?.id === c.id) return setOpen(null);
    setOpen(c);
    setAdding(!of(c).length);
  };
  const mine = open ? of(open) : [];
  return (
    <section className="flex flex-col gap-2" aria-label="Put an accessory on the garment">
      <div
        className="grid grid-cols-2 gap-1"
        role="group"
        aria-label="Kind of accessory"
        data-testid="accessory-classes"
      >
        {classes.map((c) => {
          const items = of(c);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={open?.id === c.id}
              className={cn(
                'flex h-9 min-w-0 items-center gap-1.5 rounded border px-1.5 text-left text-[11px] font-medium',
                choice(open?.id === c.id),
              )}
              onClick={() => choose(c)}
              data-testid={`accessory-class-${c.id}`}
            >
              {items[0] ? <MaterialThumb material={items[0]} size={24} /> : null}
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              {items.length ? <span className="text-[10px] opacity-80">{items.length}</span> : null}
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={!!own}
          className="flex h-9 items-center gap-1.5 rounded border border-dashed px-1.5 text-left text-[11px] font-medium hover:bg-accent"
          onClick={() => {
            setOpen(null);
            setOwn(own ? null : { name: '', perMetre: false });
          }}
          data-testid="accessory-class-own"
        >
          <PlusIcon className="size-3.5" aria-hidden /> Your own kind
        </button>
      </div>
      {own ? (
        <form
          className="flex flex-col gap-1.5 rounded-md border p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!own.name.trim()) return;
            const typed = own.name.trim().toLowerCase();
            const same = classes.find((c) => c.label.toLowerCase() === typed || c.id === typed);
            const c = same ?? ownAccessoryClass(own.name, own.perMetre);
            setOwn(null);
            setOpen(c);
            setAdding(!of(c).length);
          }}
        >
          <Input
            autoFocus
            className="h-7 text-[12px]"
            value={own.name}
            maxLength={40}
            placeholder="Tassels, mirrors, buckles…"
            aria-label="Name of the kind"
            onChange={(e) => setOwn({ ...own, name: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
            data-testid="accessory-own-name"
          />
          <div className="flex items-center gap-1" role="group" aria-label="Bought per">
            <span className="mr-1 text-[11px] text-muted-foreground">Bought per</span>
            {[false, true].map((m) => (
              <button
                key={String(m)}
                type="button"
                aria-pressed={own.perMetre === m}
                className={cn('rounded border px-2 py-0.5 text-[11px]', choice(own.perMetre === m))}
                onClick={() => setOwn({ ...own, perMetre: m })}
              >
                {m ? 'Metre' : 'Piece'}
              </button>
            ))}
            <Button
              type="submit"
              size="sm"
              className="ml-auto h-6 px-2 text-[11px]"
              disabled={!own.name.trim()}
            >
              Next
            </Button>
          </div>
        </form>
      ) : null}
      {open ? (
        <div
          className="flex flex-col gap-1.5 rounded-md border border-primary/50 p-2"
          data-testid="accessory-pick"
        >
          <h3 className="font-medium">{open.label}</h3>
          {mine.length ? (
            <ul className="flex flex-col gap-1">
              {mine.map((m) => {
                const on = placing(open) && picked[open.mark] === m.id;
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      className={cn(
                        'flex w-full items-center gap-2 rounded border px-1.5 py-1 text-left',
                        choice(on),
                      )}
                      onClick={() => place(open, m)}
                      data-testid="accessory-place"
                    >
                      <MaterialThumb material={m} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{m.name}</span>
                        <span className="block truncate text-[11px] opacity-80">
                          {[priceOf(m) ?? 'No price yet', m.supplier].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px]">{on ? 'Placing' : 'Place'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {adding ? (
            <NewMaterialCard
              key={open.id}
              type={open.type}
              accessory={open}
              onDone={(id) => {
                setAdding(false);
                const m = store.getState().display.materials?.find((x) => x.id === id);
                if (m) place(open, m);
              }}
            />
          ) : null}
          <div className="flex flex-wrap gap-1">
            {adding ? null : (
              <Button
                size="sm"
                variant="outline"
                className="h-6 gap-1 px-2 text-[11px]"
                onClick={() => setAdding(true)}
                data-testid="accessory-new"
              >
                <PlusIcon className="size-3" aria-hidden /> Add another
              </Button>
            )}
          </div>
          {placing(open) ? (
            <p className="flex items-center gap-1 text-[11px] text-primary" role="status">
              <MousePointerClickIcon className="size-3.5 shrink-0" aria-hidden />
              {open.mark === 'trim'
                ? 'Draw it anywhere on the pattern, or click an edge.'
                : 'Click anywhere on the pattern.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

const inClass = (m: Material, c: AccessoryClass): boolean => {
  const own = accessoryClass(m);
  if (!own) return false;
  // A trim without a class is offered with the lace.
  return own.id === c.id || (!m.accessory && m.type === 'trim' && c.id === 'lace');
};

/** An accessory where it is used: picture, price and supplier, and every detail to change. */
export function AccessoryDetails({
  material: m,
  canEdit,
  startOpen = false,
}: {
  material: Material;
  canEdit: boolean;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const display = useEditor((s) => s.display);
  const store = useEditorStore();
  const setMaterials = useSetMaterials();
  const { can } = useOrganization();
  const save = useSaveToLibrary({ update: true });
  const q = materialQuantity(display, m);
  const change = (patch: Partial<Material>, label: string) => {
    save.reset();
    setMaterials(
      (store.getState().display.materials ?? []).map((x) =>
        x.id === m.id ? materialSchema.parse(patchMaterial(x, patch)) : x,
      ),
      `${m.name}: ${label}`,
    );
  };
  return (
    <div
      className="w-full rounded border bg-background"
      onClick={(e) => e.stopPropagation()}
      data-testid="accessory-details"
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 p-1 text-left hover:bg-accent"
        aria-expanded={open}
        aria-label={`Details of ${m.name}`}
        onClick={() => setOpen(!open)}
        data-testid="accessory-details-toggle"
      >
        <MaterialThumb material={m} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{m.name}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {[
              priceOf(m) ?? 'No price yet',
              m.supplier ?? 'no supplier yet',
              q.n === null ? null : `${q.n} ${materialUnit(m.type)} per garment`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <ChevronDownIcon
          className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          className={cn(
            'flex flex-col gap-1.5 border-t p-2',
            !canEdit && 'pointer-events-none opacity-60',
          )}
        >
          <ReferencesFor types={[m.type]} />
          <MaterialFields material={m} onChange={change} />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] text-muted-foreground">
              The same everywhere in this design, also in BoM and Product costing.
            </span>
            {can('artifact.create') ? (
              <Button
                size="sm"
                variant="outline"
                className="h-6 gap-1 px-2 text-[11px]"
                disabled={save.isPending || save.isSuccess}
                onClick={() =>
                  save.mutate(
                    libraryBody({ ...m, accessory: m.accessory ?? accessoryClass(m)?.id }),
                    { onSuccess: () => toast.success(`${m.name} is in the accessory library`) },
                  )
                }
                data-testid="accessory-save"
              >
                <BookmarkPlusIcon className="size-3" aria-hidden />
                {save.isSuccess ? 'Saved' : 'Save to library'}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
