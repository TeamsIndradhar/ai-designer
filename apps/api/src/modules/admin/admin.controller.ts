import {
  adminAddMemberRequestSchema,
  adminCreateOrganizationRequestSchema,
  adminCreateUserRequestSchema,
  type AdminMember,
  adminMemberParamsSchema,
  adminMemberSchema,
  adminMembersResponseSchema,
  type AdminOrganization,
  adminOrganizationParamsSchema,
  adminOrganizationSchema,
  adminOrganizationsResponseSchema,
  adminPasswordRequestSchema,
  adminSearchQuerySchema,
  adminUpdateMemberRequestSchema,
  adminUpdateOrganizationRequestSchema,
  adminUpdateUserRequestSchema,
  type AdminUser,
  adminUserParamsSchema,
  adminUserSchema,
  adminUsersResponseSchema,
} from '@ai-designer/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { PlatformAdminOnly } from '../../platform/authz/decorators.js';
import { Endpoint } from '../../platform/validation/endpoint.js';
import { AccountAdminService, type AdminAccount } from '../identity/account-admin.service.js';
import { OrganizationAdminService } from '../organizations/organization-admin.service.js';

const DENIED = ['UNAUTHENTICATED', 'PERMISSION_DENIED', 'MFA_REQUIRED'] as const;
type OrganizationParams = z.output<typeof adminOrganizationParamsSchema>;
type MemberParams = z.output<typeof adminMemberParamsSchema>;
type UserParams = z.output<typeof adminUserParamsSchema>;

/** The admin panel's API: organizations, their members, and accounts. Operators only. */
@Controller('admin')
@PlatformAdminOnly()
export class AdminController {
  constructor(
    private readonly accounts: AccountAdminService,
    private readonly orgs: OrganizationAdminService,
  ) {}

  @Get('organizations')
  @Endpoint({
    summary: 'All organizations',
    tags: ['admin'],
    query: adminSearchQuerySchema,
    response: adminOrganizationsResponseSchema,
    errors: [...DENIED],
  })
  listOrganizations(@Query() query: z.output<typeof adminSearchQuerySchema>) {
    return this.orgs.list(query.q);
  }

  @Post('organizations')
  @Endpoint({
    summary: 'Create an organization with its owner (a new account when they have none)',
    tags: ['admin'],
    body: adminCreateOrganizationRequestSchema,
    response: adminOrganizationSchema,
    successStatus: 201,
    errors: [...DENIED, 'CONFLICT'],
  })
  async createOrganization(
    @Body() body: z.output<typeof adminCreateOrganizationRequestSchema>,
    @Req() req: Request,
  ): Promise<AdminOrganization> {
    const { userId } = await this.accounts.findOrCreate(body.owner, req);
    return this.orgs.create(body.name, userId);
  }

  @Patch('organizations/:organizationId')
  @Endpoint({
    summary: 'Rename, suspend or reactivate an organization',
    tags: ['admin'],
    params: adminOrganizationParamsSchema,
    body: adminUpdateOrganizationRequestSchema,
    response: adminOrganizationSchema,
    errors: [...DENIED, 'NOT_FOUND'],
  })
  updateOrganization(
    @Param() params: OrganizationParams,
    @Body() body: z.output<typeof adminUpdateOrganizationRequestSchema>,
  ): Promise<AdminOrganization> {
    return this.orgs.update(params.organizationId, body);
  }

  @Get('organizations/:organizationId/members')
  @Endpoint({
    summary: 'Members of an organization',
    tags: ['admin'],
    params: adminOrganizationParamsSchema,
    response: adminMembersResponseSchema,
    errors: [...DENIED, 'NOT_FOUND'],
  })
  async listMembers(@Param() params: OrganizationParams) {
    return { items: await this.orgs.listMembers(params.organizationId) };
  }

