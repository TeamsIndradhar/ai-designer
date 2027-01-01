'use client';

import {
  type Material,
  newReferenceId,
  type OrderReference,
  orderReferenceSchema,
  type ReferenceKind,
  ReferenceKinds,
} from '@ai-designer/garment-model';
import { PlusIcon, Trash2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SimpleSelect } from '@/components/ui/select';

import { Pictures } from '../patterns/materials-panel';

import { Commit } from './production-order';

/**
 * References of the production order (ADR-133): photos and words that show what the customer wants.
 * They are never the actual materials; those are chosen later, with the reference beside them.
 */
export const REFERENCE_LABELS: Record<ReferenceKind, string> = {
  garment: 'Garment photo',
  fabric: 'Fabric',
  button: 'Button',
  zip: 'Zip',
  label: 'Label',
  thread: 'Thread',
  interfacing: 'Interfacing',
  trim: 'Lace or trim',
  other: 'Other',
};

const HINTS: Partial<Record<ReferenceKind, string>> = {
  garment: 'Same shape, longer sleeve',
  fabric: 'Soft cotton, like this check',
  button: 'Shell button, about 11 mm',
  zip: 'Metal zip, gold teeth',
  trim: 'Narrow cotton lace',
};

export function OrderReferences({
  references,
  materials,
  onChange,
  disabled,
}: {
  references: readonly OrderReference[];
  materials: readonly Material[];
  onChange: (next: OrderReference[], label: string) => void;
  disabled?: boolean | undefined;
}) {
  const patch = (r: OrderReference, next: Partial<OrderReference>, label: string) =>
    onChange(
      references.map((x) => (x.id === r.id ? orderReferenceSchema.parse({ ...x, ...next }) : x)),
      `reference ${label}`,
    );
  return (
    <div className="flex flex-col gap-2" data-testid="order-references">
      <p className="text-[11px] text-muted-foreground">
        What the customer sent to show what they want. These are references only: they are not
        counted, priced or bought. When you choose the actual material later, its reference is shown
        beside it.
      </p>
      {references.map((r) => {
        const options = materials.filter((m) => m.type === r.kind);
        const chosen = options.find((m) => m.id === r.materialId) ?? null;
        return (
          <div
            key={r.id}
            className="flex flex-col gap-2 rounded-md border p-2"
            data-testid="order-reference"
            data-kind={r.kind}
          >
            <div className="grid grid-cols-[9rem_1fr_auto] items-center gap-2">
              <SimpleSelect
                aria-label="What the reference shows"
                value={r.kind}
                disabled={!!disabled}
                onValueChange={(v) =>
                  patch(r, { kind: v as ReferenceKind, materialId: null }, 'kind')
                }
                options={ReferenceKinds.map((k) => ({ value: k, label: REFERENCE_LABELS[k] }))}
              />
              <Commit
                id={`ref-name-${r.id}`}
                ariaLabel="Name of the reference"
                value={r.name}
                maxLength={120}
                placeholder="Name"
                disabled={disabled}
                onCommit={(v) => patch(r, { name: v.trim() }, 'name')}
                testId="order-reference-name"
              />
              <button
                type="button"
                className="rounded p-1 text-muted-foreground hover:bg-accent disabled:opacity-40"
                aria-label={`Remove the reference ${r.name || REFERENCE_LABELS[r.kind]}`}
                disabled={disabled}
                onClick={() =>
                  onChange(
                    references.filter((x) => x.id !== r.id),
                    'remove a reference',
                  )
                }
                data-testid="order-reference-remove"
              >
                <Trash2Icon className="size-3.5" aria-hidden />
              </button>
            </div>
            <Commit
              id={`ref-note-${r.id}`}
              ariaLabel="What the customer wants"
              value={r.note ?? ''}
              maxLength={500}
              placeholder={HINTS[r.kind] ?? 'What the customer wants'}
              disabled={disabled}
              onCommit={(v) => patch(r, { note: v.trim() || null }, 'note')}
              testId="order-reference-note"
            />
            <div className={disabled ? 'pointer-events-none opacity-60' : undefined}>
              <Pictures
                material={{ assetIds: r.assetIds, type: r.kind === 'fabric' ? 'fabric' : 'other' }}
                onChange={(assetIds, label) => patch(r, { assetIds }, label)}
              />
            </div>
            {r.kind !== 'garment' && options.length ? (
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                Chosen for it
                <span className="w-56">
                  <SimpleSelect
                    aria-label="Actual material chosen for the reference"
                    value={chosen?.id ?? 'none'}
                    disabled={!!disabled}
                    onValueChange={(v) =>
                      patch(r, { materialId: v === 'none' ? null : v }, 'chosen material')
                    }
                    options={[
                      { value: 'none', label: 'Not chosen yet' },
                      ...options.map((m) => ({ value: m.id, label: m.name })),
                    ]}
                  />
                </span>
              </label>
            ) : null}
          </div>
        );
      })}
      {disabled || references.length >= 40 ? null : (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Add a reference">
          {ReferenceKinds.map((k) => (
            <Button
              key={k}
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() =>
                onChange(
                  [...references, orderReferenceSchema.parse({ id: newReferenceId(), kind: k })],
                  `add a reference (${REFERENCE_LABELS[k].toLowerCase()})`,
                )
              }
              data-testid={`order-reference-add-${k}`}
            >
              <PlusIcon className="size-3" aria-hidden /> {REFERENCE_LABELS[k]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
