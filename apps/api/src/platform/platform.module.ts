import { Global, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

import { AuditService } from './audit/audit.service.js';
import { CsrfMiddleware } from './auth/csrf.middleware.js';
import { AccessCache } from './authz/access-cache.js';
import { AuthorizationGuard } from './authz/authorization.guard.js';
import { MembershipDirectoryRegistry } from './authz/membership-directory.js';
import { PlatformAdminRegistry } from './authz/platform-admins.js';
import { PolicyEnforcer } from './authz/policy-enforcer.js';
import { ResourceResolverRegistry } from './authz/resource-resolvers.js';
import { RequestContextMiddleware } from './context/request-context.middleware.js';
import { AllExceptionsFilter } from './errors/all-exceptions.filter.js';
import { IdempotencyInterceptor } from './idempotency/idempotency.interceptor.js';
import { IdSequenceService } from './ids/id-sequence.service.js';
import { JobEventsBus } from './jobs/job-events.js';
import { JobSubjectRegistry } from './jobs/job-subjects.js';
import { JobService } from './jobs/job.service.js';
import { OutboxService } from './outbox/outbox.service.js';
import { SecretsService } from './secrets/secrets.service.js';

/**
 * Platform primitives available to every module (docs/architecture/platform-primitives.md):
 * request context, error envelope, display ids, audit, outbox, idempotency, durable jobs.
 */
@Global()
@Module({
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Deny by default: every route must declare its authorization (docs/architecture/authorization.md).
    { provide: APP_GUARD, useClass: AuthorizationGuard },
    ResourceResolverRegistry,
    MembershipDirectoryRegistry,
    PlatformAdminRegistry,
    PolicyEnforcer,
    AccessCache,
    IdSequenceService,
    AuditService,
    OutboxService,
    JobService,
    JobEventsBus,
    JobSubjectRegistry,
    IdempotencyInterceptor,
    SecretsService,
  ],
  exports: [
    SecretsService,
    IdSequenceService,
    AuditService,
    OutboxService,
    JobService,
    JobEventsBus,
    JobSubjectRegistry,
    IdempotencyInterceptor,
    ResourceResolverRegistry,
    MembershipDirectoryRegistry,
    PlatformAdminRegistry,
    PolicyEnforcer,
    AccessCache,
  ],
})
export class PlatformModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware, CsrfMiddleware).forRoutes('*path');
  }
}
