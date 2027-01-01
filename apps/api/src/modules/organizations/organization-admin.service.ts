import {
  ADMIN_LIST_LIMIT,
  type AdminMember,
  type AdminOrganization,
  BASELINE_ROLES,
  type MembershipStatus,
  type OrgRoleKey,
  roleKeyById,
} from '@ai-designer/contracts';
import { newId, Prisma } from '@ai-designer/db';
import { Injectable } from '@nestjs/common';

import { AuditService } from '../../platform/audit/audit.service.js';
import { AccessCache } from '../../platform/authz/access-cache.js';
import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { currentUserId } from '../../platform/authz/principal.js';
import { AppError } from '../../platform/errors/app-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AccountService } from '../identity/account.service.js';

import { MembershipService } from './membership.service.js';
import { lockOrganization, OrganizationService } from './organization.service.js';

const OWNER = BASELINE_ROLES.organization_owner.id;
const LIVE = ['active', 'suspended'];
const roleKeys = (rows: { roleId: string }[]): OrgRoleKey[] =>
  rows.map((r) => roleKeyById(r.roleId)).filter((r): r is OrgRoleKey => !!r);

/**
 * Organizations as platform operators manage them (ADR-133): create, rename, suspend, and who is in
 * them. Member changes go through the same services and rules as the organization's own screens (the
 * last owner stays, every change is audited, access is cut at once). No content is read.
 */
