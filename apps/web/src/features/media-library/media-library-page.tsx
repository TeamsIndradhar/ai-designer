'use client';

import type { LibraryItem, LibraryItemKind } from '@ai-designer/contracts';
import { accessoryClass, accessoryClasses, type MaterialType } from '@ai-designer/garment-model';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PencilIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { PageHeader } from '@/components/shell/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/states/states';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { UploadDropzone } from '@/features/assets/upload-dropzone';
import { useOrganization } from '@/features/organizations/organization-provider';
import { queryKeys } from '@/lib/query/keys';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

import { libraryItemsApi, nameFromFile, useLibraryItems, useSaveToLibrary } from './api';
import { MaterialItemDialog, TYPE_LABELS, TYPE_OPTIONS } from './item-dialog';
import { LibraryPicture } from './library-picker';

type Library = 'photos' | 'fabrics' | 'materials' | 'accessories';

const TEXT: Record<
  Library,
  { title: string; description: string; kinds: LibraryItemKind[]; empty: string }
> = {
  photos: {
    title: 'Photo library',
    description:
      'Your garment photos and sketches in one place. Pick from them when you start a design.',
    kinds: ['garment_photo', 'sketch'],
    empty: 'Upload a garment photo or a sketch, or save one when you start a design.',
  },
  fabrics: {
    title: 'Fabric library',
    description: 'Your fabrics with their width, composition and price, ready for every design.',
    kinds: ['fabric'],
    empty: 'Add a fabric here, or save one from a design.',
  },
  materials: {
    title: 'Material library',
    description:
      'Everything a garment needs besides fabric: buttons, zips, labels, thread, trims and more.',
    kinds: ['material'],
    empty: 'Add a material here, or save one from a design.',
  },
  accessories: {
    title: 'Accessory library',
    description:
      'What is put on a garment: lace, buttons, embroidery, patches, beads and more, with picture, supplier and price.',
    kinds: ['accessory'],
    empty: 'Add an accessory here, or save one from Markings in a design.',
  },
};

const KIND_LABEL: Partial<Record<LibraryItemKind, string>> = {
  garment_photo: 'Garment photo',
  sketch: 'Sketch',
};

const asClassed = (i: LibraryItem) => ({
  type: (i.data.type ?? 'other') as MaterialType,
  ...(typeof i.data.accessory === 'string' ? { accessory: i.data.accessory } : {}),
});
/** The accessory class of an entry; labels count as an accessory once they are moved there. */
const classOf = (i: LibraryItem) => {
  const c = asClassed(i);
  return accessoryClass(
    c.accessory
      ? c
      : {
          ...c,
          ...(c.type === 'label'
            ? { accessory: 'label' }
            : c.type === 'trim'
              ? { accessory: 'lace' }
              : {}),
        },
  );
};

