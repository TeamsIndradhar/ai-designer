'use client';

import type { LibraryItem, LibraryItemKind } from '@ai-designer/contracts';
import { DEFAULT_CURRENCY, MaterialTypes } from '@ai-designer/garment-model';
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

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

/** Adds or edits a fabric or a material: picture, name and the details the costing needs. */
export function MaterialItemDialog({
  kind,
  item,
  onClose,
}: {
  kind: Extract<LibraryItemKind, 'fabric' | 'material'>;
  /** Null: a new one. */
  item: LibraryItem | null;
  onClose: () => void;
}) {
  const { active } = useOrganization();
  const client = useQueryClient();
  const d = item?.data ?? {};
  const [name, setName] = useState(item?.name ?? '');
  const [type, setType] = useState(text(d.type) || 'button');
  const [assetId, setAssetId] = useState<string | null>(null);
  const [f, setF] = useState({
    colorName: text(d.colorName),
    composition: text(d.composition),
    widthCm: text(d.widthCm),
    size: text(d.size),
    supplier: text(d.supplier),
    article: text(d.article),
    price: text(d.price),
    currency: text(d.currency) || DEFAULT_CURRENCY,
  });
  const number = (s: string) => {
    const n = Number(s.replace(',', '.'));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const save = useMutation({
    mutationFn: () => {
      const data = {
        ...d,
        type: kind === 'fabric' ? 'fabric' : type,
        colorName: f.colorName.trim() || null,
        composition: f.composition.trim() || null,
        widthCm: number(f.widthCm),
        size: f.size.trim() || null,
        supplier: f.supplier.trim() || null,
        article: f.article.trim() || null,
        price: number(f.price),
        currency: f.currency.trim().toUpperCase() || DEFAULT_CURRENCY,
      };
      return item
        ? libraryItemsApi.update(active.id, item.id, { name: name.trim(), data })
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
        maxLength={key === 'currency' ? 3 : 120}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
    </div>
  );
  const what = kind === 'fabric' ? 'fabric' : 'material';
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : `Add a ${what}`}</DialogTitle>
          <DialogDescription>
            {item
              ? 'Designs that already use it keep the details they were made with.'
              : `Saved in your ${what} library, ready for every design.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {item ? (
            <LibraryPicture
              item={item}
              className="size-24 rounded-md border bg-white object-contain"
            />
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
            ) : (
              field('composition', 'Composition', '100% cotton')
            )}
            {kind === 'fabric'
              ? field('widthCm', 'Width (cm)', '145')
              : field('size', 'Size', '11 mm, 4 holes')}
            {field('colorName', 'Colour', 'Ivory')}
            {field('supplier', 'Supplier', '')}
            {field('article', 'Article no.', '')}
            {field(
              'price',
              kind === 'fabric' || type === 'trim' ? 'Price / m' : 'Price / piece',
              '0.00',
            )}
            {field('currency', 'Currency', DEFAULT_CURRENCY)}
          </div>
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
            disabled={!name.trim() || save.isPending}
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
