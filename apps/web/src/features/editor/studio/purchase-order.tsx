'use client';

import {
  costing,
  DEFAULT_PURCHASE_GROUP,
  groupMaterials,
  materialsBom,
  neededMaterials,
  patternBomRows,
  PURCHASE_SPLIT_LABELS,
  type PurchaseLine,
  type PurchaseOrder,
  purchaseOrdersHtml,
  purchasePlan,
} from '@ai-designer/design-ai';
import {
  type GarmentDesignState,
  patternSpecSchema,
  type Purchase,
  type PurchaseHead,
  purchaseSchema,
  PurchaseSplits,
} from '@ai-designer/garment-model';
import { ClipboardListIcon, PrinterIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { assetContentUrl } from '@/features/assets/api';
import { useOrganization } from '@/features/organizations/organization-provider';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { usePatternSideTab } from '../patterns/library-store';
import { MaterialThumb } from '../patterns/materials-panel';
import { useEditor } from '../store-context';

import { useBomBySize } from './bom-costing';
import { formatMoney, useCostLayouts } from './cost-lines';
import { TABLE_HEAD } from './material-details';
import { useOrderDraft } from './order-draft';
import { Commit } from './production-order';

/**
 * Purchase orders (ADR-133): the bill of materials as what somebody buys. One order for everything,
 * or separate ones per kind of material, per supplier, or shared out by hand (one person buys the
 * fabric, another the zips); each prints on its own. Quantities and rates changed here stay on the
 * purchase order: the bill of materials and the costing keep theirs.
 */

const EMPTY: Purchase = purchaseSchema.parse({});

type HeadKey = Exclude<keyof PurchaseHead, 'freight' | 'discountPct' | 'taxPct'>;

/** The orders worked out from the bill of materials and what was filled in; null while measuring. */
function usePurchasePlan(
  state: GarmentDesignState,
  spec: Parameters<typeof useBomBySize>[1],
  layouts: Parameters<typeof useBomBySize>[2],
) {
  const design = useEditor((s) => s.meta.design);
  const bySize = useBomBySize(state, spec, layouts);
  return useMemo(() => {
    if (!layouts || !bySize) return null;
    const missing = neededMaterials(state).flatMap((n) => (n.found ? [] : [n.key]));
    const bom = materialsBom(state, layouts, missing);
    return purchasePlan(
      state,
      {
        sizes: bom.sizes,
        rows: groupMaterials([...bom.rows, ...patternBomRows(state, bySize)]),
      },
      costing(state, layouts),
      { numberPrefix: `${design.displayId}-PO` },
    );
  }, [state, layouts, bySize, design.displayId]);
}

/** Generated output: the purchase orders saved with this design, each opened again from here. */
export function SavedPurchaseOrders() {
  const saved = useEditor((s) => !!s.display.materialChoice?.purchase);
  return saved ? <SavedList /> : null;
}

function SavedList() {
  const state = useEditor((s) => s.display);
  const canEdit = useEditor((s) => s.meta.capabilities.canEdit);
  const { can } = useOrganization();
  const spec = useMemo(
    () => (state.patternSpec ? patternSpecSchema.parse(state.patternSpec) : null),
    [state.patternSpec],
  );
  const plan = usePurchasePlan(state, spec, useCostLayouts(state));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section
      className="flex flex-col gap-1.5 border-b p-3 text-[12px]"
      data-testid="saved-purchase-orders"
    >
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Purchase orders{plan ? ` · ${plan.orders.length}` : ''}
      </h3>
      {plan ? (
        <ul className="flex flex-col divide-y rounded-md border">
          {plan.orders.map((o) => (
            <li key={o.key} className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{o.number}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {[
                    o.title,
                    o.head.supplier,
                    o.head.date,
                    formatMoney(o.totals.total, plan.currency),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              {canEdit && can('design.generate') ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 px-2 text-[11px]"
                  onClick={() => setOpen(o.key)}
                  data-testid="saved-purchase-open"
                >
                  Open
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="animate-pulse text-muted-foreground">Working out the quantities…</p>
      )}
      {open ? <PurchaseOrderDialog start={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

export function PurchaseOrderDialog({
  onClose,
  onNext,
  start = null,
}: {
  onClose: () => void;
  onNext?: (v: 'order') => void;
  /** The order shown first. */
  start?: string | null;
}) {
  const d = useOrderDraft();
  const { active } = useOrganization();
  const design = useEditor((s) => s.meta.design);
  const [at, setAt] = useState<string | null>(start);
  const plan = usePurchasePlan(d.draft, d.spec, d.layouts);
  if (!d.spec) return null;

  const purchase: Purchase = d.value.purchase ?? EMPTY;
  const set = (patch: Partial<Purchase>) =>
    d.setValue((v) => ({ ...v, purchase: { ...(v.purchase ?? EMPTY), ...patch } }));
  const order = plan?.orders.find((o) => o.key === at) ?? plan?.orders[0] ?? null;
  const setHead = (patch: Partial<PurchaseHead>) =>
    order &&
    set({
      heads: { ...purchase.heads, [order.key]: { ...purchase.heads[order.key], ...patch } },
    });
  const setLine = (key: string, patch: Partial<Purchase['lines'][string]>) =>
    set({ lines: { ...purchase.lines, [key]: { ...purchase.lines[key], ...patch } } });

  /** My own split: a new name moves every line of the order, with what was filled in. */
  const rename = (o: PurchaseOrder, name: string) => {
    const title = name.trim();
    if (!title || title === o.title) return false;
    const key = `own:${title.toLowerCase()}`;
    const lines = { ...purchase.lines };
    for (const l of o.lines) lines[l.key] = { ...lines[l.key], group: title };
    const { [o.key]: head, ...heads } = purchase.heads;
    set({ lines, heads: { ...heads, [key]: { ...head, ...heads[key] } } });
    setAt(key);
    return true;
  };
  const freeName = () => {
    const taken = new Set((plan?.orders ?? []).map((o) => o.title.toLowerCase()));
    for (let i = 2; ; i++) if (!taken.has(`order ${i}`)) return `Order ${i}`;
  };

  const print = (chosen: readonly PurchaseOrder[]) => {
    if (!plan) return;
    const w = window.open('', '_blank');
    if (!w) {
      toast.error('The browser blocked the print window. Allow pop-ups for this page.');
      return;
    }
    // A printed order keeps its number and date, whatever changes in the materials afterwards.
    const today = new Date().toISOString().slice(0, 10);
    const orders = chosen.map((o) => ({
      ...o,
      head: { ...o.head, number: o.number, date: o.head.date ?? today },
    }));
    const kept: Purchase = {
      ...purchase,
      heads: {
        ...purchase.heads,
        ...Object.fromEntries(
          orders.map((o) => [
            o.key,
            { ...purchase.heads[o.key], number: o.number, date: o.head.date },
          ]),
        ),
      },
    };
    const url = (id: string) =>
      new URL(assetContentUrl(active.id, id, 'preview_1024'), window.location.origin).toString();
    w.document.open();
    w.document.write(
      purchaseOrdersHtml(orders, {
        company: {
          name: active.name,
          logoUrl: active.logoAssetId ? url(active.logoAssetId) : null,
        },
        style: { name: design.name, number: design.displayId },
        billTo: purchase.billTo ?? null,
        shipTo: purchase.shipTo ?? null,
        taxId: purchase.taxId ?? null,
        productionOrderNo: d.value.order.orderNo ?? null,
        currency: plan.currency,
        garments: plan.garments,
        imageUrl: url,
      }).replace(
        '</body>',
        '<script>window.onload=()=>setTimeout(()=>window.print(),300)</' + 'script></body>',
      ),
    );
    w.document.close();
    d.setValue((v) => ({ ...v, purchase: kept }));
    d.save('Purchase order', { purchase: kept });
  };

  const text = (key: HeadKey, label: string, opts: { max?: number; placeholder?: string } = {}) => (
    <Field id={`pur-${key}`} label={label}>
      <Commit
        key={`${order!.key}-${key}`}
        id={`pur-${key}`}
        value={order!.head[key] ?? ''}
        maxLength={opts.max ?? 120}
        {...(opts.placeholder ? { placeholder: opts.placeholder } : {})}
        onCommit={(v) => void setHead({ [key]: v.trim() || null })}
        testId={`pur-${key}`}
      />
    </Field>
  );
  const date = (key: 'date' | 'requiredBy', label: string) => (
    <Field id={`pur-${key}`} label={label}>
      <input
        id={`pur-${key}`}
        type="date"
        className="h-8 rounded-md border border-input bg-transparent px-2 text-[12px]"
        value={order!.head[key] ?? ''}
        onChange={(e) => void setHead({ [key]: e.target.value || null })}
      />
    </Field>
  );
  const number = (key: 'discountPct' | 'taxPct' | 'freight', label: string, max: number) => (
    <Field id={`pur-${key}`} label={label}>
      <Commit
        key={`${order!.key}-${key}`}
        id={`pur-${key}`}
        className="text-right"
        value={order!.head[key] ? String(order!.head[key]) : ''}
        inputMode="decimal"
        placeholder="0"
        onCommit={(v) => {
          const n = v.trim() ? Number(v.replace(',', '.')) : null;
          if (n !== null && (!Number.isFinite(n) || n < 0 || n > max)) return false;
          setHead({ [key]: n });
          return true;
        }}
        testId={`pur-${key}`}
      />
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[92vh] flex-col sm:max-w-5xl"
        data-testid="purchase-order-dialog"
      >
        <DialogHeader>
          <DialogTitle>Purchase order</DialogTitle>
          <DialogDescription>
            What to buy, from the bill of materials (BoM). Quantities and rates changed here are for
            the purchase order only.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="pur-basis">
              {!plan
                ? ''
                : plan.garments
                  ? `For ${plan.garments} garments${plan.wastagePct ? `, with ${plan.wastagePct} % wastage` : ''}.`
                  : 'No production quantities yet, so these amounts are for one garment.'}
            </span>
            {onNext ? (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto h-7 text-xs"
                onClick={() => {
                  d.save('Purchase order');
                  onNext('order');
                }}
                data-testid="pur-to-order"
              >
                <ClipboardListIcon aria-hidden /> Production order
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">How to split it</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="How to split it">
              {PurchaseSplits.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={purchase.split === s}
                  className={cn('h-7 rounded-md px-2.5', choice(purchase.split === s))}
                  onClick={() => {
                    set({ split: s });
                    setAt(null);
                  }}
                  data-testid={`pur-split-${s}`}
                >
                  {PURCHASE_SPLIT_LABELS[s]}
                </button>
              ))}
            </div>
            {purchase.split === 'own' ? (
              <p className="text-[11px] text-muted-foreground">
                Choose an order for each material in the table, and name each order after the person
                who buys it.
              </p>
            ) : null}
          </div>

          {!plan ? (
            <p className="animate-pulse text-muted-foreground">Working out the quantities…</p>
          ) : !order ? (
            <p className="text-muted-foreground">
              No materials yet. Add them in BoM and costing, or in Product costing.
            </p>
          ) : (
            <>
              {plan.orders.length > 1 ? (
                <div role="tablist" aria-label="Purchase orders" className="flex flex-wrap gap-1">
                  {plan.orders.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      role="tab"
                      aria-selected={o === order}
                      className={cn('h-7 rounded-md px-2.5', choice(o === order))}
                      onClick={() => setAt(o.key)}
                      data-testid="pur-tab"
                    >
                      {o.title} ({o.lines.filter((l) => !l.skipped).length})
                    </button>
                  ))}
                </div>
              ) : null}

              <section className="flex flex-col gap-2" aria-label="Order">
                <h3 className="font-semibold">Order</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {purchase.split === 'own' ? (
                    <Field id="pur-title" label="Name of this order">
                      <Commit
                        key={order.key}
                        id="pur-title"
                        value={order.title}
                        maxLength={80}
                        onCommit={(v) => rename(order, v)}
                        testId="pur-title"
                      />
                    </Field>
                  ) : null}
                  <Field id="pur-number" label="Purchase order no.">
                    <Commit
                      key={order.key}
                      id="pur-number"
                      value={order.number}
                      maxLength={60}
                      onCommit={(v) => void setHead({ number: v.trim() || null })}
                      testId="pur-number"
                    />
                  </Field>
                  {date('date', 'Date')}
                  {date('requiredBy', 'Required by')}
                  {text('buyer', 'Bought by', { placeholder: 'Who buys it' })}
                </div>
              </section>

              <section className="flex flex-col gap-2" aria-label="Supplier">
                <h3 className="font-semibold">Supplier</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {text('supplier', 'Supplier')}
                  {text('supplierContact', 'Contact person')}
                  {text('supplierPhone', 'Phone', { max: 60 })}
                  {text('supplierEmail', 'Email', { max: 160 })}
                  <div className="col-span-2">
                    {text('supplierAddress', 'Address', { max: 500 })}
                  </div>
                  {text('supplierTaxId', 'GST / tax no.', { max: 60 })}
                </div>
              </section>

              {/* Never squeezed by the window's own scrolling. */}
              <div className="shrink-0 overflow-x-auto">
                <table className="w-full min-w-[50rem]" data-testid="pur-table">
                  <thead>
                    <tr className={TABLE_HEAD}>
                      <th className="w-12">Buy</th>
                      <th>Material</th>
                      <th className="w-28">Article no.</th>
                      {purchase.split === 'own' ? <th className="w-36">Order</th> : null}
                      <th className="w-32 text-right">Quantity</th>
                      <th className="w-32 text-right">Rate ({plan.currency})</th>
                      <th className="w-28 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.lines.map((l) => (
                      <LineRow
                        key={l.key}
                        line={l}
                        state={d.draft}
                        onChange={(patch) => setLine(l.key, patch)}
                        {...(purchase.split === 'own'
                          ? {
                              groups: plan.orders.map((o) => o.title),
                              group: order.title,
                              onGroup: (g: string | null) =>
                                setLine(l.key, { group: g ?? freeName() }),
                            }
                          : {})}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
                <div className="grid grid-cols-2 content-start gap-2">
                  {text('paymentTerms', 'Payment terms', {
                    max: 200,
                    placeholder: '30 days after delivery',
                  })}
                  {text('deliveryTerms', 'Delivery terms', {
                    max: 200,
                    placeholder: 'Delivered to the factory',
                  })}
                  <div className="col-span-2">{text('notes', 'Notes', { max: 1000 })}</div>
                  <h3 className="col-span-2 mt-1 font-semibold">Your company, on every order</h3>
                  {(
                    [
                      ['billTo', 'Bill to (address)', 500],
                      ['shipTo', 'Ship to (address)', 500],
                      ['taxId', 'Your GST / tax no.', 60],
                    ] as const
                  ).map(([key, label, max]) => (
                    <Field key={key} id={`pur-${key}`} label={label}>
                      <Commit
                        id={`pur-${key}`}
                        value={purchase[key] ?? ''}
                        maxLength={max}
                        onCommit={(v) => set({ [key]: v.trim() || null })}
                        testId={`pur-${key}`}
                      />
                    </Field>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  {number('discountPct', 'Discount (%)', 100)}
                  {number('freight', `Freight (${plan.currency})`, 10_000_000)}
                  {number('taxPct', 'GST / tax (%)', 100)}
                  <dl
                    className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-md border bg-muted/30 p-2 tabular-nums"
                    data-testid="pur-totals"
                  >
                    <dt>Subtotal</dt>
                    <dd className="text-right">{formatMoney(order.totals.subtotal, null)}</dd>
                    {order.totals.discount ? (
                      <>
                        <dt>Discount</dt>
                        <dd className="text-right">−{formatMoney(order.totals.discount, null)}</dd>
                      </>
                    ) : null}
                    {order.totals.freight ? (
                      <>
                        <dt>Freight</dt>
                        <dd className="text-right">{formatMoney(order.totals.freight, null)}</dd>
                      </>
                    ) : null}
                    {order.totals.tax ? (
                      <>
                        <dt>Tax</dt>
                        <dd className="text-right">{formatMoney(order.totals.tax, null)}</dd>
                      </>
                    ) : null}
                    <dt className="border-t pt-1 font-semibold">Total</dt>
                    <dd className="border-t pt-1 text-right font-semibold" data-testid="pur-total">
                      {formatMoney(order.totals.total, plan.currency)}
                    </dd>
                  </dl>
                  {order.totals.unpriced.length ? (
                    <p className="text-[11px] text-status-needs-review">
                      Not in the total, no quantity or rate: {order.totals.unpriced.join(', ')}.
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {order && plan ? (
            <>
              <Button
                variant="outline"
                disabled={order.lines.every((l) => l.skipped)}
                onClick={() => print([order])}
                data-testid="pur-print"
              >
                <PrinterIcon aria-hidden />{' '}
                {plan.orders.length > 1 ? 'Save and print this order' : 'Save and print'}
              </Button>
              {plan.orders.length > 1 ? (
                <Button
                  variant="outline"
                  onClick={() => print(plan.orders)}
                  data-testid="pur-print-all"
                >
                  <PrinterIcon aria-hidden /> Save and print all {plan.orders.length}
                </Button>
              ) : null}
            </>
          ) : null}
          <Button
            onClick={() => {
              // Kept even when nothing was changed, so it is listed in Generated output.
              d.save('Purchase order', { purchase });
              usePatternSideTab.getState().setTab('looks');
              toast.success('Your purchase order is listed in Generated output, in the sidebar.');
              onClose();
            }}
            data-testid="purchase-order-save"
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineRow({
  line: l,
  state,
  onChange,
  groups,
  group,
  onGroup,
}: {
  line: PurchaseLine;
  state: GarmentDesignState;
  onChange: (patch: { qty?: number | null; rate?: number | null; skip?: boolean }) => void;
  /** My own split: the orders there are, and the one this line is on. */
  groups?: string[];
  group?: string;
  /** Null: a new order. */
  onGroup?: (group: string | null) => void;
}) {
  const material = state.materials?.find((m) => m.id === l.materialId) ?? null;
  const amount = (v: string, max: number, apply: (n: number | null) => void) => {
    const n = v.trim() ? Number(v.replace(',', '.')) : null;
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > max)) return false;
    apply(n);
    return true;
  };
  return (
    <tr
      className={cn('border-t align-top', l.skipped && 'text-muted-foreground line-through')}
      data-testid={`pur-line-${l.key}`}
    >
      <td className="px-2 py-3">
        <input
          type="checkbox"
          checked={!l.skipped}
          onChange={(e) => onChange({ skip: !e.target.checked })}
          aria-label={`Buy ${l.name}`}
          data-testid={`pur-buy-${l.key}`}
        />
      </td>
      <td className="px-2 py-1.5">
        <span className="flex items-start gap-1.5">
          {material ? <MaterialThumb material={material} size={28} /> : null}
          <span className="min-w-0">
            <span className="block font-medium">{l.name}</span>
            <span className="block text-[11px] text-muted-foreground">
              {l.open
                ? 'Not chosen yet'
                : [l.supplier, l.details].filter(Boolean).join(' · ') || null}
            </span>
          </span>
        </span>
      </td>
      <td className="px-2 py-3">{l.article || '—'}</td>
      {onGroup ? (
        <td className="px-2 py-1.5">
          <SimpleSelect
            aria-label={`Order for ${l.name}`}
            value={group ?? DEFAULT_PURCHASE_GROUP}
            onValueChange={(v) => onGroup(v === '__new' ? null : v)}
            options={[
              ...(groups ?? []).map((g) => ({ value: g, label: g })),
              { value: '__new', label: 'New order…' },
            ]}
            data-testid={`pur-group-${l.key}`}
          />
        </td>
      ) : null}
      <td className="px-2 py-1.5">
        <span className="flex items-center gap-1">
          <Commit
            id={`pur-qty-${l.key}`}
            ariaLabel={`Quantity of ${l.name}`}
            className="text-right tabular-nums"
            value={l.qty === null ? '' : String(l.qty)}
            inputMode="decimal"
            placeholder="—"
            onCommit={(v) =>
              amount(v, 100_000_000, (n) => onChange({ qty: n === l.needed ? null : n }))
            }
            testId={`pur-qty-${l.key}`}
          />
          <span className="w-6 shrink-0">{l.unit}</span>
        </span>
        {l.needed !== null && l.qty !== l.needed ? (
          <span className="block text-right text-[10px] text-muted-foreground">
            needed: {l.needed} {l.unit}
          </span>
        ) : null}
      </td>
      <td className="px-2 py-1.5">
        <Commit
          id={`pur-rate-${l.key}`}
          ariaLabel={`Rate of ${l.name}`}
          className="text-right tabular-nums"
          value={l.rate === null ? '' : String(l.rate)}
          inputMode="decimal"
          placeholder="0.00"
          onCommit={(v) =>
            amount(v, 1_000_000, (n) => onChange({ rate: n === l.listRate ? null : n }))
          }
          testId={`pur-rate-${l.key}`}
        />
        {l.foreign && l.rate === null ? (
          <span className="block text-right text-[10px] text-status-needs-review">
            priced in {l.foreign}
          </span>
        ) : null}
      </td>
      <td className="px-2 py-3 text-right tabular-nums" data-testid={`pur-amount-${l.key}`}>
        {formatMoney(l.amount, null)}
      </td>
    </tr>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-[12px]">
        {label}
      </Label>
      {children}
    </div>
  );
}
