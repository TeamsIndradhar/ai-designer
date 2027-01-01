import {
  type AdminAddMemberRequest,
  type AdminCreateOrganizationRequest,
  type AdminCreateUserRequest,
  adminMemberSchema,
  adminMembersResponseSchema,
  adminOrganizationSchema,
  adminOrganizationsResponseSchema,
  type AdminPasswordRequest,
  type AdminUpdateMemberRequest,
  type AdminUpdateOrganizationRequest,
  type AdminUpdateUserRequest,
  adminUserSchema,
  adminUsersResponseSchema,
} from '@ai-designer/contracts';

import { apiRequest } from '@/lib/api/client';

const ORGS = '/v1/admin/organizations';
const USERS = '/v1/admin/users';
const id = encodeURIComponent;
const search = (q: string) => (q ? `?q=${id(q)}` : '');
const withSignal = (signal?: AbortSignal) => (signal ? { signal } : {});

/** The admin panel's API (ADR-133). */
export const adminApi = {
  organizations: (q: string, signal?: AbortSignal) =>
    apiRequest(`${ORGS}${search(q)}`, {
      schema: adminOrganizationsResponseSchema,
      ...withSignal(signal),
    }),
  createOrganization: (body: AdminCreateOrganizationRequest) =>
    apiRequest(ORGS, { method: 'POST', body, schema: adminOrganizationSchema }),
  updateOrganization: (orgId: string, body: AdminUpdateOrganizationRequest) =>
    apiRequest(`${ORGS}/${id(orgId)}`, { method: 'PATCH', body, schema: adminOrganizationSchema }),
  members: (orgId: string, signal?: AbortSignal) =>
    apiRequest(`${ORGS}/${id(orgId)}/members`, {
      schema: adminMembersResponseSchema,
      ...withSignal(signal),
    }),
  addMember: (orgId: string, body: AdminAddMemberRequest) =>
    apiRequest(`${ORGS}/${id(orgId)}/members`, { method: 'POST', body, schema: adminMemberSchema }),
  updateMember: (orgId: string, membershipId: string, body: AdminUpdateMemberRequest) =>
    apiRequest(`${ORGS}/${id(orgId)}/members/${id(membershipId)}`, {
      method: 'PATCH',
      body,
      schema: adminMemberSchema,
    }),
  removeMember: (orgId: string, membershipId: string) =>
    apiRequest(`${ORGS}/${id(orgId)}/members/${id(membershipId)}`, { method: 'DELETE' }),
  users: (q: string, signal?: AbortSignal) =>
    apiRequest(`${USERS}${search(q)}`, { schema: adminUsersResponseSchema, ...withSignal(signal) }),
  createUser: (body: AdminCreateUserRequest) =>
    apiRequest(USERS, { method: 'POST', body, schema: adminUserSchema }),
  updateUser: (userId: string, body: AdminUpdateUserRequest) =>
    apiRequest(`${USERS}/${id(userId)}`, { method: 'PATCH', body, schema: adminUserSchema }),
  resetPassword: (userId: string, body: AdminPasswordRequest) =>
    apiRequest(`${USERS}/${id(userId)}/password`, { method: 'POST', body }),
};