/** Photo, fabric, material and accessory libraries (ADR-125, ADR-134): add, find, rename, edit and remove. */
export function MediaLibraryPage({ library }: { library: Library }) {
  const { active, can } = useOrganization();
  const client = useQueryClient();
  const text = TEXT[library];
  const photos = library === 'photos';
  const [kind, setKind] = useState<'all' | LibraryItemKind>('all');
  const [uploadAs, setUploadAs] = useState<'garment_photo' | 'sketch'>('garment_photo');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<LibraryItem | 'new' | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<LibraryItem | null>(null);
  const list = useLibraryItems(kind === 'all' ? text.kinds : [kind], q);
  const accessories = library === 'accessories';
  const items = list.items.filter(
    (i) => type === 'all' || (accessories ? classOf(i)?.id === type : i.data.type === type),
  );
  const classes = accessoryClasses(accessories ? list.items.map(asClassed) : []);
  const save = useSaveToLibrary();
  const canEdit = can('artifact.create');
  const refresh = () =>
    client.invalidateQueries({ queryKey: queryKeys.org(active.id).libraryItems() });
  const rename = useMutation({
    mutationFn: (r: { id: string; name: string }) =>
      libraryItemsApi.update(active.id, r.id, { name: r.name }),
    onSuccess: async () => {
      setRenaming(null);
      await refresh();
    },
  });
  const move = useMutation({
    mutationFn: (i: LibraryItem) =>
      libraryItemsApi.update(active.id, i.id, {
        kind: i.kind === 'sketch' ? 'garment_photo' : 'sketch',
      }),
    onSuccess: refresh,
  });
  const toAccessories = useMutation({
    mutationFn: (i: LibraryItem) =>
      libraryItemsApi.update(active.id, i.id, {
        kind: 'accessory',
        data: { ...i.data, accessory: classOf(i)?.id ?? 'Other' },
      }),
    onSuccess: async (_r, i) => {
      toast.success(`${i.name} is now in the accessory library`);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (i: LibraryItem) => libraryItemsApi.remove(active.id, i.id),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });
  const itemKind = library === 'fabrics' ? 'fabric' : accessories ? 'accessory' : 'material';
  const details = (i: LibraryItem) =>
    photos
      ? KIND_LABEL[i.kind]
      : [
          accessories
            ? classOf(i)?.label
            : library === 'materials'
              ? TYPE_LABELS[String(i.data.type)]
              : i.data.composition,
          i.data.widthCm ? `${String(i.data.widthCm)} cm` : null,
          i.data.size,
          typeof i.data.price === 'number'
            ? `${typeof i.data.currency === 'string' ? i.data.currency : 'INR'} ${i.data.price}`
            : null,
          i.data.supplier,
        ]
          .filter(Boolean)
          .join(' · ');
  return (
    <div className="flex flex-col" data-testid={`library-${library}`}>
      <PageHeader
        title={text.title}
        description={text.description}
        actions={
          !photos && canEdit ? (
            <Button size="sm" onClick={() => setEditing('new')} data-testid="library-add">
              <PlusIcon /> Add {accessories ? 'an' : 'a'} {itemKind}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-5 p-6">
        {photos && canEdit ? (
          <section className="flex flex-col gap-2" aria-label="Upload">
            <div className="flex items-center gap-1.5" role="group" aria-label="Upload as">
              <span className="text-[13px]">Upload as</span>
              {(['garment_photo', 'sketch'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={uploadAs === k}
                  onClick={() => setUploadAs(k)}
                  className={cn('h-8 rounded-md px-3 text-[12px]', choice(uploadAs === k))}
                >
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
            <UploadDropzone
              orgId={active.id}
              assetType="source_image"
              hint="PNG, JPEG or WebP"
              onSettled={(a) => {
                if (a.status === 'ready')
                  save.mutate({
                    kind: uploadAs,
                    name: nameFromFile(a.fileName, KIND_LABEL[uploadAs]!),
                    assetId: a.id,
                  });
              }}
            />
          </section>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <SearchIcon
              className="absolute top-2 left-2.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              className="pl-8"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name"
              aria-label="Search"
            />
          </div>
          {photos ? (
            <SimpleSelect
              aria-label="Show"
              className="w-44"
              value={kind}
              onValueChange={(v) => setKind(v as typeof kind)}
              options={[
                { value: 'all', label: 'Photos and sketches' },
                { value: 'garment_photo', label: 'Garment photos' },
                { value: 'sketch', label: 'Sketches' },
              ]}
            />
          ) : accessories ? (
            <SimpleSelect
              aria-label="Show"
              className="w-52"
              value={type}
              onValueChange={setType}
              options={[
                { value: 'all', label: 'All accessories' },
                ...classes.map((c) => ({ value: c.id, label: c.label })),
              ]}
            />
          ) : library === 'materials' ? (
            <SimpleSelect
              aria-label="Show"
              className="w-44"
              value={type}
              onValueChange={setType}
              options={[{ value: 'all', label: 'All materials' }, ...TYPE_OPTIONS]}
            />
          ) : null}
        </div>
        {list.isPending ? (
          <LoadingState />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : !items.length ? (
          <EmptyState
            title={q || kind !== 'all' || type !== 'all' ? 'Nothing found' : 'Nothing here yet'}
            description={
              q || kind !== 'all' || type !== 'all' ? 'Try another name or filter.' : text.empty
            }
          />
        ) : (
          <ul
            className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3"
            aria-label={text.title}
          >
            {items.map((i) => (
              <li
                key={i.id}
                className="flex flex-col gap-2 rounded-lg border p-2"
                data-testid="library-card"
              >
                <LibraryPicture item={i} />
                {renaming?.id === i.id ? (
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = renaming.name.trim();
                      if (name && name !== i.name) rename.mutate({ id: i.id, name });
                      else setRenaming(null);
                    }}
                  >
                    <Input
                      autoFocus
                      aria-label="New name"
                      value={renaming.name}
                      maxLength={120}
                      onChange={(e) => setRenaming({ id: i.id, name: e.target.value })}
                      onKeyDown={(e) => (e.key === 'Escape' ? setRenaming(null) : undefined)}
                    />
                    <Button size="sm" type="submit" disabled={rename.isPending}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <div className="flex items-start gap-1">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-medium" title={i.name}>
                        {i.name}
                      </span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">
                        {details(i)}
                      </span>
                    </div>
                    {canEdit ? (
                      <>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={photos ? `Rename ${i.name}` : `Edit ${i.name}`}
                          onClick={() =>
                            photos ? setRenaming({ id: i.id, name: i.name }) : setEditing(i)
                          }
                        >
                          <PencilIcon />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove ${i.name}`}
                          onClick={() => setRemoving(i)}
                        >
                          <Trash2Icon />
                        </Button>
                      </>
                    ) : null}
                  </div>
                )}
                {photos && canEdit ? (
                  <button
                    type="button"
                    className="self-start text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                    disabled={move.isPending}
                    onClick={() => move.mutate(i)}
                  >
                    Move to {i.kind === 'sketch' ? 'garment photos' : 'sketches'}
                  </button>
                ) : library === 'materials' &&
                  canEdit &&
                  ['button', 'trim', 'label', 'other'].includes(String(i.data.type)) ? (
                  <button
                    type="button"
                    className="self-start text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                    disabled={toAccessories.isPending}
                    onClick={() => toAccessories.mutate(i)}
                    data-testid="library-to-accessories"
                  >
                    Move to the accessory library
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage ? (
          <Button
            variant="outline"
            size="sm"
            className="self-center"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Load more
          </Button>
        ) : null}
      </div>
      {editing ? (
        <MaterialItemDialog
          kind={itemKind}
          item={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          confirmLabel="Remove"
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing)}
          onClose={() => setRemoving(null)}
        >
          It leaves this library. Designs that already use it are not changed.
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
