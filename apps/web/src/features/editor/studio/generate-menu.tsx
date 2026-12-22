'use client';

import { neededMaterials } from '@ai-designer/design-ai';
import {
  type GarmentDesignState,
  type Material,
  type MaterialChoice,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import { sizesFor } from '@ai-designer/pattern-model';
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ClipboardListIcon,
  FileTextIcon,
  RulerIcon,
  SparklesIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toApiError } from '@/lib/api/errors';

import { TopLabel } from '../components/top-label';
import { TechPackSettings } from '../patterns/configuration-panel';
import { patchMaterial, useSetMaterials } from '../patterns/pattern-ui';
import { useEditor, useEditorStore } from '../store-context';

import { CostPreview, MaterialLines, useCostLayouts } from './cost-lines';
import { orderTotal, type OrderValue, ProductionOrderFields } from './production-order';
import { useQuickTechPack, useTextModels } from './quick-generate';

/**
 * Generate and Production order (owner request 2026-12-22, ADR-126). Generate offers the tech pack
 * with cost, without cost, or with the body measurements; each opens one screen, filled in from the
 * Global configuration and the production order, where everything can still be changed. Saving a
 * production order offers the same three.
 */
const NO_CHOICE: MaterialChoice = {
  model: null,
  buttons: null,
  zip: null,
  zipLengthCm: null,
  notes: null,
  production: {},
};

type Variant = 'cost' | 'nocost' | 'body';

const VARIANTS: readonly {
  id: Variant;
  label: string;
  icon: typeof FileTextIcon;
  testId: string;
}[] = [
  {
    id: 'cost',
    label: 'Generate tech pack with cost',
    icon: FileTextIcon,
    testId: 'menu-quick-techpack',
  },
  {
    id: 'nocost',
    label: 'Generate tech pack without cost',
    icon: FileTextIcon,
    testId: 'menu-quick-techpack-nocost',
  },
  {
    id: 'body',
    label: 'Generate tech pack with body measurements',
    icon: RulerIcon,
    testId: 'menu-quick-body',
  },
];

export function GenerateMenu() {
  const { can } = useOrganization();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const [making, setMaking] = useState<Variant | null>(null);
  const [ordering, setOrdering] = useState(false);
  if (!can('design.generate')) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-label="Generate"
            title="Generate the tech pack"
            data-testid="generate-menu"
          >
            <SparklesIcon aria-hidden /> <TopLabel main>Generate</TopLabel>
            <ChevronDownIcon aria-hidden className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {VARIANTS.map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => setMaking(v.id)} data-testid={v.testId}>
              <v.icon aria-hidden /> {v.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {canEdit ? (
        <Button
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => setOrdering(true)}
          aria-label="Production order"
          title="Production order: quantities, dates and costs"
          data-testid="production-order-button"
        >
          <ClipboardListIcon aria-hidden /> <TopLabel main>Production order</TopLabel>
        </Button>
      ) : null}
      {ordering ? (
        <ProductionOrderDialog
          onClose={() => setOrdering(false)}
          onGenerate={(v) => {
            setOrdering(false);
            setMaking(v);
          }}
        />
      ) : null}
      {making ? (
        <TechPackDialog key={making} variant={making} onClose={() => setMaking(null)} />
      ) : null}
    </>
  );
}

/** The design's spec and the sizes of its standard. */
function useSizes() {
  const raw = useEditor((s) => s.display.patternSpec);
  return useMemo(() => {
    const spec = raw ? patternSpecSchema.parse(raw) : null;
    return {
      spec,
      sizes: spec
        ? [
            ...sizesFor(
              spec.audience,
              spec.sizeSystem,
              spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null,
            ),
          ]
        : [],
    };
  }, [raw]);
}

