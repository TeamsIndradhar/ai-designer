'use client';

import {
  updateOrganizationRequestSchema,
  type UpdateOrganizationRequest,
} from '@ai-designer/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';

import { FormField } from '@/components/forms/form-field';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { assetContentUrl } from '@/features/assets/api';
import { useUpload } from '@/features/assets/use-upload';
import { useSession } from '@/features/auth/session-provider';
import { queryKeys } from '@/lib/query/keys';

import { orgsApi } from './api';
import { useOrganization } from './organization-provider';

function RenameForm() {
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const form = useForm<
    UpdateOrganizationRequest,
    unknown,
    z.output<typeof updateOrganizationRequestSchema>
  >({
    resolver: zodResolver(updateOrganizationRequestSchema),
    values: { name: active.name },
  });
  const rename = useMutation({
    mutationFn: (name: string) => orgsApi.rename(active.id, name),
    onSuccess: async () => {
      toast.success('Organization renamed');
      await queryClient.invalidateQueries({ queryKey: queryKeys.myOrgs() });
    },
  });
  return (
    <form
      noValidate
      className="flex max-w-md flex-col gap-3"
      onSubmit={form.handleSubmit((v) => rename.mutate(v.name ?? active.name))}
    >
      <FormField label="Organization name" error={form.formState.errors.name?.message}>
        <Input {...form.register('name')} />
      </FormField>
      <p className="text-xs text-muted-foreground">
        ID {active.displayId} · slug {active.slug}
      </p>
      <Button
        type="submit"
        size="sm"
        className="w-fit"
        disabled={rename.isPending || !form.formState.isDirty}
      >
        Save
      </Button>
    </form>
  );
}

/** Company logo (owner request S6): shown at the top of the tech pack's first page. */
function LogoForm() {
  const { active } = useOrganization();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (id: string | null) => orgsApi.setLogo(active.id, id),
    onSuccess: async (_, id) => {
      toast.success(id ? 'Logo saved' : 'Logo removed');
      await queryClient.invalidateQueries({ queryKey: queryKeys.myOrgs() });
    },
  });
  const { items, upload } = useUpload(active.id, {
    assetType: 'artwork',
    onSettled: (asset) => {
      if (asset.status === 'ready') save.mutate(asset.id);
    },
  });
  const uploading = items.some((i) => !['ready', 'rejected', 'failed'].includes(i.phase));
  const failed = items.find((i) => i.phase === 'rejected' || i.phase === 'failed');
  return (
    <section className="flex max-w-md flex-col gap-2" data-testid="org-logo">
      <div>
        <h2 className="text-sm font-semibold">Company logo</h2>
        <p className="text-[13px] text-muted-foreground">
          Printed with the organization name at the top of the tech pack.
        </p>
      </div>
      <div className="flex items-center gap-3">
        {active.logoAssetId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={assetContentUrl(active.id, active.logoAssetId, 'preview_1024')}
            alt={`${active.name} logo`}
            className="h-14 max-w-40 rounded border bg-white object-contain p-1"
            data-testid="org-logo-image"
          />
        ) : (
          <div className="flex h-14 w-28 items-center justify-center rounded border border-dashed text-[11px] text-muted-foreground">
            No logo
          </div>
        )}
        <label className="cursor-pointer rounded-md border px-2.5 py-1 text-[12px] hover:bg-accent">
          {uploading || save.isPending ? 'Uploading…' : active.logoAssetId ? 'Replace' : 'Upload'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Logo image"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload([f]);
              e.target.value = '';
            }}
            data-testid="org-logo-input"
          />
        </label>
        {active.logoAssetId ? (
          <Button size="sm" variant="ghost" onClick={() => save.mutate(null)}>
            Remove
          </Button>
        ) : null}
      </div>
      {failed ? <p className="text-[12px] text-destructive">{failed.error}</p> : null}
    </section>
  );
}

function TransferOwnership() {
  const { active } = useOrganization();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const members = useQuery({
    queryKey: queryKeys.org(active.id).members(),
    queryFn: ({ signal }) => orgsApi.members(active.id, signal),
  });
  const candidates = (members.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.userId !== user?.id,
  );
  const transfer = useMutation({
    mutationFn: () =>
      orgsApi.transferOwnership(active.id, {
        toMembershipId: target,
        confirmOrganizationName: confirmName,
      }),
    onSuccess: async () => {
      toast.success('Ownership transferred. You are now an admin.');
      setConfirmName('');
      await queryClient.invalidateQueries({ queryKey: queryKeys.myOrgs() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.org(active.id).members() });
    },
  });
  return (
    <section className="flex max-w-md flex-col gap-3 rounded-lg border border-destructive/40 p-4">
      <div>
        <h2 className="text-sm font-semibold">Transfer ownership</h2>
        <p className="text-[13px] text-muted-foreground">
          The selected member becomes the owner and you become an admin. An organization always
          keeps at least one owner.
        </p>
      </div>
      <FormField label="New owner">
        <SimpleSelect
          value={target}
          onValueChange={setTarget}
          placeholder={candidates.length ? 'Choose an active member…' : 'No other active members'}
          disabled={!candidates.length}
          options={candidates.map((m) => ({
            value: m.membershipId,
            label: m.displayName,
            description: m.email,
          }))}
        />
      </FormField>
      <FormField label={`Type “${active.name}” to confirm`}>
        <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
      </FormField>
      <Button
        variant="destructive"
        size="sm"
        className="w-fit"
        disabled={!target || confirmName !== active.name || transfer.isPending}
        onClick={() => transfer.mutate()}
      >
        Transfer ownership
      </Button>
    </section>
  );
}

export function GeneralSettings() {
  const { active, can } = useOrganization();
  return (
    <>
      <PageHeader title="Organization settings" description={active.name} />
      <div className="flex flex-col gap-8 p-6">
        {can('organization.update') ? (
          <>
            <RenameForm />
            <LogoForm />
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Your roles don't include changing organization settings.
          </p>
        )}
        {can('organization.transfer_ownership') ? <TransferOwnership /> : null}
      </div>
    </>
  );
}
