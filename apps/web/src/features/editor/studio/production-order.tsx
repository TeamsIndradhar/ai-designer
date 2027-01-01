'use client';

import {
  DEFAULT_CURRENCY,
  type MaterialChoice,
  type ProductionOrder,
} from '@ai-designer/garment-model';
import { PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { cn } from '@/lib/utils';

/**
 * The production order (ADR-126): quantities per size, who and when; and apart from it (ADR-129) the
 * costs per garment besides the materials. The same fields are used in the Production order and
 * Product costing windows, the tech pack's set-up and Global configuration; all edit the design's
 * one order.
 */
export type OrderValue = Pick<MaterialChoice, 'production'> & { order: ProductionOrder };

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'CNY', 'BDT', 'JPY'];

const COSTS: readonly ['cutting' | 'stitching' | 'finishing' | 'packing' | 'other', string][] = [
  ['cutting', 'Cutting'],
  ['stitching', 'Stitching'],
  ['finishing', 'Finishing'],
  ['packing', 'Packing'],
  ['other', 'Other'],
];

/** Garments to produce, counting only some sizes. */
export const orderTotal = (production: Record<string, number>, sizes: readonly string[]) =>
  sizes.reduce((a, s) => a + (production[s] ?? 0), 0);

export function ProductionOrderFields({
  value,
  onChange,
  sizes,
  baseSize,
  show,
  materials,
  references,
  disabled,
}: {
  value: OrderValue;
  onChange: (next: OrderValue, label: string) => void;
  sizes: readonly string[];
  baseSize: string;
  /** The order itself, or the costs per garment. */
  show: 'order' | 'costs';
  /** The list of materials with their quantities (ADR-128). */
  materials?: React.ReactNode;
  /** What the customer sent along (ADR-133). */
  references?: React.ReactNode;
  disabled?: boolean;
}) {
  const { order, production } = value;
  const currency = order.currency ?? DEFAULT_CURRENCY;
  const set = (patch: Partial<ProductionOrder>, label: string) =>
    onChange({ ...value, order: { ...order, ...patch } }, `Production order: ${label}`);
  const text = (key: 'orderNo' | 'buyer' | 'factory', label: string, max: number) => (
    <Cell label={label} id={`po-${key}`}>
      <Commit
        id={`po-${key}`}
        value={order[key] ?? ''}
        maxLength={max}
        disabled={disabled}
        onCommit={(v) => set({ [key]: v.trim() || null }, label.toLowerCase())}
      />
    </Cell>
  );
  const date = (key: 'orderDate' | 'deliveryDate', label: string) => (
    <Cell label={label} id={`po-${key}`}>
      <Input
        id={`po-${key}`}
        type="date"
        className="h-8 text-[12px]"
        value={order[key] ?? ''}
        disabled={disabled}
        onChange={(e) => set({ [key]: e.target.value || null }, label.toLowerCase())}
      />
    </Cell>
  );
  const number = (
    key: (typeof COSTS)[number][0] | 'wastagePct' | 'overheadPct' | 'marginPct',
    label: string,
    max: number,
  ) => (
    <Cell key={key} label={label} id={`po-${key}`}>
      <Commit
        id={`po-${key}`}
        value={order[key] === null || order[key] === undefined ? '' : String(order[key])}
        inputMode="decimal"
        placeholder="0"
        disabled={disabled}
        onCommit={(v) => {
          const n = Number(v.replace(',', '.'));
          if (!v.trim()) set({ [key]: null }, label.toLowerCase());
          else if (Number.isFinite(n) && n >= 0 && n <= max) set({ [key]: n }, label.toLowerCase());
          else return false;
          return true;
        }}
        testId={`po-${key}`}
      />
    </Cell>
  );
  const total = orderTotal(production, sizes);
  const extra = order.extra ?? [];
  const setExtra = (i: number, next: { name: string; amount: number } | null) =>
    set(
      { extra: extra.flatMap((x, k) => (k === i ? (next ? [next] : []) : [x])) },
      next ? next.name : 'remove a cost',
    );
  const making =
    COSTS.reduce((a, [k]) => a + (order[k] ?? 0), 0) + extra.reduce((a, x) => a + x.amount, 0);
  return (
    <div
      className="@container flex flex-col gap-4 text-[12px]"
      data-testid={show === 'order' ? 'production-order' : 'making-costs'}
    >
      {show === 'order' ? (
        <>
          <Group title={`Quantity per size${total ? ` · ${total} garments` : ''}`}>
            <ul
              className="grid grid-cols-2 gap-2 @md:grid-cols-4 @xl:grid-cols-6"
              data-testid="config-production"
            >
              {sizes.map((s) => (
                <li key={s} className="flex flex-col gap-1">
                  <Label htmlFor={`po-qty-${s}`} className="text-[12px]">
                    {s}
                    {s === baseSize ? ' (base)' : ''}
                  </Label>
                  <Commit
                    id={`po-qty-${s}`}
                    value={production[s] ? String(production[s]) : ''}
                    inputMode="numeric"
                    placeholder="0"
                    disabled={disabled}
                    onCommit={(v) => {
                      const n = v.trim() ? Number(v) : 0;
                      if (!Number.isInteger(n) || n < 0 || n > 10_000_000) return false;
                      const next = { ...production };
                      if (n) next[s] = n;
                      else delete next[s];
                      onChange({ ...value, production: next }, `Production order: ${s} quantity`);
                      return true;
                    }}
                    testId={`config-qty-${s}`}
                  />
                </li>
              ))}
            </ul>
          </Group>
          <Group title="Order">
            <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
              {text('orderNo', 'Order no.', 60)}
              {text('buyer', 'Buyer', 120)}
              {text('factory', 'Factory', 120)}
              {date('orderDate', 'Order date')}
              {date('deliveryDate', 'Delivery date')}
              {number('wastagePct', 'Wastage (%)', 100)}
            </div>
          </Group>
          {references ? <Group title="References from the customer">{references}</Group> : null}
          {materials ? <Group title="Materials needed">{materials}</Group> : null}
          <Cell label="Notes for the factory" id="po-notes">
            <Commit
              id="po-notes"
              value={order.notes ?? ''}
              maxLength={1000}
              disabled={disabled}
              onCommit={(v) => set({ notes: v.trim() || null }, 'notes')}
            />
          </Cell>
        </>
      ) : (
        <Group
          title={`Costs per garment, besides materials${making ? ` · ${currency} ${making.toFixed(2)}` : ''}`}
        >
          <div className="grid grid-cols-2 gap-2 @md:grid-cols-3">
            <Cell label="Currency" id="po-currency">
              <SimpleSelect
                id="po-currency"
                value={currency}
                disabled={!!disabled}
                onValueChange={(v) => set({ currency: v }, `currency ${v}`)}
                options={[...new Set([...CURRENCIES, currency])].map((c) => ({
                  value: c,
                  label: c,
                }))}
              />
            </Cell>
            {COSTS.map(([k, label]) => number(k, label, 10_000_000))}
            {number('overheadPct', 'Overhead (%)', 1000)}
            {number('marginPct', 'Margin (%)', 1000)}
          </div>
          {/* ADR-128: costs with their own names. */}
          {extra.length ? (
            <ul className="flex flex-col gap-1.5" data-testid="po-extra">
              {extra.map((x, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Commit
                    id={`po-extra-name-${i}`}
                    ariaLabel="Name of the cost"
                    value={x.name}
                    maxLength={60}
                    disabled={disabled}
                    onCommit={(v) => {
                      if (!v.trim()) return false;
                      setExtra(i, { ...x, name: v.trim() });
                      return true;
                    }}
                    testId={`po-extra-name-${i}`}
                  />
                  <Commit
                    id={`po-extra-amount-${i}`}
                    ariaLabel={`${x.name} per garment`}
                    value={x.amount ? String(x.amount) : ''}
                    inputMode="decimal"
                    placeholder="0"
                    disabled={disabled}
                    onCommit={(v) => {
                      const n = v.trim() ? Number(v.replace(',', '.')) : 0;
                      if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return false;
                      setExtra(i, { ...x, amount: n });
                      return true;
                    }}
                    testId={`po-extra-amount-${i}`}
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded p-1 hover:bg-accent"
                    aria-label={`Remove ${x.name}`}
                    disabled={disabled}
                    onClick={() => setExtra(i, null)}
                  >
                    <XIcon className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {extra.length < 20 ? (
            <button
              type="button"
              className="flex items-center gap-1 self-start rounded border px-2 py-1 text-[12px] hover:bg-accent disabled:opacity-50"
              disabled={disabled}
              onClick={() =>
                set({ extra: [...extra, { name: 'Another cost', amount: 0 }] }, 'add a cost')
              }
              data-testid="po-extra-add"
            >
              <PlusIcon className="size-3.5" aria-hidden /> Add another cost
            </button>
          ) : null}
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[12px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Cell({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="text-[12px]">
        {label}
      </Label>
      {children}
    </div>
  );
}

/** A field that takes its value on blur or Enter; a refused value goes back to the last one. */
export function Commit({
  value,
  onCommit,
  testId,
  ariaLabel,
  className,
  ...input
}: {
  value: string;
  onCommit: (v: string) => boolean | void;
  testId?: string;
  /** When there is no visible label. */
  ariaLabel?: string;
  className?: string;
  id: string;
  disabled?: boolean | undefined;
  maxLength?: number;
  placeholder?: string;
  inputMode?: 'numeric' | 'decimal';
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Input
      {...input}
      className={cn('h-8 text-[12px]', className)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value && onCommit(draft) === false) setDraft(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      aria-label={ariaLabel}
      data-testid={testId}
    />
  );
}