/** Fill in the order, save it (one undo step), then go on to the tech pack. */
function ProductionOrderDialog({
  onClose,
  onGenerate,
}: {
  onClose: () => void;
  onGenerate: (v: Variant) => void;
}) {
  const store = useEditorStore();
  const display = useEditor((s) => s.display);
  const setMaterials = useSetMaterials();
  const { spec, sizes } = useSizes();
  const [value, setValue] = useState<OrderValue>(() => {
    const cfg = store.getState().display.materialChoice;
    return { production: cfg?.production ?? {}, order: cfg?.order ?? {} };
  });
  // Quantities and prices typed here are saved with the order (ADR-128).
  const [materials, setDraft] = useState<Material[]>(
    () => store.getState().display.materials ?? [],
  );
  const draft = useMemo<GarmentDesignState>(
    () => ({
      ...display,
      materials,
      materialChoice: { ...NO_CHOICE, ...display.materialChoice, ...value },
    }),
    [display, materials, value],
  );
  const layouts = useCostLayouts(draft);
  const [saved, setSaved] = useState(false);
  if (!spec) return null;
  const total = orderTotal(value.production);
  const save = () => {
    const st = store.getState().display;
    setMaterials(materials, `Production order: ${total} garments`, {
      ...NO_CHOICE,
      ...st.materialChoice,
      ...value,
    });
    setSaved(true);
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-2xl"
        data-testid="production-order-dialog"
      >
        <DialogHeader>
          <DialogTitle>{saved ? 'Production order saved' : 'Production order'}</DialogTitle>
          <DialogDescription>
            {saved
              ? `${total} garments. Generate the tech pack for this order now?`
              : 'How many garments of each size, the materials they need, for whom and when, and what each costs.'}
          </DialogDescription>
        </DialogHeader>
        {saved ? (
          <div className="flex flex-col gap-2" data-testid="order-saved">
            <CheckCircle2Icon className="size-8 text-status-confirmed" aria-hidden />
            {VARIANTS.map((v) => (
              <Button
                key={v.id}
                variant={v.id === 'cost' ? 'default' : 'outline'}
                className="justify-start"
                onClick={() => onGenerate(v.id)}
                data-testid={`order-then-${v.id}`}
              >
                <v.icon aria-hidden /> {v.label}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
            <ProductionOrderFields
              value={value}
              onChange={(next) => setValue(next)}
              sizes={sizes}
              baseSize={spec.size}
              materials={
                <MaterialLines
                  state={draft}
                  layouts={layouts}
                  onChange={(id, patch) =>
                    setDraft((all) => all.map((m) => (m.id === id ? patchMaterial(m, patch) : m)))
                  }
                />
              }
            />
            <CostPreview state={draft} layouts={layouts} />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {saved ? 'Later' : 'Cancel'}
          </Button>
          {saved ? null : (
            <Button disabled={!total} onClick={save} data-testid="production-order-save">
              {total ? 'Save the order' : 'Enter a quantity first'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The one screen before a tech pack: everything known is filled in, and can be changed here. */
function TechPackDialog({ variant, onClose }: { variant: Variant; onClose: () => void }) {
  const display = useEditor((s) => s.display);
  const [withCost, setWithCost] = useState(variant === 'cost');
  const [withBody, setWithBody] = useState(variant === 'body');
  const generate = useQuickTechPack();
  const models = useTextModels();
  // '' = the default model; 'none' = leave the sewing instructions out.
  const [model, setModel] = useState('');
  const missing = useMemo(() => neededMaterials(display).filter((n) => !n.found), [display]);
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-2xl"
        data-testid="techpack-setup"
      >
        <DialogHeader>
          <DialogTitle>
            {VARIANTS.find((v) => v.id === variant)!.label.replace('Generate t', 'T')}
          </DialogTitle>
          <DialogDescription>
            Filled in from your Global configuration and Production order. Changes here are saved
            with the design.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
          <div className="flex flex-wrap gap-4 rounded-md border p-2.5">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={withCost}
                onChange={(e) => setWithCost(e.target.checked)}
                data-testid="tp-with-cost"
              />
              Include the costing
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={withBody}
                onChange={(e) => setWithBody(e.target.checked)}
                data-testid="tp-with-body"
              />
              Include the body measurements of every size
            </label>
          </div>
          {/* ADR-128: the one part of the tech pack an AI writes. */}
          <div className="flex flex-col gap-1">
            <Label htmlFor="tp-model" className="text-[12px]">
              Sewing instructions written by
            </Label>
            <SimpleSelect
              id="tp-model"
              value={model || 'default'}
              onValueChange={(v) => setModel(v === 'default' ? '' : v)}
              options={[
                {
                  value: 'default',
                  label: `Default model${models.default ? ` (${models.default})` : ''}`,
                },
                ...models.options,
                { value: 'none', label: 'No AI — leave them out' },
              ]}
              data-testid="tp-model"
            />
            <p className="text-[11px] text-muted-foreground">
              Sizes, materials and costs are worked out by the app and are not sent to the model.
            </p>
          </div>
          {missing.length ? (
            <p
              className="rounded-md border border-status-needs-review/60 bg-status-needs-review/5 p-2"
              data-testid="techpack-missing"
            >
              Not chosen yet, shown as “to be specified”:{' '}
              {missing.map((m) => m.label.toLowerCase()).join(', ')}. Add them in Fabric and
              Materials.
            </p>
          ) : null}
          <TechPackSettings withCost={withCost} />
        </div>
        {generate.error ? (
          <p role="alert" className="text-[12px] text-destructive" data-testid="quick-error">
            {toApiError(generate.error).message}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={generate.isPending}
            onClick={() => {
              // A field still being typed in is saved when it loses the focus.
              (document.activeElement as HTMLElement | null)?.blur();
              generate.mutate({
                withCost,
                bodyMeasurements: withBody,
                ...(model === 'none'
                  ? { sewing: false }
                  : model || models.defaultValue
                    ? { model: model || models.defaultValue! }
                    : {}),
              });
            }}
            data-testid="techpack-setup-generate"
          >
            {generate.isPending ? 'Starting…' : 'Generate the tech pack'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
