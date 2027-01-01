'use client';

import {
  chosenSizes,
  type Costing,
  costing,
  fabricMarkers,
  type Layouts,
  materialQuantity,
  materialsBom,
  materialUnit,
  productionBom,
  usedMaterials,
  verifiedName,
} from '@ai-designer/design-ai';
import {
  DEFAULT_CURRENCY,
  type GarmentDesignState,
  type Material,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import { sizesFor } from '@ai-designer/pattern-model';
import { CalculatorIcon, ChevronUpIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';

import { MATERIAL_LABELS, MaterialThumb } from '../patterns/materials-panel';

import { EditDetails, ForgottenMaterials, MaterialDetails, TABLE_HEAD } from './material-details';
import { Commit } from './production-order';

/**
 * The cost of the garment and of the order, worked out here from the pattern, the materials and the
 * production order (ADR-128) — the same calculation the tech pack prints, and never an AI's.
 */

/** Cutting layouts of the base size and the tech pack's sizes (graded in the background). */
export function useCostLayouts(state: GarmentDesignState): Layouts | null {
  const { patternPieces, patternSpec, trims } = state;
  // The sizes of the tech pack: the chosen ones, else those on order (ADR-129).
  const choice = state.materialChoice;
  const wanted = JSON.stringify([
    choice?.techpackSizes ?? null,
    choice?.techpackSizes ? {} : (choice?.production ?? {}),
  ]);
  const widths = (state.materials ?? []).map((m) => `${m.id}:${m.widthCm ?? ''}`).join('|');
  const [layouts, setLayouts] = useState<Layouts | null>(null);
  useEffect(() => {
    // After the window is drawn: grading every ordered size can take a moment.
    const t = setTimeout(() => {
      if (!patternSpec) return;
      const spec = patternSpecSchema.parse(patternSpec);
      const chart = spec.sizeSystem === 'custom' ? (spec.customChart ?? null) : null;
      const [techpackSizes, production] = JSON.parse(wanted) as [
        string[] | null,
        Record<string, number>,
      ];
      const sizes = chosenSizes(
        { techpackSizes, production },
        sizesFor(spec.audience, spec.sizeSystem, chart),
        spec.size,
      );
      setLayouts(
        fabricMarkers(
          { ...state, patternPieces, patternSpec, trims },
          {
            system: spec.sizeSystem,
            ...(chart ? { customChart: chart } : {}),
            baseSize: spec.size,
            sizes: sizes.includes(spec.size) ? sizes : [spec.size, ...sizes],
          },
        ),
      );
    }, 30);
    return () => clearTimeout(t);
    // Only what the layouts depend on: prices and quantities do not redraw them.
  }, [patternPieces, patternSpec, trims, wanted, widths]);
  return layouts;
}

/** 1,23,456.00 for rupees, 123,456.00 otherwise. */
export const formatMoney = (n: number | null | undefined, currency: string | null) =>
  n === null || n === undefined
    ? '—'
    : `${currency ? `${currency} ` : ''}${n.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

const amount = (n: number | null | undefined, unit: string) =>
  n === null || n === undefined
    ? '—'
    : unit === 'm'
      ? `${n.toFixed(2)} m`
      : `${Math.round(n * 100) / 100} pc`;

const SOURCE = {
  entered: '',
  pattern: 'from the pattern',
  assumed: 'assumed',
  unknown: 'enter how many',
} as const;

/**
 * Every material the garment uses: how much one garment needs, its price, what that costs, and how
 * much the whole order needs. Quantities and prices are changed right here.
 */
export function MaterialLines({
  state,
  layouts,
  onChange,
  onAdded,
  withCost = true,
  disabled,
}: {
  state: GarmentDesignState;
  layouts: Layouts | null;
  onChange: (id: string, patch: Partial<Material>, label: string) => void;
  /** A forgotten material was added from here (ADR-133). */
  onAdded?: (id: string) => void;
  withCost?: boolean;
  disabled?: boolean | undefined;
}) {
  const used = useMemo(() => usedMaterials(state), [state]);
  const data = useMemo(() => {
    if (!layouts) return null;
    const ct = costing(state, layouts);
    const bom = materialsBom(state, layouts);
    return { ct, bom, order: productionBom(state, bom) };
  }, [state, layouts]);
  // The material whose details are open (ADR-133).
  const [open, setOpen] = useState<string | null>(null);
  const currency = data?.ct.currency ?? state.materialChoice?.order?.currency ?? DEFAULT_CURRENCY;
  const base = Math.max(0, data?.ct.sizes.indexOf(data.ct.baseSize ?? '') ?? 0);
  const garments = data?.order.garments ?? 0;
  const trims = (data?.ct.rows ?? []).filter((r) => !r.materialId);
  return (
    <div className="flex flex-col gap-1.5" data-testid="material-lines">
      {used.length || trims.length ? (
        <div className="shrink-0 overflow-x-auto">
          <table className="w-full min-w-[26rem] text-[12px]">
            <thead>
              <tr className={TABLE_HEAD}>
                <th>Material</th>
                <th className="w-28">For one garment</th>
                {withCost ? <th className="w-28">Price ({currency})</th> : null}
                {withCost ? <th className="w-24 text-right">Cost</th> : null}
                {garments ? <th className="w-24 text-right">Buy for {garments}</th> : null}
              </tr>
            </thead>
            <tbody>
              {used.map((m) => {
                const row = data?.ct.rows.find((r) => r.materialId === m.id);
                const at = data?.bom.rows.findIndex((r) => r.materialId === m.id) ?? -1;
                const buy = at >= 0 ? data?.order.rows[at] : undefined;
                const unit = materialUnit(m.type);
                const qty = row?.qty[base] ?? null;
                const laid = m.type === 'fabric' || (m.type === 'interfacing' && qty !== null);
                const src = materialQuantity(state, m).source;
                const foreign = !!m.currency && m.currency !== currency && m.price !== null;
                const columns = 2 + (withCost ? 2 : 0) + (garments ? 1 : 0);
                return (
                  <Fragment key={m.id}>
                    <tr className="border-t align-top" data-testid={`line-${m.id}`}>
                      <td className="py-1.5 pr-2 pl-2">
                        <span className="flex items-center gap-1.5">
                          <MaterialThumb material={m} size={24} />
                          <span className="min-w-0">
                            <span className="block font-medium">{m.name}</span>
                            <span className="block text-[11px] text-muted-foreground">
                              {[MATERIAL_LABELS[m.type], m.supplier, m.article]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                          {disabled ? null : (
                            <EditDetails
                              name={m.name}
                              open={open === m.id}
                              onClick={() => setOpen(open === m.id ? null : m.id)}
                              testId={`line-edit-${m.id}`}
                            />
                          )}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2">
                        {m.type === 'fabric' || row?.verified ? (
                          <span
                            className="block"
                            title={
                              row?.verified
                                ? 'Changed in BoM and costing'
                                : 'From the cutting layout'
                            }
                          >
                            {amount(qty, unit)}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <Commit
                              id={`line-qty-${m.id}`}
                              ariaLabel={`Quantity of ${m.name} for one garment`}
                              value={qty === null ? '' : String(qty)}
                              inputMode="decimal"
                              placeholder="—"
                              disabled={disabled}
                              onCommit={(v) => {
                                const n = Number(v.replace(',', '.'));
                                if (!v.trim())
                                  onChange(
                                    m.id,
                                    { quantity: null, partQuantities: undefined },
                                    'quantity',
                                  );
                                else if (Number.isFinite(n) && n >= 0 && n <= 100_000)
                                  onChange(m.id, { quantity: n }, 'quantity');
                                else return false;
                                return true;
                              }}
                              testId={`line-qty-${m.id}`}
                            />
                            {unit}
                          </span>
                        )}
                        <span
                          className={
                            qty === null && layouts
                              ? 'text-[10px] text-status-needs-review'
                              : 'text-[10px] text-muted-foreground'
                          }
                        >
                          {row?.verified
                            ? verifiedName(state).toLowerCase()
                            : laid && src !== 'entered'
                              ? 'from the layout'
                              : SOURCE[src]}
                        </span>
                      </td>
                      {withCost ? (
                        <td className="py-1.5 pr-2">
                          <span className="flex items-center gap-1">
                            <Commit
                              id={`config-price-${m.id}`}
                              ariaLabel={`Price of ${m.name} per ${unit === 'm' ? 'metre' : 'piece'}`}
                              value={foreign || m.price === null ? '' : String(m.price)}
                              inputMode="decimal"
                              placeholder="0.00"
                              disabled={disabled}
                              onCommit={(v) => {
                                const n = Number(v.replace(',', '.'));
                                if (!v.trim()) onChange(m.id, { price: null }, 'price');
                                else if (Number.isFinite(n) && n >= 0 && n <= 1_000_000)
                                  onChange(m.id, { price: n, currency }, 'price');
                                else return false;
                                return true;
                              }}
                              testId={`config-price-${m.id}`}
                            />
                            /{unit}
                          </span>
                          {foreign ? (
                            <span className="text-[10px] text-status-needs-review">
                              {m.currency} {m.price!.toFixed(2)}, not counted
                            </span>
                          ) : m.price === null ? (
                            <span className="text-[10px] text-status-needs-review">
                              no price yet
                            </span>
                          ) : null}
                        </td>
                      ) : null}
                      {withCost ? (
                        <td className="py-2.5 text-right">{formatMoney(row?.cost[base], null)}</td>
                      ) : null}
                      {garments ? (
                        <td className="py-2.5 text-right" data-testid={`line-buy-${m.id}`}>
                          {buy && buy.toBuy !== null ? amount(buy.toBuy, buy.unit) : '—'}
                        </td>
                      ) : null}
                    </tr>
                    {open === m.id && !disabled ? (
                      <MaterialDetails
                        material={m}
                        columns={columns}
                        onChange={(patch, label) => onChange(m.id, patch, label)}
                        onClose={() => setOpen(null)}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              {trims.map((t, i) => (
                <tr key={`${t.name}-${i}`} className="border-t">
                  <td className="py-1.5 pr-2 pl-2">
                    <span className="block font-medium">{t.name}</span>
                    <span className="text-[11px] text-muted-foreground">
                      Trim on the pattern — its price is set in Markings
                    </span>
                  </td>
                  <td>{amount(t.qty[base], t.unit)}</td>
                  {withCost ? <td>{t.rate === null ? '—' : `${t.rate.toFixed(2)} /m`}</td> : null}
                  {withCost ? (
                    <td className="text-right">{formatMoney(t.cost[base], null)}</td>
                  ) : null}
                  {garments ? (
                    <td className="text-right">
                      {t.qty.every((q, k) => q !== null || !data!.ct.production[k])
                        ? amount(
                            t.qty.reduce<number>(
                              (a, q, k) => a + (q ?? 0) * data!.ct.production[k]!,
                              0,
                            ) *
                              (1 + (data!.ct.wastagePct ?? 0) / 100),
                            t.unit,
                          )
                        : '—'}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {onAdded && !disabled
            ? 'No materials yet. Add them here.'
            : 'No materials yet — add them in Fabric library and Material library, in the sidebar.'}
        </p>
      )}
      <ForgottenMaterials state={state} {...(onAdded && !disabled ? { onAdded } : {})} />
      {layouts ? null : (
        <p className="animate-pulse text-[11px] text-muted-foreground">Measuring the fabric…</p>
      )}
    </div>
  );
}

/** "Preview cost": one garment line by line and the whole order, at once and without AI. */
export function CostPreview({
  state,
  layouts,
  start = false,
}: {
  state: GarmentDesignState;
  layouts: Layouts | null;
  /** Open from the start. */
  start?: boolean;
}) {
  const [open, setOpen] = useState(start);
  const ct = useMemo(
    () => (open && layouts ? costing(state, layouts) : null),
    [open, state, layouts],
  );
  return (
    <section className="flex flex-col gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 self-start"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="preview-cost"
      >
        {open ? <ChevronUpIcon aria-hidden /> : <CalculatorIcon aria-hidden />}
        {open ? 'Hide the cost' : 'Preview cost'}
      </Button>
      {open ? (
        ct ? (
          <CostTable ct={ct} />
        ) : (
          <p className="animate-pulse text-muted-foreground">Working it out…</p>
        )
      ) : null}
    </section>
  );
}

function CostTable({ ct }: { ct: Costing }) {
  const i = Math.max(0, ct.sizes.indexOf(ct.baseSize ?? ''));
  const b = ct.breakdown?.[i] ?? null;
  const money = (n: number | null | undefined) => formatMoney(n, ct.currency);
  const garments = ct.production.reduce((a, n) => a + n, 0);
  const value =
    ct.total !== null && ct.marginPct
      ? ct.production.reduce((a, n, k) => a + n * (ct.breakdown?.[k]?.price ?? 0), 0)
      : null;
  const line = (label: string, n: number, total = false, key = label) => (
    <tr key={key} className={total ? 'border-t font-semibold' : ''}>
      <td className="py-0.5 pr-2">{label}</td>
      <td className="py-0.5 text-right">{money(n)}</td>
    </tr>
  );
  if (!b)
    return (
      <p className="text-muted-foreground" data-testid="cost-empty">
        Nothing to add up yet — enter a price for a material, or a cost per garment.
      </p>
    );
  return (
    <div
      className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3 text-[12px]"
      data-testid="cost-preview"
    >
      <div>
        <h4 className="pb-1 font-semibold">One garment, size {ct.sizes[i]}</h4>
        <table className="w-full">
          <tbody>
            {ct.rows
              .filter((r) => r.cost[i] !== null && r.cost[i] !== undefined)
              .map((r, k) =>
                line(
                  `${r.name} · ${amount(r.qty[i], r.unit)} × ${r.rate?.toFixed(2)}`,
                  r.cost[i]!,
                  false,
                  `m${k}`,
                ),
              )}
            {b.wastage ? line(`Wastage (${ct.wastagePct} %)`, b.wastage) : null}
            {(ct.making ?? []).map((m, k) => line(m.label, m.amount, false, `c${k}`))}
            {b.overhead ? line(`Overhead (${ct.overheadPct} %)`, b.overhead) : null}
            {line('Cost of one garment', b.cost, true)}
            {b.margin ? line(`Margin (${ct.marginPct} %)`, b.margin) : null}
            {b.margin ? line('Selling price of one garment', b.price, true) : null}
          </tbody>
        </table>
      </div>
      {garments ? (
        <div data-testid="cost-order">
          <h4 className="pb-1 font-semibold">The order, {garments} garments</h4>
          <table className="w-full">
            <tbody>
              {ct.sizes.map((s, k) =>
                ct.production[k] ? (
                  <tr key={s}>
                    <td className="py-0.5 pr-2">
                      {s} · {ct.production[k]} × {money(ct.unitCost[k])}
                    </td>
                    <td className="py-0.5 text-right">
                      {money(
                        ct.unitCost[k] === null || ct.unitCost[k] === undefined
                          ? null
                          : ct.unitCost[k] * ct.production[k]!,
                      )}
                    </td>
                  </tr>
                ) : null,
              )}
              <tr className="border-t font-semibold">
                <td className="py-0.5">Production cost</td>
                <td className="py-0.5 text-right" data-testid="cost-total">
                  {money(ct.total)}
                </td>
              </tr>
              {value !== null ? line('Order value, with margin', value, true) : null}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted-foreground">Enter quantities per size to see the whole order.</p>
      )}
      {ct.noRate.length || ct.otherCurrency?.length ? (
        <p className="text-status-needs-review" data-testid="cost-left-out">
          Left out:{' '}
          {[
            ...ct.noRate.map((n) => `${n} (no price or quantity)`),
            ...(ct.otherCurrency ?? []).map((n) => `${n}, another currency`),
          ].join(', ')}
          .
        </p>
      ) : null}
    </div>
  );
}
