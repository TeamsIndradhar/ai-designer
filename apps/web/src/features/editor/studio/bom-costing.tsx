'use client';

import {
  amountText,
  type BomBySize,
  bomBySize,
  costing,
  groupMaterials,
  type Layouts,
  MATERIAL_GROUP_TITLES,
  type MaterialBomRow,
  materialsBom,
  neededMaterials,
  patternBomRows,
  productionBom,
  verifiedName,
} from '@ai-designer/design-ai';
import {
  DEFAULT_CURRENCY,
  DEFAULT_VERIFIED_NAME,
  type GarmentDesignState,
  type PatternSpec,
  type VerifiedBom,
} from '@ai-designer/garment-model';
import { CalculatorIcon, ClipboardListIcon, ShoppingCartIcon } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { MaterialThumb } from '../patterns/materials-panel';

import { CostPreview, formatMoney } from './cost-lines';
import { EditDetails, ForgottenMaterials, MaterialDetails, TABLE_HEAD } from './material-details';
import { useOrderDraft } from './order-draft';
import { Commit } from './production-order';

/**
 * BoM and costing (ADR-131): every material of the garment in one place, with what the system worked
 * out from the patterns next to what a person verified. The verified amount never touches the patterns
 * or the measurements; the order, the costing and the tech pack use it instead of the system's.
 */
