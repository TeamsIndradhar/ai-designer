'use client';

import { type Material, type MaterialType, MaterialTypes } from '@ai-designer/garment-model';
import { ChevronUpIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

import {
  libraryOf,
  MATERIAL_LABELS,
  MaterialFields,
  NewMaterialCard,
} from '../patterns/materials-panel';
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
}: {
  material: Material;
  columns: number;
  onChange: (patch: Partial<Material>, label: string) => void;
  onClose: () => void;
}) {
  return (
    <tr data-testid="material-details">
      <td colSpan={columns} className="p-0 pb-2">
        <div className="flex max-w-xl flex-col gap-1.5 rounded-md border border-primary/50 p-2">
          <ReferencesFor types={[material.type]} />
          <MaterialFields material={material} onChange={onChange} chooseParts />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[11px] text-muted-foreground">
              The same material as in the {libraryOf(material)} of this design. Saved with this
              window.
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

/** “Add another”: a button for each kind of material (ADR-133). */
export function AddMaterials({ onAdded }: { onAdded: (id: string) => void }) {
  const [adding, setAdding] = useState<MaterialType | null>(null);
  return (
    <div className="flex flex-col gap-2" data-testid="add-materials">
      {adding ? (
        <div className="max-w-xl">
          <NewMaterialCard
            key={adding}
            type={adding}
            chooseParts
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
              onClick={() => setAdding(t)}
              data-testid={`add-material-${t}`}
            >
              <PlusIcon className="size-3" aria-hidden /> {MATERIAL_LABELS[t]}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