  @Post('organizations/:organizationId/members')
  @Endpoint({
    summary: 'Add a person to an organization (a new account when they have none)',
    tags: ['admin'],
    params: adminOrganizationParamsSchema,
    body: adminAddMemberRequestSchema,
    response: adminMemberSchema,
    successStatus: 201,
    errors: [...DENIED, 'NOT_FOUND', 'CONFLICT'],
  })
  async addMember(
    @Param() params: OrganizationParams,
    @Body() body: z.output<typeof adminAddMemberRequestSchema>,
    @Req() req: Request,
  ): Promise<AdminMember> {
    // Before an account is created for an organization that is not there.
    await this.orgs.get(params.organizationId);
    const { userId } = await this.accounts.findOrCreate(body, req);
    return this.orgs.addMember(params.organizationId, userId, body.role);
  }

  @Patch('organizations/:organizationId/members/:membershipId')
  @Endpoint({
    summary: 'Change a member’s roles, or suspend them in the organization',
    tags: ['admin'],
    params: adminMemberParamsSchema,
    body: adminUpdateMemberRequestSchema,
    response: adminMemberSchema,
    errors: [...DENIED, 'NOT_FOUND', 'LAST_OWNER_REQUIRED', 'INVALID_STATE_TRANSITION'],
  })
  updateMember(
    @Param() params: MemberParams,
    @Body() body: z.output<typeof adminUpdateMemberRequestSchema>,
  ): Promise<AdminMember> {
    return this.orgs.updateMember(params.organizationId, params.membershipId, body);
  }

  @Delete('organizations/:organizationId/members/:membershipId')
  @HttpCode(204)
  @Endpoint({
    summary: 'Remove a person from an organization (the account stays)',
    tags: ['admin'],
    params: adminMemberParamsSchema,
    successStatus: 204,
    errors: [...DENIED, 'NOT_FOUND', 'LAST_OWNER_REQUIRED'],
  })
  async removeMember(@Param() params: MemberParams): Promise<void> {
    await this.orgs.removeMember(params.organizationId, params.membershipId);
  }

  @Get('users')
  @Endpoint({
    summary: 'All accounts and the organizations they are in',
    tags: ['admin'],
    query: adminSearchQuerySchema,
    response: adminUsersResponseSchema,
    errors: [...DENIED],
  })
  async listUsers(@Query() query: z.output<typeof adminSearchQuerySchema>) {
    const { items, total } = await this.accounts.list(query.q);
    return { items: await this.withOrganizations(items), total };
  }

  @Post('users')
  @Endpoint({
    summary: 'Create an account',
    tags: ['admin'],
    body: adminCreateUserRequestSchema,
    response: adminUserSchema,
    successStatus: 201,
    errors: [...DENIED, 'CONFLICT'],
  })
  async createUser(
    @Body() body: z.output<typeof adminCreateUserRequestSchema>,
    @Req() req: Request,
  ): Promise<AdminUser> {
    return this.one(await this.accounts.create(body, req));
  }

  @Patch('users/:userId')
  @Endpoint({
    summary: 'Rename, block or unblock an account',
    tags: ['admin'],
    params: adminUserParamsSchema,
    body: adminUpdateUserRequestSchema,
    response: adminUserSchema,
    errors: [...DENIED, 'NOT_FOUND', 'CONFLICT', 'INVALID_STATE_TRANSITION'],
  })
  async updateUser(
    @Param() params: UserParams,
    @Body() body: z.output<typeof adminUpdateUserRequestSchema>,
  ): Promise<AdminUser> {
    return this.one(await this.accounts.update(params.userId, body));
  }

  @Post('users/:userId/password')
  @HttpCode(204)
  @Endpoint({
    summary: 'Reset a password: email a link, or set a new one',
    tags: ['admin'],
    params: adminUserParamsSchema,
    body: adminPasswordRequestSchema,
    successStatus: 204,
    errors: [...DENIED, 'NOT_FOUND', 'CONFLICT'],
  })
  async resetPassword(
    @Param() params: UserParams,
    @Body() body: z.output<typeof adminPasswordRequestSchema>,
    @Req() req: Request,
  ): Promise<void> {
    await this.accounts.resetPassword(params.userId, body, req);
  }

  private async withOrganizations(items: AdminAccount[]): Promise<AdminUser[]> {
    const by = await this.orgs.membershipsOf(items.map((u) => u.id));
    return items.map((u) => ({ ...u, organizations: by.get(u.id) ?? [] }));
  }

  private async one(account: AdminAccount): Promise<AdminUser> {
    return (await this.withOrganizations([account]))[0]!;
  }
}
