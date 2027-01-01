'use client';

import type { AdminMember, AdminOrganization, AdminUser } from '@ai-designer/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, MoreHorizontalIcon, PlusIcon } from 'lucide-react';
import { type ReactNode, useDeferredValue, useState } from 'react';

import { PageHeader } from '@/components/shell/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/states/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSession } from '@/features/auth/session-provider';
import { RoleBadges } from '@/features/organizations/status-badges';
import { queryKeys } from '@/lib/query/keys';

import { adminApi } from './api';
import {
  AddMemberDialog,
  NewOrganizationDialog,
  NewUserDialog,
  PasswordDialog,
  RenameOrganizationDialog,
  RolesDialog,
  useAdminMutation,
} from './dialogs';

/** Organizations and users of the whole platform (ADR-133). */
export function AdminPage() {
  const [organization, setOrganization] = useState<AdminOrganization | null>(null);
  if (organization)
    return <OrganizationView opened={organization} onBack={() => setOrganization(null)} />;
  return (
    <>
      <PageHeader
        title="Organizations and users"
        description="Each organization works apart from the others. People can be in more than one."
      />
      <Tabs defaultValue="organizations" className="px-6">
        <TabsList>
          <TabsTrigger value="organizations">Organizations</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
        </TabsList>
        <TabsContent value="organizations">
          <Organizations onOpen={setOrganization} />
        </TabsContent>
        <TabsContent value="users">
          <Users />
        </TabsContent>
      </Tabs>
    </>
  );
}

const useUsers = (q = '') =>
  useQuery({
    queryKey: queryKeys.admin.users(q),
    queryFn: ({ signal }) => adminApi.users(q, signal),
    placeholderData: keepPreviousData,
  });
const useOrganizations = (q = '') =>
  useQuery({
    queryKey: queryKeys.admin.organizations(q),
    queryFn: ({ signal }) => adminApi.organizations(q, signal),
    placeholderData: keepPreviousData,
  });

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

function Status({ tone, children }: { tone: 'good' | 'bad' | 'wait'; children: ReactNode }) {
  return (
    <Badge
      variant="outline"
      className={
        {
          good: 'border-status-confirmed text-status-confirmed',
          bad: 'border-destructive text-destructive',
          wait: 'border-status-needs-review text-status-needs-review',
        }[tone]
      }
    >
      {children}
    </Badge>
  );
}

function Toolbar({
  q,
  onQ,
  placeholder,
  children,
}: {
  q: string;
  onQ: (q: string) => void;
  placeholder: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 py-3">
      <Input
        type="search"
        value={q}
        maxLength={120}
        placeholder={placeholder}
        aria-label={placeholder}
        className="max-w-xs"
        onChange={(e) => onQ(e.target.value)}
        data-testid="admin-search"
      />
      <span className="flex-1" />
      {children}
    </div>
  );
}

const Shown = ({ shown, total }: { shown: number; total: number }) =>
  total > shown ? (
    <p className="pt-2 text-[12px] text-muted-foreground">
      The newest {shown} of {total}. Search to find the others.
    </p>
  ) : null;

