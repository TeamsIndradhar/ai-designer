'use client';

import { neededMaterials } from '@ai-designer/design-ai';
import {
  CalculatorIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardListIcon,
  FileTextIcon,
  LockIcon,
  PencilIcon,
  ReceiptTextIcon,
  RulerIcon,
  ScissorsIcon,
  ShoppingCartIcon,
  SparklesIcon,
} from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useOrganization } from '@/features/organizations/organization-provider';
import { toApiError } from '@/lib/api/errors';
import { LOCKED_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { TopLabel } from '../components/top-label';
import { CoverPicture, TechPackSettings } from '../patterns/configuration-panel';
import { useEditor } from '../store-context';

import { BomCostingDialog } from './bom-costing';
import { CostPreview, MaterialLines } from './cost-lines';
import { NO_CHOICE, useOrderDraft } from './order-draft';
import { OrderReferences } from './order-references';
import { ProductionOrderFields } from './production-order';
import { PurchaseOrderDialog } from './purchase-order';
import { useGarmentDetails, useModelsFor, useQuickTechPack } from './quick-generate';
import { SizesPicker } from './sizes-picker';

/**
 * Generate tech pack, Production order and Product costing (ADR-126, ADR-129). The tech pack comes
 * with cost, without cost, or with the body measurements; each opens one screen that shows what goes
 * in. The sizes chosen for the tech pack are the ones the order and the costing count. Garment
 * details and sewing instructions are printed on their own, never inside the tech pack (ADR-130).
 */

export type Variant = 'cost' | 'nocost' | 'body';

const VARIANTS: readonly {
  id: Variant;
  label: string;
  icon: typeof FileTextIcon;
  testId: string;
}[] = [
  {
    id: 'nocost',
    label: 'Generate tech pack without cost',
    icon: FileTextIcon,
    testId: 'menu-quick-techpack-nocost',
  },
  {
    id: 'cost',
    label: 'Generate tech pack with cost',
    icon: FileTextIcon,
    testId: 'menu-quick-techpack',
  },
  {
    id: 'body',
    label: 'Generate tech pack with body measurements',
    icon: RulerIcon,
    testId: 'menu-quick-body',
  },
];

const TEST_IDS = {
  order: 'production-order-button',
  costing: 'product-costing-button',
  bom: 'bom-costing-button',
  purchase: 'purchase-order-button',
} as const;

export type OrderWindow = Variant | 'order' | 'costing' | 'bom' | 'purchase' | 'details';

/**
 * The Production order, Product costing, BoM and costing, Purchase order and Generate tech pack buttons of the top
 * bar, each placed on its own (owner's order, ADR-131), and the windows they open.
 */
export function useTechPackDialogs(): Record<
  'generate' | 'order' | 'costing' | 'bom' | 'purchase' | 'dialogs',
  ReactNode
> & {
  /** Opens one of the windows; null when the person may not use them. */
  show: ((w: OrderWindow) => void) | null;
} {
  const { can } = useOrganization();
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const [open, setOpen] = useState<OrderWindow | null>(null);
  const close = () => setOpen(null);
  if (!can('design.generate'))
    return {
      generate: null,
      order: null,
      costing: null,
      bom: null,
      purchase: null,
      dialogs: null,
      show: null,
    };
  const button = (
    id: keyof typeof TEST_IDS,
    label: string,
    title: string,
    Icon: typeof RulerIcon,
  ) =>
    canEdit ? (
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => setOpen(id)}
        aria-label={label}
        title={title}
        data-testid={TEST_IDS[id]}
      >
        <Icon aria-hidden /> <TopLabel main>{label}</TopLabel>
      </Button>
    ) : null;
  return {
    generate: (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-label="Generate tech pack"
            title="Generate the tech pack"
            data-testid="generate-menu"
          >
            <SparklesIcon aria-hidden /> <TopLabel main>Generate tech pack</TopLabel>
            <ChevronDownIcon aria-hidden className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {VARIANTS.map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => setOpen(v.id)} data-testid={v.testId}>
              <v.icon aria-hidden /> {v.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setOpen('details')} data-testid="menu-details">
            <ScissorsIcon aria-hidden /> Garment details &amp; sewing instructions
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    order: button(
      'order',
      'Production order',
      'Production order: sizes, quantities, dates and materials',
      ClipboardListIcon,
    ),
    costing: button(
      'costing',
      'Product costing',
      'Product costing: prices, making costs and margin',
      CalculatorIcon,
    ),
    bom: button(
      'bom',
      'BoM and costing',
      'Bill of materials (BoM) and costing: check the quantities the system worked out',
      ReceiptTextIcon,
    ),
    purchase: button(
      'purchase',
      'Purchase order',
      'Purchase order: what to buy, from whom; one order or several',
      ShoppingCartIcon,
    ),
    show: canEdit ? setOpen : null,
    dialogs:
      open === 'order' ? (
        <ProductionOrderDialog onClose={close} onNext={setOpen} />
      ) : open === 'costing' ? (
        <ProductCostingDialog onClose={close} />
      ) : open === 'bom' ? (
        <BomCostingDialog onClose={close} onNext={setOpen} />
      ) : open === 'purchase' ? (
        <PurchaseOrderDialog onClose={close} onNext={setOpen} />
      ) : open === 'details' ? (
        <GarmentDetailsDialog onClose={close} />
      ) : open ? (
        <TechPackDialog key={open} variant={open} onClose={close} />
      ) : null,
  };
}

/** Generate tech pack alone, with its windows. */
export function GenerateMenu() {
  const { generate, dialogs } = useTechPackDialogs();
  return (
    <>
      {generate}
      {dialogs}
    </>
  );
}

/** Fill in the order and save it, then go on to the costing or the tech pack. */
function ProductionOrderDialog({
  onClose,
  onNext,
}: {
  onClose: () => void;
  onNext: (v: OrderWindow) => void;
}) {
  const d = useOrderDraft();
  const [saved, setSaved] = useState(false);
  // An order can start with what the customer wants, before the quantities are known (ADR-133).
  const references = d.value.order.references ?? [];
  const started = d.total > 0 || references.length > 0;
  if (!d.spec) return null;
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
              ? `${d.total ? `${d.total} garments. ` : ''}What next?`
              : 'How many garments of each size, for whom and when, what the customer sent as a reference, and the materials they need.'}
          </DialogDescription>
        </DialogHeader>
        {saved ? (
          <div className="flex flex-col gap-2" data-testid="order-saved">
            <CheckCircle2Icon className="size-8 text-status-confirmed" aria-hidden />
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => onNext('costing')}
              data-testid="order-then-costing"
            >
              <CalculatorIcon aria-hidden /> Product costing
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => onNext('bom')}
              data-testid="order-then-bom"
            >
              <ReceiptTextIcon aria-hidden /> BoM and costing
            </Button>
            <Button
              variant="outline"
              className="justify-start"
              onClick={() => onNext('purchase')}
              data-testid="order-then-purchase"
            >
              <ShoppingCartIcon aria-hidden /> Purchase order
            </Button>
            {VARIANTS.map((v) => (
              <Button
                key={v.id}
                variant={v === VARIANTS[0] ? 'default' : 'outline'}
                className="justify-start"
                onClick={() => onNext(v.id)}
                data-testid={`order-then-${v.id}`}
              >
                <v.icon aria-hidden /> {v.label}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
            <section className="flex flex-col gap-2">
              <h3 className="text-[12px] font-semibold">Sizes</h3>
              <SizesPicker
                choice={{ ...NO_CHOICE, ...d.value }}
                all={d.sizes}
                base={d.spec.size}
                onChange={(techpackSizes) => d.setValue((v) => ({ ...v, techpackSizes }))}
              />
            </section>
            <ProductionOrderFields
              show="order"
              value={d.value}
              onChange={(next) => d.setValue((v) => ({ ...v, ...next }))}
              sizes={d.used}
              baseSize={d.spec.size}
              references={
                <OrderReferences
                  references={references}
                  materials={d.draft.materials ?? []}
                  onChange={(next) =>
                    d.setValue((v) => ({ ...v, order: { ...v.order, references: next } }))
                  }
                />
              }
              materials={
                <MaterialLines
                  state={d.draft}
                  layouts={d.layouts}
                  withCost={false}
                  onChange={d.changeMaterial}
                  onAdded={d.materialAdded}
                />
              }
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {saved ? 'Later' : 'Cancel'}
          </Button>
          {saved ? null : (
            <Button
              disabled={!started}
              onClick={() => {
                d.save(
                  d.total
                    ? `Production order: ${d.total} garments`
                    : 'Production order: references',
                );
                setSaved(true);
              }}
              data-testid="production-order-save"
            >
              {started ? 'Save the order' : 'Enter a quantity or a reference'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the garment costs (ADR-129): prices, making costs, margin; one garment and the order. */
function ProductCostingDialog({ onClose }: { onClose: () => void }) {
  const d = useOrderDraft();
  if (!d.spec) return null;
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[90vh] flex-col sm:max-w-2xl"
        data-testid="product-costing-dialog"
      >
        <DialogHeader>
          <DialogTitle>Product costing</DialogTitle>
          <DialogDescription>
            {d.total
              ? `For the production order: ${d.used
                  .filter((s) => d.value.production[s])
                  .map((s) => `${s} × ${d.value.production[s]}`)
                  .join(', ')}. Sizes and quantities are changed in Production order.`
              : 'The cost of one garment. Enter quantities in Production order to see the whole order.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
          <section className="flex flex-col gap-2">
            <h3 className="text-[12px] font-semibold">Materials</h3>
            <MaterialLines
              state={d.draft}
              layouts={d.layouts}
              onChange={d.changeMaterial}
              onAdded={d.materialAdded}
            />
          </section>
          <ProductionOrderFields
            show="costs"
            value={d.value}
            onChange={(next) => d.setValue((v) => ({ ...v, ...next }))}
            sizes={d.used}
            baseSize={d.spec.size}
          />
          <CostPreview state={d.draft} layouts={d.layouts} start />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              d.save('Product costing');
              onClose();
            }}
            data-testid="product-costing-save"
          >
            Save the costing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The one screen before a tech pack: everything known, to read (ADR-129). Edit makes it changeable;
 * whether costs or body measurements are in it was chosen in the menu.
 */
function TechPackDialog({ variant, onClose }: { variant: Variant; onClose: () => void }) {
  const display = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const withCost = variant === 'cost';
  const withBody = variant === 'body';
  const [editing, setEditing] = useState(false);
  const generate = useQuickTechPack();
  const [newPicture, setNewPicture] = useState(false);
  const models = useModelsFor('image_generation');
  const [model, setModel] = useState('');
  const flat = display.materialChoice?.cover === 'flat';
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
            Filled in from the design: Global configuration, Production order, Product costing, and
            BoM and costing.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
          {/* ADR-130: the one part of the tech pack an AI makes. */}
          <div className="flex flex-col gap-1.5" data-testid="tp-cover">
            <CoverPicture disabled={!canEdit} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="tp-model" className="text-[12px]">
                AI model
              </Label>
              <SimpleSelect
                id="tp-model"
                value={model || 'default'}
                onValueChange={(v) => setModel(v === 'default' ? '' : v)}
                disabled={flat}
                options={[
                  {
                    value: 'default',
                    label: `Default model${models.default ? ` (${models.default})` : ''}`,
                  },
                  ...models.options,
                ]}
                data-testid="tp-image-model"
              />
              {flat ? (
                <p className="text-[11px] text-muted-foreground">
                  The pattern flat is drawn without AI, so no model is needed.
                </p>
              ) : null}
            </div>
            {flat ? null : (
              <>
                <p className="text-[11px] text-muted-foreground">
                  {model
                    ? 'A new picture is drawn with this model (one AI image; a fabric used for the first time is read as well).'
                    : 'A finished picture is used when it still shows this design. If there is none, a new one is drawn now (one AI image; a fabric used for the first time is read as well).'}
                </p>
                <label
                  className={cn(
                    'flex items-center gap-1.5 self-start rounded px-1.5 py-0.5',
                    model && LOCKED_CLASS,
                  )}
                >
                  {model ? <LockIcon className="size-3" aria-hidden /> : null}
                  <input
                    type="checkbox"
                    className={model ? 'sr-only' : undefined}
                    checked={newPicture || !!model}
                    disabled={!!model}
                    onChange={(e) => setNewPicture(e.target.checked)}
                    data-testid="tp-new-picture"
                  />
                  Draw a new picture in any case
                </label>
              </>
            )}
          </div>
          {missing.length ? (
            <p
              className="rounded-md border border-status-needs-review/60 bg-status-needs-review/5 p-2"
              data-testid="techpack-missing"
            >
              Not chosen yet, shown as “to be specified”:{' '}
              {missing.map((m) => m.label.toLowerCase()).join(', ')}. Add them in Fabric library and
              Material library.
            </p>
          ) : null}
          <div className="flex items-center gap-2 border-t pt-3">
            <h3 className="text-[13px] font-semibold">What goes in the tech pack</h3>
            <span className="text-[11px] text-muted-foreground" data-testid="tp-mode">
              {editing ? 'Changes are saved with the design' : 'View only'}
            </span>
            {canEdit ? (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto h-7 text-xs"
                aria-pressed={editing}
                onClick={() => setEditing(!editing)}
                data-testid="tp-edit"
              >
                {editing ? <CheckIcon aria-hidden /> : <PencilIcon aria-hidden />}
                {editing ? 'Done' : 'Edit'}
              </Button>
            ) : null}
          </div>
          <div
            className={cn(
              'flex flex-col gap-4',
              // Read-only values stay as readable as the rest of the page.
              !editing &&
                '[&_:disabled]:cursor-default [&_input:disabled]:bg-muted/40 [&_input:disabled]:opacity-100 [&_textarea:disabled]:bg-muted/40 [&_textarea:disabled]:opacity-100',
            )}
            data-testid="tp-settings"
          >
            <TechPackSettings withCost={withCost} withCover={false} readOnly={!editing} />
          </div>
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
                newPicture: newPicture && !flat,
                imageModel: flat ? null : model || null,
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

/** Garment details & sewing instructions: only the model that writes them is asked. */
function GarmentDetailsDialog({ onClose }: { onClose: () => void }) {
  const generate = useGarmentDetails();
  const models = useModelsFor('techpack_documentation');
  const [model, setModel] = useState('');
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent data-testid="details-dialog">
        <DialogHeader>
          <DialogTitle>Garment details &amp; sewing instructions</DialogTitle>
          <DialogDescription>
            Construction order, stitching, finishing, quality points and care, as a PDF of their
            own. They are not part of the tech pack.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <Label htmlFor="details-model" className="text-[12px]">
            Written by
          </Label>
          <SimpleSelect
            id="details-model"
            value={model || 'default'}
            onValueChange={(v) => setModel(v === 'default' ? '' : v)}
            options={[
              {
                value: 'default',
                label: `Default model${models.default ? ` (${models.default})` : ''}`,
              },
              ...models.options,
            ]}
            data-testid="details-model"
          />
          <p className="text-[11px] text-muted-foreground">Costs are not sent to the model.</p>
        </div>
        {generate.error ? (
          <p role="alert" className="text-[12px] text-destructive">
            {toApiError(generate.error).message}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={generate.isPending}
            onClick={() => generate.mutate(model || models.defaultValue)}
            data-testid="details-generate"
          >
            {generate.isPending ? 'Starting…' : 'Generate garment details'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
