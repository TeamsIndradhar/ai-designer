'use client';

import type { LibraryItem, LibraryItemKind } from '@ai-designer/contracts';
import {
  ACCESSORY_CLASSES,
  DEFAULT_CURRENCY,
  MaterialTypes,
  ownAccessoryClass,
} from '@ai-designer/garment-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { UploadDropzone } from '@/features/assets/upload-dropzone';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';

import { libraryItemsApi, nameFromFile } from './api';
import { LibraryPicture } from './library-picker';

export const TYPE_LABELS: Record<string, string> = {
  button: 'Buttons',
  zip: 'Zip',
  label: 'Label',
  thread: 'Thread',
  interfacing: 'Interfacing',
  trim: 'Trim',
  other: 'Other',
};
export const TYPE_OPTIONS = MaterialTypes.filter((t) => t !== 'fabric').map((t) => ({
  value: t as string,
  label: TYPE_LABELS[t] ?? t,
}));

const OWN = '__own';
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Adds or edits a fabric, a material or an accessory: picture, name and the details the costing needs. */
export function MaterialItemDialog({
  kind,
  item,
  onClose,
}: {
  kind: Extract<LibraryItemKind, 'fabric' | 'material' | 'accessory'>;
  /** Null: a new one. */
  item: LibraryItem | null;
  onClose: () => void;
}) {
  const { active } = useOrganization();
  const client = useQueryClient();
  const d = item?.data ?? {};
  const [name, setName] = useState(item?.name ?? '');
  const [type, setType] = useState(text(d.type) || 'button');
  // An accessory has a class: a built-in one, or a name of its own (ADR-134).
  const accessory = kind === 'accessory';
  const saved = text(d.accessory);
  const builtIn = ACCESSORY_CLASSES.some((c) => c.id === saved);
  const [cls, setCls] = useState(saved && !builtIn ? OWN : saved || 'lace');
  const [own, setOwn] = useState(builtIn ? '' : saved);
  const [perMetre, setPerMetre] = useState(d.type === 'trim');
  const chosen =
    cls === OWN ? ownAccessoryClass(own, perMetre) : ACCESSORY_CLASSES.find((c) => c.id === cls)!;
  const [assetId, setAssetId] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [f, setF] = useState({
    colorName: text(d.colorName),
    composition: text(d.composition),
    widthCm: text(d.widthCm),
    size: text(d.size),
    supplier: text(d.supplier),
    article: text(d.article),
    price: text(d.price),
    currency: text(d.currency) || DEFAULT_CURRENCY,
    note: text(d.note),
  });
  const number = (s: string) => {
    const n = Number(s.replace(',', '.'));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const save = useMutation({
    mutationFn: () => {
      const data = {
        ...d,
        type: kind === 'fabric' ? 'fabric' : accessory ? chosen.type : type,
        ...(accessory ? { accessory: chosen.id } : {}),
        colorName: f.colorName.trim() || null,
        composition: f.composition.trim() || null,
        widthCm: number(f.widthCm),
        size: f.size.trim() || null,
        supplier: f.supplier.trim() || null,
        article: f.article.trim() || null,
        price: number(f.price),
        currency: f.currency.trim().toUpperCase() || DEFAULT_CURRENCY,
        note: f.note.trim() || null,
      };
      const pictures = Array.isArray(d.assetIds) ? (d.assetIds as string[]) : [];
      return item
        ? libraryItemsApi.update(active.id, item.id, {
            name: name.trim(),
            ...(assetId ? { assetId } : {}),
            data: assetId
              ? { ...data, assetIds: [assetId, ...pictures.filter((x) => x !== item.assetId)] }
              : data,
          })
        : libraryItemsApi.create(active.id, {
            kind,
            name: name.trim(),
            ...(assetId ? { assetId } : {}),
            data: { ...data, assetIds: assetId ? [assetId] : [] },
          });
    },
    meta: { silent: true },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.org(active.id).libraryItems() });
      onClose();
    },
  });
  const field = (key: keyof typeof f, label: string, placeholder: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`lib-${key}`}>{label}</Label>
      <Input
        id={`lib-${key}`}
        value={f[key]}
        placeholder={placeholder}
        maxLength={key === 'currency' ? 3 : key === 'note' ? 300 : key === 'size' ? 40 : 120}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
    </div>
  );
  const what = kind;
  const metre = accessory ? chosen.type === 'trim' : kind === 'fabric' || type === 'trim';
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {item ? `Edit ${item.name}` : `Add ${accessory ? 'an' : 'a'} ${what}`}
          </DialogTitle>
          <DialogDescription>
            {item
              ? 'Designs that already use it keep the details they were made with.'
              : `Saved in your ${what} library, ready for every design.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {item && !replacing ? (
            <div className="flex items-end gap-3">
              <LibraryPicture
                item={item}
                className="size-24 rounded-md border bg-white object-contain"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => setReplacing(true)}
                data-testid="library-item-picture"
              >
                {item.assetId ? 'Change the picture' : 'Add a picture'}
              </Button>
            </div>
          ) : (
            <UploadDropzone
              orgId={active.id}
              assetType={kind === 'fabric' ? 'fabric_image' : 'source_image'}
              hint="One picture (optional) · PNG, JPEG or WebP"
              disabled={!!assetId}
              onSettled={(a) => {
                if (a.status !== 'ready') return;
                setAssetId(a.id);
                setName((n) => n || nameFromFile(a.fileName, ''));
              }}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="lib-name">Name</Label>
              <Input
                id="lib-name"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            {kind === 'material' ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor="lib-type">Type</Label>
                <SimpleSelect
                  id="lib-type"
                  value={type}
                  onValueChange={setType}
                  options={TYPE_OPTIONS}
                />
              </div>
            ) : accessory ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor="lib-class">Kind</Label>
                <SimpleSelect
                  id="lib-class"
                  value={cls}
                  onValueChange={setCls}
                  options={[
                    ...ACCESSORY_CLASSES.map((c) => ({ value: c.id, label: c.label })),
                    { value: OWN, label: 'Your own kind…' },
                  ]}
                />
              </div>
            ) : (
              field('composition', 'Composition', '100% cotton')
            )}
            {accessory && cls === OWN ? (
              <>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="lib-own">Name of the kind</Label>
                  <Input
                    id="lib-own"
                    value={own}
                    maxLength={40}
                    placeholder="Tassels"
                    onChange={(e) => setOwn(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="lib-per">Bought per</Label>
                  <SimpleSelect
                    id="lib-per"
                    value={perMetre ? 'm' : 'pc'}
                    onValueChange={(v) => setPerMetre(v === 'm')}
                    options={[
                      { value: 'pc', label: 'Piece' },
                      { value: 'm', label: 'Metre' },
                    ]}
                  />
                </div>
              </>
            ) : null}
            {kind === 'fabric'
              ? field('widthCm', 'Width (cm)', '145')
              : field('size', metre ? 'Width' : 'Size', metre ? '30 mm' : '11 mm, 4 holes')}
            {field('colorName', 'Colour', 'Ivory')}
            {field('supplier', 'Supplier', '')}
            {field('article', 'Article no.', '')}
            {field('price', metre ? 'Price / m' : 'Price / piece', '0.00')}
            {field('currency', 'Currency', DEFAULT_CURRENCY)}
          </div>
          {field('note', 'Note', 'Anything to remember')}
          {save.error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {save.error.message}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!name.trim() || save.isPending || (accessory && cls === OWN && !own.trim())}
            onClick={() => save.mutate()}
            data-testid="library-item-save"
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
