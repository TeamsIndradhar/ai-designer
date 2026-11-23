import { Injectable } from '@nestjs/common';

import type { AuthzContext } from '../authz/authorizer.js';

/**
 * What a job works for (ADR-089): each feature module registers its subject type with the resource
 * type that governs access to it and how to stop it, so the generic jobs routes (`/jobs/:id`,
 * `/jobs/:id/cancel`) inherit the feature's permissions and update the feature's own record.
 */
export interface JobSubjectHandler {
  /** Resource type registered with the ResourceResolverRegistry (e.g. `pattern_edit`). */
  resourceType: string;
  /** Stops the run (the feature marks its own record); called after authorization. */
  stop(ctx: AuthzContext, subjectId: string): Promise<unknown>;
}

@Injectable()
export class JobSubjectRegistry {
  private readonly handlers = new Map<string, JobSubjectHandler>();

  register(subjectType: string, handler: JobSubjectHandler): void {
    this.handlers.set(subjectType, handler);
  }

  get(subjectType: string | null | undefined): JobSubjectHandler | undefined {
    return subjectType ? this.handlers.get(subjectType) : undefined;
  }
}
