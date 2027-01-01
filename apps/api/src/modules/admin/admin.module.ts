import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';

import { AdminController } from './admin.controller.js';

/**
 * Platform administration (ADR-133, a first part of I45). Owns no tables: accounts are changed by
 * the identity module, organizations and memberships by the organizations module.
 */
@Module({
  imports: [IdentityModule, OrganizationsModule],
  controllers: [AdminController],
})
export class AdminModule {}
