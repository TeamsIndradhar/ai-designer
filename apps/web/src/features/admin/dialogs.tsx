'use client';

import {
  type AdminMember,
  type AdminOrganization,
  type AdminUser,
  OrgRoleKeys,
  type OrgRoleKey,
  OrgRoleLabels,
} from '@ai-designer/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { toast } from 'sonner';

import { FormField } from '@/components/forms/form-field';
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
import { SimpleSelect } from '@/components/ui/select';
import { toApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query/keys';

import { adminApi } from './api';
import { PasswordFields, passwordReady, type PasswordWay } from './password-fields';

const ROLE_OPTIONS = OrgRoleKeys.map((k) => ({ value: k, label: OrgRoleLabels[k] }));

/** Every list of the panel is read again after a change: names and counts are in several. */
export function useAdminMutation<V>(options: {
  run: (v: V) => Promise<unknown>;
  done: string | ((v: V) => string);
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  return useMutation({
    // Shown in the window itself.
    meta: { silent: true },
    mutationFn: options.run,
    onSuccess: async (_r, v) => {
      toast.success(typeof options.done === 'string' ? options.done : options.done(v));
      options.onDone?.();
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
    },
  });
}

function FormDialog({
  title,
  description,
  children,
  submit,
  onSubmit,
  onClose,
  disabled,
  pending,
  error,
  testId,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  submit: string;
  onSubmit: () => void;
  onClose: () => void;
  disabled: boolean;
  pending: boolean;
  error: unknown;
  testId: string;
}) {
  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!disabled && !pending) onSubmit();
          }}
        >
          {children}
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {toApiError(error).message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={disabled || pending} data-testid={`${testId}-submit`}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const isEmail = (v: string) => /^\S+@\S+\.\S+$/.test(v.trim());

/** Who it is, and how someone new gets a password. Somebody known keeps their own account. */
function usePerson(people: readonly { email: string }[]) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [way, setWay] = useState<PasswordWay>('email');
  const [password, setPassword] = useState('');
  const known = people.some((p) => p.email === email.trim().toLowerCase());
  return {
    ready:
      isEmail(email) && (known || (displayName.trim().length > 0 && passwordReady(way, password))),
    body: {
      email: email.trim(),
      ...(known ? {} : { displayName: displayName.trim(), ...(way === 'set' ? { password } : {}) }),
    },
    name: displayName.trim(),
    fields: (
      <>
        <FormField label="Email">
          <Input
            type="email"
            value={email}
            autoComplete="off"
            onChange={(e) => setEmail(e.target.value)}
            data-testid="person-email"
          />
        </FormField>
        {known ? (
          <p className="text-[13px] text-muted-foreground" data-testid="person-known">
            This person already has an account. They keep their own password.
          </p>
        ) : (
          <>
            <FormField label="Name">
              <Input
                value={displayName}
                maxLength={80}
                autoComplete="off"
                onChange={(e) => setDisplayName(e.target.value)}
                data-testid="person-name"
              />
            </FormField>
            <PasswordFields way={way} onWay={setWay} password={password} onPassword={setPassword} />
          </>
        )}
      </>
    ),
  };
}

