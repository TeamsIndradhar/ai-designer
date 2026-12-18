import type {
  BodyMeasurementKey,
  CustomSizeChart,
  PatternAudience,
  SizeSystem,
} from '@ai-designer/garment-model';
import { BodyMeasurementKeys } from '@ai-designer/garment-model';
import { measurementsFor, sizesFor } from '@ai-designer/pattern-model';

/**
 * Size tables (owner request U4, ADR-117): every size of a standard side by side, and a custom
 * chart started from a standard with every value and size name editable. Values are millimetres
 * (as the charts store them); the dialogs show centimetres.
 */
export interface SizeColumn {
  label: string;
  body: Partial<Record<BodyMeasurementKey, number>>;
}

/** Every size of a standard (or a custom chart) with every body measurement. */
export function standardTable(
  audience: PatternAudience,
  system: SizeSystem,
  custom?: CustomSizeChart | null,
): SizeColumn[] {
  return sizesFor(audience, system, custom ?? null).map((label) => ({
    label,
    body: { ...measurementsFor(audience, label, system, custom ?? null) },
  }));
}

/** The measurement rows that have a value in at least one column, in the standard order. */
export function rowsOf(columns: readonly SizeColumn[]): BodyMeasurementKey[] {
  return BodyMeasurementKeys.filter((k) => columns.some((c) => (c.body[k] ?? 0) > 0));
}

export const mmToCm = (mm: number | undefined): string =>
  mm && mm > 0 ? String(Math.round(mm) / 10) : '';

/** A typed centimetre value → millimetres (empty or invalid → undefined). */
export function cmToMm(text: string): number | undefined {
  const v = Number(text.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? Math.round(v * 10) : undefined;
}

/** A new size after the last one: a copy of it with a free name. */
export function addSize(columns: readonly SizeColumn[]): SizeColumn[] {
  const last = columns[columns.length - 1];
  const taken = new Set(columns.map((c) => c.label));
  let n = columns.length + 1;
  while (taken.has(`Size ${n}`)) n++;
  return [...columns, { label: `Size ${n}`, body: { ...(last?.body ?? {}) } }];
}

/** What stops the table from being saved (empty if it can be saved). */
export function tableProblems(name: string, columns: readonly SizeColumn[]): string[] {
  const out: string[] = [];
  if (!name.trim()) out.push('Give the size chart a name.');
  if (!columns.length) out.push('Keep at least one size.');
  const labels = columns.map((c) => c.label.trim());
  if (labels.some((l) => !l)) out.push('Every size needs a name.');
  if (labels.some((l) => l.length > 20)) out.push('Size names can be at most 20 characters.');
  if (new Set(labels).size !== labels.length) out.push('Two sizes have the same name.');
  if (columns.length > 40) out.push('A chart can have at most 40 sizes.');
  return out;
}