export function BomCostingDialog({
  onClose,
  onNext,
}: {
  onClose: () => void;
  onNext: (v: 'order' | 'costing' | 'purchase') => void;
}) {
  const d = useOrderDraft();
  const bySize = useBomBySize(d.draft, d.spec, d.layouts);
  const [everySize, setEverySize] = useState(false);
  // The material whose details are open, or the row a material is being added for (ADR-133).
  const [open, setOpen] = useState<string | null>(null);
  const data = useMemo(() => {
    if (!d.layouts || !bySize) return null;
    const missing = neededMaterials(d.draft).flatMap((n) => (n.found ? [] : [n.key]));
    const bom = materialsBom(d.draft, d.layouts, missing);
    const rows = groupMaterials([...bom.rows, ...patternBomRows(d.draft, bySize)]);
    const unverified: GarmentDesignState = {
      ...d.draft,
      materialChoice: { ...d.draft.materialChoice!, bom: null },
    };
    return {
      sizes: bom.sizes,
      rows,
      order: productionBom(d.draft, { sizes: bom.sizes, rows }),
      cost: costing(d.draft, d.layouts),
      system: costing(unverified, d.layouts),
    };
  }, [d.draft, d.layouts, bySize]);
  if (!d.spec) return null;

  const bom: VerifiedBom = d.value.bom ?? { rows: {} };
  const setBom = (patch: Partial<VerifiedBom>) =>
    d.setValue((v) => ({ ...v, bom: { ...(v.bom ?? { rows: {} }), ...patch } }));
  /** An empty amount goes back to the system's. */
  const setRow = (key: string, size: string | null, amount: number | null, note?: string | null) =>
    d.setValue((v) => {
      const now = v.bom ?? { rows: {} };
      const row = now.rows[key] ?? { perSize: {} };
      const perSize = { ...row.perSize };
      if (size !== null) {
        if (amount === null) delete perSize[size];
        else perSize[size] = amount;
      }
      const nextNote = note === undefined ? row.note : note;
      const rows = { ...now.rows };
      if (Object.keys(perSize).length || nextNote)
        rows[key] = { perSize, ...(nextNote ? { note: nextNote } : {}) };
      else delete rows[key];
      return { ...v, bom: { ...now, rows } };
    });

  const base = d.spec.size;
  const at = Math.max(0, data?.sizes.indexOf(base) ?? 0);
  const others = (data?.sizes ?? []).filter((s) => s !== base);
  const currency = data?.cost.currency ?? DEFAULT_CURRENCY;
  const garments = data?.order.garments ?? 0;
  const columns = garments ? 7 : 6;
  const checked = data?.rows.filter((r) => r.verified).length ?? 0;
  const go = (next: 'order' | 'costing' | 'purchase') => {
    d.save('BoM and costing');
    onNext(next);
  };

  const quantity = (r: MaterialBomRow, size: string, index: number) => (
    <span className="flex items-center gap-1">
      <Commit
        id={`bom-${r.key}-${size}`}
        ariaLabel={`${verifiedName(d.draft)}: ${r.name} for one garment, size ${size}`}
        value={
          bom.rows[r.key!]?.perSize[size] === undefined
            ? ''
            : String(bom.rows[r.key!]!.perSize[size])
        }
        inputMode="decimal"
        // What applies while the field is empty: from the amount entered for another size, or the system's.
        placeholder={(r.perSize[index] ?? '').replace(/[^\d.]/g, '') || '—'}
        onCommit={(v) => {
          const n = Number(v.replace(',', '.'));
          if (!v.trim()) setRow(r.key!, size, null);
          else if (Number.isFinite(n) && n >= 0 && n <= 100_000) setRow(r.key!, size, n);
          else return false;
          return true;
        }}
        testId={`bom-verified-${r.key}${size === base ? '' : `-${size}`}`}
      />
      {r.unit === 'm' ? 'm' : r.unit === 'pair' ? 'pair' : 'pc'}
    </span>
  );

  let group: string | null = null;
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[92vh] flex-col sm:max-w-5xl"
        data-testid="bom-costing-dialog"
      >
        <DialogHeader>
          <DialogTitle>BoM and costing</DialogTitle>
          <DialogDescription>
            Bill of materials (BoM) for one garment in size {base}. Where the system’s quantity is
            not right, enter the verified one. The patterns and measurements stay as they are; the
            order, the costing and the tech pack use the verified quantity.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="bom-order">
              {garments
                ? `Production order: ${data!.sizes
                    .filter((s) => d.value.production[s])
                    .map((s) => `${s} × ${d.value.production[s]}`)
                    .join(', ')} · ${garments} garments`
                : 'No production quantities yet.'}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto h-7 text-xs"
              onClick={() => go('order')}
              data-testid="bom-to-order"
            >
              <ClipboardListIcon aria-hidden /> Production order
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => go('costing')}
              data-testid="bom-to-costing"
            >
              <CalculatorIcon aria-hidden /> Product costing
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => go('purchase')}
              data-testid="bom-to-purchase"
            >
              <ShoppingCartIcon aria-hidden /> Purchase order
            </Button>
          </div>

          {!data ? (
            <p className="animate-pulse text-muted-foreground">Working out the quantities…</p>
          ) : !data.rows.length ? (
            <p className="text-muted-foreground">No materials yet. Add them below.</p>
          ) : (
            <div className="shrink-0 overflow-x-auto">
              <table className="w-full min-w-[52rem]" data-testid="bom-table">
                <thead>
                  <tr className={TABLE_HEAD} data-testid="bom-head">
                    <th className="min-w-52">Material</th>
                    <th className="w-32 text-right">System generated</th>
                    <th className="w-40">
                      <Commit
                        id="bom-column-name"
                        ariaLabel="Name of the verified column"
                        value={bom.columnName ?? DEFAULT_VERIFIED_NAME}
                        maxLength={40}
                        onCommit={(v) => setBom({ columnName: v.trim() || null })}
                        testId="bom-column-name"
                        className="h-7 border-primary-foreground/50 bg-primary-foreground/10 px-2 font-semibold text-primary-foreground hover:border-primary-foreground focus-visible:outline-primary-foreground"
                      />
                    </th>
                    <th className="w-36">Quality / remark</th>
                    <th className="w-32">Price ({currency})</th>
                    <th className="w-24 text-right">Cost</th>
                    {garments ? <th className="w-28 text-right">Buy for {garments}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => {
                    const heading = r.type === group ? null : MATERIAL_GROUP_TITLES[r.type];
                    group = r.type;
                    const cost = data.cost.rows.find((c) => c.key && c.key === r.key);
                    const material = d.draft.materials?.find((m) => m.id === r.materialId) ?? null;
                    const buy = data.order.rows[i];
                    const foreign =
                      !!material?.currency &&
                      material.currency !== currency &&
                      material.price !== null;
                    return (
                      <Fragment key={r.key ?? `${r.name}-${i}`}>
                        {heading ? (
                          <tr>
                            <th
                              colSpan={columns}
                              className="bg-muted px-2 py-1 text-left text-[11px] font-semibold"
                            >
                              {heading}
                            </th>
                          </tr>
                        ) : null}
                        <tr
                          className="border-t align-top"
                          data-testid={`bom-row-${r.key ?? r.name}`}
                        >
                          <td className="px-2 py-1.5">
                            <span className="flex items-start gap-1.5">
                              {material ? <MaterialThumb material={material} size={24} /> : null}
                              <span className="min-w-0">
                                <span className="block font-medium">{r.name}</span>
                                <span className="text-[11px] text-muted-foreground">
                                  {r.status === 'to_be_specified'
                                    ? 'To be chosen'
                                    : [r.placement, r.supplier].filter(Boolean).join(' · ')}
                                </span>
                              </span>
                              {material ? (
                                <EditDetails
                                  name={material.name}
                                  open={open === r.key}
                                  onClick={() => setOpen(open === r.key ? null : r.key!)}
                                  testId={`bom-edit-${r.key}`}
                                />
                              ) : null}
                            </span>
                          </td>
                          <td
                            className="px-2 py-3 text-right tabular-nums"
                            data-testid={`bom-system-${r.key ?? r.name}`}
                          >
                            {r.system ? (
                              amountText(r.system[at], r.unit ?? 'pc')
                            ) : (
                              <span className="text-muted-foreground">in the fabric</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">{r.key ? quantity(r, base, at) : null}</td>
                          <td className="px-2 py-1.5">
                            {r.key ? (
                              <Commit
                                id={`bom-note-${r.key}`}
                                ariaLabel={`Quality or remark for ${r.name}`}
                                value={bom.rows[r.key]?.note ?? ''}
                                maxLength={200}
                                onCommit={(v) => setRow(r.key!, null, null, v.trim() || null)}
                                testId={`bom-note-${r.key}`}
                              />
                            ) : null}
                          </td>
                          <td className="px-2 py-1.5">
                            {material ? (
                              <>
                                <span className="flex items-center gap-1">
                                  <Commit
                                    id={`bom-price-${material.id}`}
                                    ariaLabel={`Price of ${r.name}`}
                                    value={
                                      foreign || material.price === null
                                        ? ''
                                        : String(material.price)
                                    }
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    onCommit={(v) => {
                                      const n = Number(v.replace(',', '.'));
                                      if (!v.trim()) d.changeMaterial(material.id, { price: null });
                                      else if (Number.isFinite(n) && n >= 0 && n <= 1_000_000)
                                        d.changeMaterial(material.id, { price: n, currency });
                                      else return false;
                                      return true;
                                    }}
                                    testId={`bom-price-${material.id}`}
                                  />
                                  /{r.unit}
                                </span>
                                {foreign ? (
                                  <span className="text-[10px] text-status-needs-review">
                                    {material.currency} {material.price!.toFixed(2)}, not counted
                                  </span>
                                ) : null}
                              </>
                            ) : cost && cost.rate !== null ? (
                              <span className="block py-1">
                                {cost.rate.toFixed(2)} /{cost.unit}
                              </span>
                            ) : (
                              <span className="block py-1 text-muted-foreground">—</span>
                            )}
                          </td>
                          <td
                            className="px-2 py-3 text-right tabular-nums"
                            data-testid={`bom-cost-${r.key ?? r.name}`}
                          >
                            {formatMoney(cost?.cost[at], null)}
                          </td>
                          {garments ? (
                            <td
                              className="px-2 py-3 text-right tabular-nums"
                              data-testid={`bom-buy-${r.key ?? r.name}`}
                            >
                              {buy && buy.toBuy !== null ? amountText(buy.toBuy, buy.unit) : '—'}
                            </td>
                          ) : null}
                        </tr>
                        {material && open === r.key ? (
                          <MaterialDetails
                            material={material}
                            columns={columns}
                            quantity={false}
                            onChange={(patch) => d.changeMaterial(material.id, patch)}
                            onClose={() => setOpen(null)}
                          />
                        ) : null}
                        {everySize && r.key
                          ? others.map((s) => {
                              const k = data.sizes.indexOf(s);
                              return (
                                <tr key={s} className="align-top text-muted-foreground">
                                  <td className="py-1 pr-2 pl-9">Size {s}</td>
                                  <td className="px-2 py-2 text-right tabular-nums">
                                    {amountText(r.system?.[k], r.unit ?? 'pc')}
                                  </td>
                                  <td className="px-2 py-1">{quantity(r, s, k)}</td>
                                  <td />
                                  <td />
                                  <td className="px-2 py-2 text-right tabular-nums">
                                    {formatMoney(cost?.cost[k], null)}
                                  </td>
                                  {garments ? <td /> : null}
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <ForgottenMaterials state={d.draft} onAdded={d.materialAdded} />

          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            {others.length ? (
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={everySize}
                  onChange={(e) => setEverySize(e.target.checked)}
                  data-testid="bom-every-size"
                />
                Show every size. A size left empty follows size {base} in proportion.
              </label>
            ) : null}
            <label className="ml-auto flex items-center gap-2">
              Verified by
              <span className="w-44">
                <Commit
                  id="bom-verified-by"
                  value={bom.verifiedBy ?? ''}
                  maxLength={80}
                  placeholder="Name"
                  onCommit={(v) => setBom({ verifiedBy: v.trim() || null })}
                  testId="bom-verified-by"
                />
              </span>
            </label>
          </div>

          {data && checked ? (
            <p className="rounded-md border bg-muted/30 p-2" data-testid="bom-difference">
              {checked} {checked === 1 ? 'quantity' : 'quantities'} verified.
              {data.cost.unitCost[at] === null ? (
                ' Enter prices to see what that changes in the cost.'
              ) : (
                <>
                  {' '}
                  One garment in {base}: {formatMoney(data.system.unitCost[at], currency)} by the
                  system, <strong>{formatMoney(data.cost.unitCost[at], currency)}</strong> as
                  verified.
                </>
              )}
              {data.cost.total !== null && data.system.total !== null
                ? ` The order: ${formatMoney(data.system.total, currency)}, now `
                : ''}
              {data.cost.total !== null && data.system.total !== null ? (
                <strong>{formatMoney(data.cost.total, currency)}</strong>
              ) : null}
            </p>
          ) : null}
          <CostPreview state={d.draft} layouts={d.layouts} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              d.save('BoM and costing');
              onClose();
            }}
            data-testid="bom-costing-save"
          >
            Save the BoM and costing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the pattern itself asks for (trims, elastic, hooks…) in the sizes that count. */
export function useBomBySize(
  state: GarmentDesignState,
  spec: PatternSpec | null,
  layouts: Layouts | null,
): BomBySize | null {
  const { patternPieces, patternSpec, trims } = state;
  const sizes = layouts?.sizes.join('|') ?? null;
  const [bom, setBom] = useState<BomBySize | null>(null);
  useEffect(() => {
    if (!spec || sizes === null) return;
    // After the window is drawn: every size is graded.
    const t = setTimeout(
      () =>
        setBom(
          bomBySize(state, {
            system: spec.sizeSystem,
            ...(spec.sizeSystem === 'custom' && spec.customChart
              ? { customChart: spec.customChart }
              : {}),
            baseSize: spec.size,
            sizes: sizes.split('|'),
          }) ?? { sizes: [], baseSize: spec.size, rows: [], notes: [] },
        ),
      30,
    );
    return () => clearTimeout(t);
    // Only what the pattern asks for: amounts, prices and quantities do not change it.
  }, [patternPieces, patternSpec, trims, sizes]);
  return bom;
}