function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`}>
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── organizations ───────────────────────────────────────────────────────────

const OrganizationStatus = ({ status }: { status: AdminOrganization['status'] }) =>
  status === 'active' ? <Status tone="good">Active</Status> : <Status tone="bad">Suspended</Status>;

function Organizations({ onOpen }: { onOpen: (o: AdminOrganization) => void }) {
  const [q, setQ] = useState('');
  const list = useOrganizations(useDeferredValue(q.trim()));
  const users = useUsers();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Toolbar q={q} onQ={setQ} placeholder="Search organizations">
        <Button onClick={() => setCreating(true)} data-testid="organization-new">
          <PlusIcon /> New organization
        </Button>
      </Toolbar>
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data.items.length ? (
        <EmptyState
          title={q ? 'No organization matches' : 'No organizations yet'}
          description={q ? 'Try another name.' : 'Create the first one with the button above.'}
        />
      ) : (
        <>
          <Table aria-label="Organizations">
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="sr-only">Open</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((o) => (
                <TableRow key={o.id} data-testid="organization-row">
                  <TableCell>
                    <span className="block font-medium">{o.name}</span>
                    <span className="text-xs text-muted-foreground">{o.displayId}</span>
                  </TableCell>
                  <TableCell>{o.owners.map((p) => p.email).join(', ') || '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.memberCount}</TableCell>
                  <TableCell>
                    <OrganizationStatus status={o.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{date(o.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" aria-label={`Open ${o.name}`} onClick={() => onOpen(o)}>
                      Open
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Shown shown={list.data.items.length} total={list.data.total} />
        </>
      )}
      {creating ? (
        <NewOrganizationDialog users={users.data?.items ?? []} onClose={() => setCreating(false)} />
      ) : null}
    </>
  );
}

type MemberDialog = { kind: 'roles' | 'password' | 'remove'; member: AdminMember };

function OrganizationView({ opened, onBack }: { opened: AdminOrganization; onBack: () => void }) {
  // The opened one as it is now: renamed or suspended in the meantime.
  const list = useOrganizations();
  const organization = list.data?.items.find((o) => o.id === opened.id) ?? opened;
  const users = useUsers();
  const members = useQuery({
    queryKey: queryKeys.admin.members(opened.id),
    queryFn: ({ signal }) => adminApi.members(opened.id, signal),
  });
  const [dialog, setDialog] = useState<'add' | 'rename' | 'suspend' | null>(null);
  const [own, setOwn] = useState<MemberDialog | null>(null);
  const close = () => setDialog(null);
  const status = useAdminMutation({
    run: (next: 'active' | 'suspended') => adminApi.updateOrganization(opened.id, { status: next }),
    done: (next) => (next === 'active' ? 'Organization reactivated' : 'Organization suspended'),
    onDone: close,
  });
  const memberStatus = useAdminMutation({
    run: (v: { member: AdminMember; status: 'active' | 'suspended' }) =>
      adminApi.updateMember(opened.id, v.member.membershipId, { status: v.status }),
    done: (v) => `${v.member.displayName} ${v.status === 'active' ? 'reactivated' : 'suspended'}`,
  });
  const remove = useAdminMutation({
    run: (m: AdminMember) => adminApi.removeMember(opened.id, m.membershipId),
    done: (m) => `${m.displayName} removed from ${organization.name}`,
    onDone: () => setOwn(null),
  });
  const failed = status.error ?? memberStatus.error ?? remove.error;
  return (
    <>
      <button
        type="button"
        className="mx-6 flex items-center gap-1 self-start rounded text-[13px] text-primary hover:underline"
        onClick={onBack}
        data-testid="organization-back"
      >
        <ArrowLeftIcon className="size-4" aria-hidden /> All organizations
      </button>
      <PageHeader
        title={organization.name}
        description={`${organization.displayId} · created ${date(organization.createdAt)}`}
        actions={
          <div className="flex items-center gap-2">
            <OrganizationStatus status={organization.status} />
            <Button variant="outline" onClick={() => setDialog('rename')}>
              Rename
            </Button>
            {organization.status === 'active' ? (
              <Button variant="outline" onClick={() => setDialog('suspend')}>
                Suspend
              </Button>
            ) : (
              <Button variant="outline" onClick={() => status.mutate('active')}>
                Reactivate
              </Button>
            )}
            <Button onClick={() => setDialog('add')} data-testid="member-add">
              <PlusIcon /> Add person
            </Button>
          </div>
        }
      />
      <div className="px-6">
        {failed ? <ErrorState error={failed} title="That did not work" /> : null}
        {members.isPending ? (
          <LoadingState />
        ) : members.isError ? (
          <ErrorState error={members.error} onRetry={() => void members.refetch()} />
        ) : (
          <Table aria-label={`People in ${organization.name}`}>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.items.map((m) => (
                <TableRow key={m.membershipId} data-testid="member-row">
                  <TableCell>
                    <span className="block font-medium">{m.displayName}</span>
                    <span className="text-xs text-muted-foreground">{m.email}</span>
                  </TableCell>
                  <TableCell>
                    <RoleBadges roles={m.roles} />
                  </TableCell>
                  <TableCell>
                    {m.accountStatus === 'suspended' ? (
                      <Status tone="bad">Account blocked</Status>
                    ) : m.status === 'suspended' ? (
                      <Status tone="bad">Suspended here</Status>
                    ) : m.accountStatus === 'pending_verification' ? (
                      <Status tone="wait">Has not signed in yet</Status>
                    ) : (
                      <Status tone="good">Active</Status>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{date(m.joinedAt)}</TableCell>
                  <TableCell className="text-right">
                    <RowMenu label={m.displayName}>
                      <DropdownMenuItem onSelect={() => setOwn({ kind: 'roles', member: m })}>
                        Change roles
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setOwn({ kind: 'password', member: m })}>
                        Reset password
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          memberStatus.mutate({
                            member: m,
                            status: m.status === 'active' ? 'suspended' : 'active',
                          })
                        }
                      >
                        {m.status === 'active' ? 'Suspend in this organization' : 'Reactivate'}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => setOwn({ kind: 'remove', member: m })}
                      >
                        Remove from organization
                      </DropdownMenuItem>
                    </RowMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {dialog === 'add' ? (
        <AddMemberDialog
          organization={organization}
          users={users.data?.items ?? []}
          onClose={close}
        />
      ) : null}
      {dialog === 'rename' ? (
        <RenameOrganizationDialog organization={organization} onClose={close} />
      ) : null}
      {dialog === 'suspend' ? (
        <ConfirmDialog
          title={`Suspend ${organization.name}?`}
          confirmLabel="Suspend"
          busy={status.isPending}
          onConfirm={() => status.mutate('suspended')}
          onClose={() => close()}
        >
          Nobody can open it until it is reactivated. Nothing is deleted.
        </ConfirmDialog>
      ) : null}
      {own?.kind === 'roles' ? (
        <RolesDialog organization={organization} member={own.member} onClose={() => setOwn(null)} />
      ) : null}
      {own?.kind === 'password' ? (
        <PasswordDialog
          user={{ ...own.member, id: own.member.userId }}
          onClose={() => setOwn(null)}
        />
      ) : null}
      {own?.kind === 'remove' ? (
        <ConfirmDialog
          title={`Remove ${own?.member.displayName ?? ''} from ${organization.name}?`}
          confirmLabel="Remove"
          busy={remove.isPending}
          onConfirm={() => remove.mutate(own.member)}
          onClose={() => setOwn(null)}
        >
          They lose access at once. Their work stays, and so does their account.
        </ConfirmDialog>
      ) : null}
    </>
  );
}

// ── users ───────────────────────────────────────────────────────────────────

function Users() {
  const { user: me } = useSession();
  const [q, setQ] = useState('');
  const list = useUsers(useDeferredValue(q.trim()));
  const [creating, setCreating] = useState(false);
  const [password, setPassword] = useState<AdminUser | null>(null);
  const [blocking, setBlocking] = useState<AdminUser | null>(null);
  const status = useAdminMutation({
    run: (v: { user: AdminUser; status: 'active' | 'suspended' }) =>
      adminApi.updateUser(v.user.id, { status: v.status }),
    done: (v) => `${v.user.displayName} ${v.status === 'active' ? 'unblocked' : 'blocked'}`,
    onDone: () => setBlocking(null),
  });
  return (
    <>
      <Toolbar q={q} onQ={setQ} placeholder="Search by name or email">
        <Button onClick={() => setCreating(true)} data-testid="user-new">
          <PlusIcon /> New user
        </Button>
      </Toolbar>
      {status.error ? <ErrorState error={status.error} title="That did not work" /> : null}
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data.items.length ? (
        <EmptyState title="No user matches" description="Try another name or email." />
      ) : (
        <>
          <Table aria-label="Users">
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Organizations</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Two-step</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((u) => (
                <TableRow key={u.id} data-testid="user-row">
                  <TableCell>
                    <span className="flex items-center gap-1.5 font-medium">
                      {u.displayName}
                      {u.platformAdmin ? <Badge variant="secondary">Administrator</Badge> : null}
                      {u.id === me?.id ? (
                        <span className="text-xs text-muted-foreground">(you)</span>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground">{u.email}</span>
                  </TableCell>
                  <TableCell>{u.organizations.map((o) => o.name).join(', ') || '—'}</TableCell>
                  <TableCell>
                    {u.status === 'suspended' ? (
                      <Status tone="bad">Blocked</Status>
                    ) : u.status === 'pending_verification' ? (
                      <Status tone="wait">Has not signed in yet</Status>
                    ) : u.lockedUntil ? (
                      <Status tone="wait">Too many wrong passwords</Status>
                    ) : (
                      <Status tone="good">Active</Status>
                    )}
                  </TableCell>
                  <TableCell>{u.mfaEnabled ? 'On' : 'Off'}</TableCell>
                  <TableCell className="text-muted-foreground">{date(u.lastLoginAt)}</TableCell>
                  <TableCell className="text-right">
                    <RowMenu label={u.displayName}>
                      <DropdownMenuItem
                        disabled={u.status === 'suspended'}
                        onSelect={() => setPassword(u)}
                      >
                        Reset password
                      </DropdownMenuItem>
                      {u.status === 'suspended' ? (
                        <DropdownMenuItem
                          onSelect={() => status.mutate({ user: u, status: 'active' })}
                        >
                          Unblock
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={u.platformAdmin || u.status !== 'active'}
                          onSelect={() => setBlocking(u)}
                        >
                          Block sign-in
                        </DropdownMenuItem>
                      )}
                    </RowMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Shown shown={list.data.items.length} total={list.data.total} />
        </>
      )}
      {creating ? <NewUserDialog onClose={() => setCreating(false)} /> : null}
      {password ? <PasswordDialog user={password} onClose={() => setPassword(null)} /> : null}
      {blocking ? (
        <ConfirmDialog
          title={`Block ${blocking?.displayName ?? ''}?`}
          confirmLabel="Block"
          busy={status.isPending}
          onConfirm={() => status.mutate({ user: blocking, status: 'suspended' })}
          onClose={() => setBlocking(null)}
        >
          They are signed out everywhere and cannot sign in until you unblock them. Their work
          stays.
        </ConfirmDialog>
      ) : null}
    </>
  );
}
