'use client';

import { neededMaterials } from '@ai-designer/design-ai';
import {
  type GarmentDesignState,
  type Material,
  type MaterialType,
  MaterialTypes,
} from '@ai-designer/garment-model';
import { ChevronUpIcon, PencilIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { MATERIAL_LABELS, MaterialFields, NewMaterialCard } from '../patterns/materials-panel';
import { ReferencesFor } from '../patterns/reference-strip';

/** The heading row of the material tables (ADR-133): solid, every heading over its own column. */
export const TABLE_HEAD =
  'bg-primary text-left align-middle text-[11px] text-primary-foreground [&>th]:px-2 [&>th]:py-1.5 [&>th]:font-semibold [&>th:first-child]:rounded-l [&>th:last-child]:rounded-r';

export function EditDetails({
  name,
  open,
  onClick,
  testId,
}: {
  name: string;
  open: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      className="ml-auto shrink-0 rounded p-1 text-primary hover:bg-accent"
      aria-expanded={open}
      aria-label={`${open ? 'Close' : 'Edit'} the details of ${name}`}
      title={open ? 'Close the details' : 'Edit supplier, article no. and every other detail'}
      onClick={onClick}
      data-testid={testId}
    >
      {open ? (
        <ChevronUpIcon className="size-3.5" aria-hidden />
      ) : (
        <PencilIcon className="size-3.5" aria-hidden />
      )}
    </button>
  );
}

/** Every detail of a material, under its row. The same fields as in the sidebar's libraries. */
export function MaterialDetails({
  material,
  columns,
  onChange,
  onClose,
  quantity = true,
}: {
  material: Material;
  columns: number;
  onChange: (patch: Partial<Material>, label: string) => void;
  onClose: () => void;
  quantity?: boolean;
}) {
  return (
    <tr data-testid="material-details">
      <td colSpan={columns} className="p-0 pb-2">
        <div className="flex max-w-xl flex-col gap-1.5 rounded-md border border-primary/50 p-2">
          <ReferencesFor types={[material.type]} />
          <MaterialFields material={material} onChange={onChange} quantity={quantity} />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] text-muted-foreground">
              The same material as in the {material.type === 'fabric' ? 'Fabric' : 'Material'}{' '}
              library of this design. Saved with this window.
            </span>
            <Button size="sm" className="h-7 text-xs" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </td>
    </tr>
  );
}

/**
 * What the garment needs and does not have yet, each with a button to add it, and any other
 * material (ADR-133). Without `onAdded` it only says what is missing.
 */
export function ForgottenMaterials({
  state,
  onAdded,
}: {
  state: GarmentDesignState;
  onAdded?: (id: string) => void;
}) {
  const [adding, setAdding] = useState<{ type: MaterialType; name?: string } | null>(null);
  const missing = neededMaterials(state).filter((n) => !n.found);
  if (!onAdded)
    return missing.length ? (
      <p className="text-[11px] text-status-needs-review">
        Not chosen yet, so not in the cost: {missing.map((m) => m.label.toLowerCase()).join(', ')}.
      </p>
    ) : null;
  return (
    <div className="flex flex-col gap-2" data-testid="forgotten-materials">
      {missing.length ? (
        <ul
          className="flex flex-col gap-1 rounded-md border border-status-needs-review/60 bg-status-needs-review/5 p-2"
          aria-label="Still to be added"
        >
          <li className="text-[11px] font-medium">Not added yet, so not in the cost</li>
          {missing.map((m) => (
            <li key={m.key} className="flex items-center gap-2">
              <TriangleAlertIcon
                className="size-3.5 shrink-0 text-status-needs-review"
                aria-hidden
              />
              <span className="flex-1">{m.label}</span>
              <Button
                size="sm"
                className="h-6 gap-1 px-2 text-[11px]"
                aria-label={`Add ${m.label.toLowerCase()}`}
                onClick={() => setAdding({ type: m.type, name: m.label })}
                data-testid={`forgotten-add-${m.key}`}
              >
                <PlusIcon className="size-3" aria-hidden /> Add
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <div className="max-w-xl">
          <NewMaterialCard
            key={`${adding.type}-${adding.name ?? ''}`}
            type={adding.type}
            {...(adding.name ? { name: adding.name } : {})}
            onDone={(id) => {
              setAdding(null);
              if (id) onAdded(id);
            }}
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Add a material">
          <span className="mr-1 text-[11px] text-muted-foreground">Add another</span>
          {MaterialTypes.map((t) => (
            <Button
              key={t}
              size="sm"
              variant="outline"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => setAdding({ type: t })}
              data-testid={`forgotten-type-${t}`}
            >
              <PlusIcon className="size-3" aria-hidden /> {MATERIAL_LABELS[t]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