export function NewOrganizationDialog({
  users,
  onClose,
}: {
  users: readonly AdminUser[];
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const owner = usePerson(users);
  const create = useAdminMutation({
    run: () => adminApi.createOrganization({ name: name.trim(), owner: owner.body }),
    done: `${name.trim()} created`,
    onDone: onClose,
  });
  return (
    <FormDialog
      title="New organization"
      description="Its owner can then add people and work in it. Organizations never see each other’s data."
      submit="Create organization"
      onSubmit={() => create.mutate(undefined as never)}
      onClose={onClose}
      disabled={name.trim().length < 2 || !owner.ready}
      pending={create.isPending}
      error={create.error}
      testId="new-organization"
    >
      <FormField label="Organization name">
        <Input
          value={name}
          maxLength={80}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          data-testid="organization-name"
        />
      </FormField>
      <h3 className="border-t pt-3 text-[13px] font-semibold">Owner</h3>
      {owner.fields}
    </FormDialog>
  );
}

export function RenameOrganizationDialog({
  organization,
  onClose,
}: {
  organization: AdminOrganization;
  onClose: () => void;
}) {
  const [name, setName] = useState(organization.name);
  const save = useAdminMutation({
    run: () => adminApi.updateOrganization(organization.id, { name: name.trim() }),
    done: 'Organization renamed',
    onDone: onClose,
  });
  return (
    <FormDialog
      title={`Rename ${organization.name}`}
      submit="Save"
      onSubmit={() => save.mutate(undefined as never)}
      onClose={onClose}
      disabled={name.trim().length < 2 || name.trim() === organization.name}
      pending={save.isPending}
      error={save.error}
      testId="rename-organization"
    >
      <FormField label="Organization name">
        <Input value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}

export function AddMemberDialog({
  organization,
  users,
  onClose,
}: {
  organization: AdminOrganization;
  users: readonly AdminUser[];
  onClose: () => void;
}) {
  const person = usePerson(users);
  const [role, setRole] = useState<OrgRoleKey>('designer');
  const add = useAdminMutation({
    run: () => adminApi.addMember(organization.id, { ...person.body, role }),
    done: `Added to ${organization.name}`,
    onDone: onClose,
  });
  return (
    <FormDialog
      title={`Add a person to ${organization.name}`}
      description="They are in at once; there is no invitation to accept."
      submit="Add person"
      onSubmit={() => add.mutate(undefined as never)}
      onClose={onClose}
      disabled={!person.ready}
      pending={add.isPending}
      error={add.error}
      testId="add-member"
    >
      {person.fields}
      <FormField label="Role">
        <SimpleSelect
          value={role}
          onValueChange={(v) => setRole(v as OrgRoleKey)}
          options={ROLE_OPTIONS}
          aria-label="Role"
          data-testid="member-role"
        />
      </FormField>
    </FormDialog>
  );
}

export function NewUserDialog({ onClose }: { onClose: () => void }) {
  const person = usePerson([]);
  const create = useAdminMutation({
    run: () => adminApi.createUser({ ...person.body, displayName: person.name }),
    done: 'User created',
    onDone: onClose,
  });
  return (
    <FormDialog
      title="New user"
      description="An account without an organization. Add it to one in Organizations."
      submit="Create user"
      onSubmit={() => create.mutate(undefined as never)}
      onClose={onClose}
      disabled={!person.ready}
      pending={create.isPending}
      error={create.error}
      testId="new-user"
    >
      {person.fields}
    </FormDialog>
  );
}

export function RolesDialog({
  organization,
  member,
  onClose,
}: {
  organization: AdminOrganization;
  member: AdminMember;
  onClose: () => void;
}) {
  const [roles, setRoles] = useState<OrgRoleKey[]>(member.roles);
  const save = useAdminMutation({
    run: () => adminApi.updateMember(organization.id, member.membershipId, { roles }),
    done: `Roles of ${member.displayName} saved`,
    onDone: onClose,
  });
  const same = roles.length === member.roles.length && roles.every((r) => member.roles.includes(r));
  return (
    <FormDialog
      title={`Roles of ${member.displayName}`}
      description={`In ${organization.name}. They count from the next click on.`}
      submit="Save roles"
      onSubmit={() => save.mutate(undefined as never)}
      onClose={onClose}
      disabled={!roles.length || same}
      pending={save.isPending}
      error={save.error}
      testId="member-roles"
    >
      <fieldset className="grid grid-cols-2 gap-1.5">
        <legend className="sr-only">Roles</legend>
        {OrgRoleKeys.map((k) => (
          <label key={k} className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={roles.includes(k)}
              onChange={() =>
                setRoles(roles.includes(k) ? roles.filter((r) => r !== k) : [...roles, k])
              }
              data-testid={`role-${k}`}
            />
            {OrgRoleLabels[k]}
          </label>
        ))}
      </fieldset>
    </FormDialog>
  );
}

export function PasswordDialog({
  user,
  onClose,
}: {
  user: { id: string; displayName: string; email: string };
  onClose: () => void;
}) {
  const [way, setWay] = useState<PasswordWay>('email');
  const [password, setPassword] = useState('');
  const reset = useAdminMutation({
    run: () =>
      adminApi.resetPassword(
        user.id,
        way === 'email' ? { method: 'email' } : { method: 'set', password },
      ),
    done: way === 'email' ? `Link sent to ${user.email}` : 'New password set',
    onDone: onClose,
  });
  return (
    <FormDialog
      title={`Reset the password of ${user.displayName}`}
      description={`${user.email}. A new password signs them out everywhere.`}
      submit={way === 'email' ? 'Send the link' : 'Set the password'}
      onSubmit={() => reset.mutate(undefined as never)}
      onClose={onClose}
      disabled={!passwordReady(way, password)}
      pending={reset.isPending}
      error={reset.error}
      testId="reset-password"
    >
      <PasswordFields way={way} onWay={setWay} password={password} onPassword={setPassword} />
    </FormDialog>
  );
}
