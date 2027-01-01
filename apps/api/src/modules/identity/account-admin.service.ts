import {
  type AccountStatus,
  ADMIN_LIST_LIMIT,
  SessionRevokedEvent,
  UserPasswordChangedEvent,
  UserRegisteredEvent,
} from '@ai-designer/contracts';
import { newId, Prisma, type TxClient } from '@ai-designer/db';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { AuditService } from '../../platform/audit/audit.service.js';
import { currentUserId } from '../../platform/authz/principal.js';
import { AppConfig } from '../../platform/config/app-config.js';
import { AppError } from '../../platform/errors/app-error.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

import { AccountService, canTransition } from './account.service.js';
import type { BetterAuthInstance } from './better-auth.js';
import { BETTER_AUTH } from './better-auth.provider.js';
import { toFetchHeaders } from './http.js';
import { IdentityHooksService } from './identity-hooks.service.js';
import { MfaService } from './mfa/mfa.service.js';
import { hashPassword } from './password-hasher.js';

export interface AdminAccount {
  id: string;
  email: string;
  displayName: string;
  status: AccountStatus;
  createdAt: string;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  mfaEnabled: boolean;
  platformAdmin: boolean;
}

/**
 * Accounts as platform operators manage them (ADR-133): create, block, reset the password. The
 * acting operator is the audit actor. An operator's own account, and other operators', cannot be
 * blocked or given a password here, so one operator cannot take over another.
 */
