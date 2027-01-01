import { z } from 'zod';

import {
  accountStatusSchema,
  displayNameSchema,
  emailSchema,
  passwordSchema,
} from '../identity/schemas.js';
import {
  membershipStatusSchema,
  organizationNameSchema,
  OrganizationStatuses,
  orgRoleKeySchema,
} from '../organizations/schemas.js';

/**
 * Platform administration (ADR-133, a first part of I45): organizations and the people in them, for
 * the operators named in `PLATFORM_ADMIN_EMAILS`. Metadata only — never designs or other content.
 */

export const adminSearchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
});
/** The newest first; a search narrows a longer list. */
export const ADMIN_LIST_LIMIT = 200;

const personSchema = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
});

export const adminOrganizationSchema = z.object({
  id: z.uuid(),
  displayId: z.string(),
  name: z.string(),
  status: z.enum(OrganizationStatuses),
  createdAt: z.string(),
  /** Active and suspended members. */
  memberCount: z.number().int(),
  owners: z.array(personSchema),
});
export type AdminOrganization = z.infer<typeof adminOrganizationSchema>;
export const adminOrganizationsResponseSchema = z.object({
  items: z.array(adminOrganizationSchema),
  total: z.number().int(),
});

export const adminMemberSchema = personSchema.extend({
  membershipId: z.uuid(),
  /** In this organization. */
  status: membershipStatusSchema,
  /** The account itself. */
  accountStatus: accountStatusSchema,
  roles: z.array(orgRoleKeySchema),
  joinedAt: z.string().nullable(),
});
export type AdminMember = z.infer<typeof adminMemberSchema>;
export const adminMembersResponseSchema = z.object({ items: z.array(adminMemberSchema) });

export const adminUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  status: accountStatusSchema,
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
  /** Too many wrong passwords: locked until then. */
  lockedUntil: z.string().nullable(),
  mfaEnabled: z.boolean(),
  platformAdmin: z.boolean(),
  organizations: z.array(
    z.object({
      organizationId: z.uuid(),
      name: z.string(),
      membershipId: z.uuid(),
      status: membershipStatusSchema,
      roles: z.array(orgRoleKeySchema),
    }),
  ),
});
export type AdminUser = z.infer<typeof adminUserSchema>;
export const adminUsersResponseSchema = z.object({
  items: z.array(adminUserSchema),
  total: z.number().int(),
});

/**
 * A person by email. Someone without an account gets one: with `password` they can sign in at once;
 * without it they get an email to choose their own.
 */
export const adminPersonInputSchema = z.object({
  email: emailSchema,
  displayName: displayNameSchema.optional(),
  password: passwordSchema.optional(),
});
export type AdminPersonInput = z.input<typeof adminPersonInputSchema>;

export const adminCreateUserRequestSchema = adminPersonInputSchema.extend({
  displayName: displayNameSchema,
});
export type AdminCreateUserRequest = z.input<typeof adminCreateUserRequestSchema>;

export const adminUpdateUserRequestSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    /** `suspended` signs the person out everywhere and keeps them out. */
    status: z.enum(['active', 'suspended']).optional(),
  })
  .refine((b) => b.displayName !== undefined || b.status !== undefined, 'nothing to change');
export type AdminUpdateUserRequest = z.input<typeof adminUpdateUserRequestSchema>;

export const adminPasswordRequestSchema = z.discriminatedUnion('method', [
  /** A link to choose a new password, by email. */
  z.object({ method: z.literal('email') }),
  /** Set here and told to the person; signs them out everywhere. */
  z.object({ method: z.literal('set'), password: passwordSchema }),
]);
export type AdminPasswordRequest = z.input<typeof adminPasswordRequestSchema>;

export const adminCreateOrganizationRequestSchema = z.object({
  name: organizationNameSchema,
  owner: adminPersonInputSchema,
});
export type AdminCreateOrganizationRequest = z.input<typeof adminCreateOrganizationRequestSchema>;

export const adminUpdateOrganizationRequestSchema = z
  .object({
    name: organizationNameSchema.optional(),
    status: z.enum(['active', 'suspended']).optional(),
  })
  .refine((b) => b.name !== undefined || b.status !== undefined, 'nothing to change');
export type AdminUpdateOrganizationRequest = z.input<typeof adminUpdateOrganizationRequestSchema>;

export const adminAddMemberRequestSchema = adminPersonInputSchema.extend({
  role: orgRoleKeySchema,
});
export type AdminAddMemberRequest = z.input<typeof adminAddMemberRequestSchema>;

export const adminUpdateMemberRequestSchema = z
  .object({
    roles: z.array(orgRoleKeySchema).min(1).max(12).optional(),
    status: z.enum(['active', 'suspended']).optional(),
  })
  .refine((b) => b.roles !== undefined || b.status !== undefined, 'nothing to change');
export type AdminUpdateMemberRequest = z.input<typeof adminUpdateMemberRequestSchema>;

export const adminOrganizationParamsSchema = z.object({ organizationId: z.uuid() });
export const adminMemberParamsSchema = z.object({
  organizationId: z.uuid(),
  membershipId: z.uuid(),
});
export const adminUserParamsSchema = z.object({ userId: z.uuid() });