@Injectable()
export class OrganizationAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationService,
    private readonly members: MembershipService,
    private readonly accounts: AccountService,
    private readonly audit: AuditService,
    private readonly accessCache: AccessCache,
  ) {}

  private async views(where: Prisma.OrganizationWhereInput): Promise<AdminOrganization[]> {
    const rows = await this.prisma.organization.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: ADMIN_LIST_LIMIT,
      include: {
        _count: { select: { memberships: { where: { status: { in: LIVE } } } } },
        memberships: {
          where: { status: 'active', roles: { some: { roleId: OWNER } } },
          select: { userId: true },
        },
      },
    });
    const people = await this.accounts.getProfiles(
      rows.flatMap((o) => o.memberships.map((m) => m.userId)),
    );
    return rows.map((o) => ({
      id: o.id,
      displayId: o.displayId,
      name: o.name,
      status: o.status as AdminOrganization['status'],
      createdAt: o.createdAt.toISOString(),
      memberCount: o._count.memberships,
      owners: o.memberships.map((m) => ({
        userId: m.userId,
        displayName: people.get(m.userId)?.displayName ?? 'Unknown user',
        email: people.get(m.userId)?.email ?? '',
      })),
    }));
  }

  async list(q?: string): Promise<{ items: AdminOrganization[]; total: number }> {
    const where: Prisma.OrganizationWhereInput = {
      status: { not: 'deleted' },
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { displayId: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.views(where),
      this.prisma.organization.count({ where }),
    ]);
    return { items, total };
  }

  async get(organizationId: string): Promise<AdminOrganization> {
    const [view] = await this.views({ id: organizationId, status: { not: 'deleted' } });
    if (!view) throw AppError.notFound('Organization');
    return view;
  }

  async create(name: string, ownerUserId: string): Promise<AdminOrganization> {
    const org = await this.organizations.create(ownerUserId, name);
    return this.get(org.id);
  }

  async update(
    organizationId: string,
    patch: { name?: string | undefined; status?: 'active' | 'suspended' | undefined },
  ): Promise<AdminOrganization> {
    const before = await this.get(organizationId);
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
        },
      });
      await this.audit.record(
        {
          eventType:
            patch.status && patch.status !== before.status
              ? `platform.organization.${patch.status === 'suspended' ? 'suspended' : 'reactivated'}`
              : 'platform.organization.updated',
          action: 'organization.update',
          outcome: 'success',
          resourceType: 'organization',
          resourceId: organizationId,
          metadata: patch.name !== undefined ? { from: before.name, to: patch.name } : {},
        },
        tx,
        { organizationId },
      );
    });
    if (patch.status && patch.status !== before.status) {
      // Takes effect on everybody's next request.
      const members = await this.prisma.membership.findMany({
        where: { organizationId, status: { in: LIVE } },
        select: { userId: true },
      });
      await Promise.all(members.map((m) => this.accessCache.invalidate(organizationId, m.userId)));
    }
    return this.get(organizationId);
  }

  async listMembers(organizationId: string): Promise<AdminMember[]> {
    await this.get(organizationId);
    const rows = await this.prisma.membership.findMany({
      where: { organizationId, status: { in: LIVE } },
      include: { roles: true },
      orderBy: [{ joinedAt: 'asc' }, { createdAt: 'asc' }],
    });
    const people = await this.accounts.getProfiles(rows.map((m) => m.userId));
    return rows.map((m) => ({
      membershipId: m.id,
      userId: m.userId,
      displayName: people.get(m.userId)?.displayName ?? 'Unknown user',
      email: people.get(m.userId)?.email ?? '',
      status: m.status as MembershipStatus,
      accountStatus: (people.get(m.userId)?.status ?? 'suspended') as AdminMember['accountStatus'],
      roles: roleKeys(m.roles),
      joinedAt: m.joinedAt?.toISOString() ?? null,
    }));
  }

  /** Every live membership of some people, for the list of users. */
  async membershipsOf(userIds: readonly string[]) {
    const rows = await this.prisma.membership.findMany({
      where: {
        userId: { in: [...userIds] },
        status: { in: LIVE },
        organization: { status: { not: 'deleted' } },
      },
      include: { roles: true, organization: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const by = new Map<
      string,
      {
        organizationId: string;
        name: string;
        membershipId: string;
        status: MembershipStatus;
        roles: OrgRoleKey[];
      }[]
    >();
    for (const m of rows)
      by.set(m.userId, [
        ...(by.get(m.userId) ?? []),
        {
          organizationId: m.organizationId,
          name: m.organization.name,
          membershipId: m.id,
          status: m.status as MembershipStatus,
          roles: roleKeys(m.roles),
        },
      ]);
    return by;
  }

  /** In at once, without an invitation to accept. */
  async addMember(organizationId: string, userId: string, role: OrgRoleKey): Promise<AdminMember> {
    await this.get(organizationId);
    const membershipId = newId();
    const email = (await this.accounts.getProfiles([userId])).get(userId)?.email;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.membership.create({
          data: {
            id: membershipId,
            organizationId,
            userId,
            status: 'active',
            invitedBy: currentUserId(),
            joinedAt: new Date(),
            roles: { create: { roleId: BASELINE_ROLES[role].id, grantedBy: currentUserId() } },
          },
        });
        // An open invitation has nothing left to do.
        if (email)
          await tx.invitation.updateMany({
            where: { organizationId, email, status: 'pending' },
            data: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: currentUserId() },
          });
        await this.audit.record(
          {
            eventType: 'organizations.membership.created',
            action: 'membership.create',
            outcome: 'success',
            resourceType: 'membership',
            resourceId: membershipId,
            metadata: { userId, roles: [role], via: 'platform_admin' },
          },
          tx,
          { organizationId },
        );
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new AppError('CONFLICT', 'This person is already in the organization', {
          reason: 'already_member',
        });
      throw err;
    }
    await this.accessCache.invalidate(organizationId, userId);
    return this.member(organizationId, membershipId);
  }

  async updateMember(
    organizationId: string,
    membershipId: string,
    patch: { roles?: OrgRoleKey[] | undefined; status?: 'active' | 'suspended' | undefined },
  ): Promise<AdminMember> {
    const before = await this.member(organizationId, membershipId);
    const ctx = this.operatorContext(organizationId);
    if (patch.roles) {
      await this.setOwner(before, organizationId, patch.roles.includes('organization_owner'));
      // Ownership is settled; the rest follows the organization's own rules.
      await this.members.updateRoles(ctx, membershipId, patch.roles);
    }
    if (patch.status && patch.status !== before.status)
      await (patch.status === 'suspended'
        ? this.members.suspend(ctx, membershipId)
        : this.members.reactivate(ctx, membershipId));
    return this.member(organizationId, membershipId);
  }

  async removeMember(organizationId: string, membershipId: string): Promise<void> {
    await this.member(organizationId, membershipId);
    await this.members.revoke(this.operatorContext(organizationId), membershipId);
  }

  private async member(organizationId: string, membershipId: string): Promise<AdminMember> {
    const found = (await this.listMembers(organizationId)).find(
      (m) => m.membershipId === membershipId,
    );
    if (!found) throw AppError.notFound('Member');
    return found;
  }

  /** Makes a member an owner, or takes it away while another active owner remains. */
  private async setOwner(member: AdminMember, organizationId: string, owner: boolean) {
    if (member.roles.includes('organization_owner') === owner) return;
    await this.prisma.$transaction(async (tx) => {
      await lockOrganization(tx, organizationId);
      if (owner) {
        if (member.status !== 'active') throw AppError.invalidTransition(member.status, 'owner');
        await tx.membershipRole.createMany({
          data: [{ membershipId: member.membershipId, roleId: OWNER, grantedBy: currentUserId() }],
          skipDuplicates: true,
        });
      } else {
        const others = await tx.membership.count({
          where: {
            organizationId,
            status: 'active',
            id: { not: member.membershipId },
            roles: { some: { roleId: OWNER } },
          },
        });
        if (!others)
          throw new AppError(
            'LAST_OWNER_REQUIRED',
            'The organization must keep at least one active owner. Make someone else an owner first.',
          );
        await tx.membershipRole.deleteMany({
          where: { membershipId: member.membershipId, roleId: OWNER },
        });
      }
      await this.audit.record(
        {
          eventType: 'authorization.role_assignment_changed',
          action: 'members.manage_roles',
          outcome: 'success',
          resourceType: 'membership',
          resourceId: member.membershipId,
          metadata: {
            userId: member.userId,
            [owner ? 'added' : 'removed']: ['organization_owner'],
            via: 'platform_admin',
          },
        },
        tx,
        { organizationId },
      );
    });
    await this.accessCache.invalidate(organizationId, member.userId);
  }

  /**
   * What the member services need to know about who is acting: somebody who may do what an owner may,
   * without being a member. Only built here, after the route let an operator through.
   */
  private operatorContext(organizationId: string): AuthzContext {
    return {
      organizationId,
      membershipId: 'platform-operator',
      userId: currentUserId(),
      roles: ['organization_owner'],
      permissions: new Set(),
    };
  }
}