@Injectable()
export class AccountAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly hooks: IdentityHooksService,
    private readonly mfa: MfaService,
    private readonly config: AppConfig,
    @Inject(BETTER_AUTH) private readonly auth: BetterAuthInstance,
  ) {}

  private view(user: {
    id: string;
    email: string;
    displayName: string;
    status: string;
    emailVerified: boolean;
    createdAt: Date;
    lastLoginAt: Date | null;
    lockedUntil: Date | null;
    mfaFactors: { id: string }[];
  }): AdminAccount {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      status: user.status as AccountStatus,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      lockedUntil: this.accounts.isLocked(user) ? user.lockedUntil!.toISOString() : null,
      mfaEnabled: user.mfaFactors.length > 0,
      platformAdmin: this.accounts.isOperator(user),
    };
  }

  private readonly include = {
    mfaFactors: { where: { status: 'active' }, select: { id: true } },
  } satisfies Prisma.UserInclude;

  async list(q?: string): Promise<{ items: AdminAccount[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      status: { not: 'deleted_or_anonymized' },
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: 'insensitive' } },
              { displayName: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: this.include,
        orderBy: { createdAt: 'desc' },
        take: ADMIN_LIST_LIMIT,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows.map((u) => this.view(u)), total };
  }

  async get(userId: string): Promise<AdminAccount> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: this.include,
    });
    if (!user || user.status === 'deleted_or_anonymized') throw AppError.notFound('User');
    return this.view(user);
  }

  /** The person with this email; someone without an account gets one (see `create`). */
  async findOrCreate(
    input: { email: string; displayName?: string | undefined; password?: string | undefined },
    req: Request,
  ): Promise<{ userId: string; created: boolean }> {
    const found = await this.accounts.findByEmail(input.email);
    if (found) {
      // Never changed silently: an existing person keeps their own password.
      if (input.password)
        throw new AppError(
          'CONFLICT',
          'This person already has an account. Leave the password empty; they keep their own.',
          { reason: 'account_exists' },
        );
      if (found.status === 'suspended')
        throw new AppError('CONFLICT', 'This account is blocked. Unblock it first.', {
          reason: 'account_suspended',
        });
      return { userId: found.id, created: false };
    }
    if (!input.displayName)
      throw new AppError('VALIDATION_FAILED', 'This person has no account yet. Enter their name.', {
        issues: [{ path: 'displayName', message: 'Enter their name', code: 'required' }],
      });
    const user = await this.create({ ...input, displayName: input.displayName }, req);
    return { userId: user.id, created: true };
  }

  /**
   * With a password the operator vouches for the address and the person can sign in at once. Without
   * one they get a link by email, which proves the mailbox and sets their own password.
   */
  async create(
    input: { email: string; displayName: string; password?: string | undefined },
    req: Request,
  ): Promise<AdminAccount> {
    const id = newId();
    const now = new Date();
    const ready = input.password !== undefined;
    // Without a password: one nobody knows, until the link is used.
    const password = await hashPassword(input.password ?? `${newId()}${newId()}`);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id,
            email: input.email,
            displayName: input.displayName,
            status: ready ? 'active' : 'pending_verification',
            emailVerified: ready,
            emailVerifiedAt: ready ? now : null,
            credentials: {
              create: { id: newId(), providerId: 'credential', accountId: id, password },
            },
          },
        });
        await this.audit.record(
          {
            eventType: 'platform.user.created',
            action: 'user.create',
            outcome: 'success',
            resourceType: 'user',
            resourceId: id,
            metadata: { passwordSet: ready },
          },
          tx,
        );
        await this.outbox.append(tx, UserRegisteredEvent, { userId: id });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new AppError('CONFLICT', 'An account with this email address already exists', {
          reason: 'account_exists',
        });
      throw err;
    }
    if (!ready) {
      this.hooks.expectWelcome(id);
      await this.sendLink(input.email, req);
    }
    return this.get(id);
  }

  async update(
    userId: string,
    patch: { displayName?: string | undefined; status?: 'active' | 'suspended' | undefined },
  ): Promise<AdminAccount> {
    const user = await this.get(userId);
    const status = patch.status && patch.status !== user.status ? patch.status : undefined;
    if (status) {
      if (status === 'suspended') this.assertNotOperator(user);
      // Unblocking is for blocked accounts; an unconfirmed one is opened by its link or a password.
      if (
        !canTransition(user.status, status) ||
        (status === 'active' && user.status !== 'suspended')
      )
        throw AppError.invalidTransition(user.status, status);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
          ...(status ? { status } : {}),
        },
      });
      if (status === 'suspended') await this.signOut(tx, userId, 'admin');
      await this.audit.record(
        {
          eventType:
            status === 'suspended'
              ? 'platform.user.blocked'
              : status === 'active'
                ? 'platform.user.unblocked'
                : 'platform.user.updated',
          action: 'user.update',
          outcome: 'success',
          resourceType: 'user',
          resourceId: userId,
          metadata: { fields: Object.keys(patch) },
        },
        tx,
      );
    });
    return this.get(userId);
  }

  async resetPassword(
    userId: string,
    input: { method: 'email' } | { method: 'set'; password: string },
    req: Request,
  ): Promise<void> {
    const user = await this.get(userId);
    if (user.status === 'suspended')
      throw new AppError('CONFLICT', 'This account is blocked. Unblock it first.', {
        reason: 'account_suspended',
      });
    if (input.method === 'email') {
      await this.audit.record({
        eventType: 'platform.user.password_link_sent',
        action: 'password.reset.request',
        outcome: 'success',
        resourceType: 'user',
        resourceId: userId,
      });
      // Somebody who never got in yet is welcomed again.
      if (user.status === 'pending_verification') this.hooks.expectWelcome(userId);
      await this.sendLink(user.email, req);
      return;
    }
    this.assertNotOperator(user);
    const password = await hashPassword(input.password);
    await this.prisma.$transaction(async (tx) => {
      await tx.identityCredential.upsert({
        where: { providerId_accountId: { providerId: 'credential', accountId: userId } },
        update: { password },
        create: { id: newId(), providerId: 'credential', accountId: userId, userId, password },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          ...(user.status === 'pending_verification' || user.status === 'locked'
            ? { status: 'active', emailVerified: true, emailVerifiedAt: new Date() }
            : {}),
        },
      });
      // Links sent earlier must not undo it.
      await tx.verificationToken.deleteMany({ where: { value: userId } });
      await this.signOut(tx, userId, 'password_reset');
      await this.audit.record(
        {
          eventType: 'platform.user.password_set',
          action: 'password.reset',
          outcome: 'success',
          resourceType: 'user',
          resourceId: userId,
          metadata: { sessionsRevoked: 'all' },
        },
        tx,
      );
      await this.outbox.append(tx, UserPasswordChangedEvent, { userId, reason: 'reset' });
    });
    await this.mfa.notify(userId, { kind: 'password_changed' });
  }

  private assertNotOperator(user: AdminAccount): void {
    if (user.id === currentUserId())
      throw new AppError('CONFLICT', 'Use Settings, Your security, for your own account', {
        reason: 'self',
      });
    if (this.config.platformAdminEmails.has(user.email))
      throw new AppError(
        'CONFLICT',
        'This is a platform administrator. Take them out of PLATFORM_ADMIN_EMAILS on the server first.',
        { reason: 'platform_admin' },
      );
  }

  private async signOut(
    tx: TxClient,
    userId: string,
    reason: 'admin' | 'password_reset',
  ): Promise<void> {
    const sessions = await tx.session.findMany({ where: { userId }, select: { id: true } });
    await tx.session.deleteMany({ where: { userId } });
    for (const s of sessions)
      await this.outbox.append(tx, SessionRevokedEvent, { userId, sessionId: s.id, reason });
  }

  private async sendLink(email: string, req: Request): Promise<void> {
    await this.auth.api.requestPasswordReset({
      body: {
        email,
        redirectTo: new URL('/reset-password', this.config.env.APP_BASE_URL).toString(),
      },
      headers: toFetchHeaders(req),
    });
  }
}
