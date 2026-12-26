import { Module } from '@nestjs/common';

import { IdentityModule } from '../identity/identity.module.js';

import { DesignCommitHooks } from './commit-hooks.js';
import { CompareService } from './compare.service.js';
import {
  DesignsController,
  ProjectDesignsController,
  RevisionsController,
} from './designs.controller.js';
import { DesignsService } from './designs.service.js';
import { DesignReferencesService } from './references.service.js';
import { RevisionService } from './revision.service.js';
import { SavePointsController } from './save-points.controller.js';
import { SavePointsService } from './save-points.service.js';
import { WorkingCopyService } from './working-copy.service.js';

/**
 * Designs, working copies and immutable revisions (SS-03 persistence, I12). Owns the `designs`,
 * `working_copies`, `design_revisions` and `working_copy_checkpoints` (save points, ADR-094) tables. Docs: docs/architecture/designs.md.
 */
@Module({
  imports: [IdentityModule],
  controllers: [
    ProjectDesignsController,
    DesignsController,
    RevisionsController,
    SavePointsController,
  ],
  providers: [
    DesignsService,
    WorkingCopyService,
    RevisionService,
    CompareService,
    DesignReferencesService,
    DesignCommitHooks,
    SavePointsService,
  ],
  exports: [
    DesignsService,
    WorkingCopyService,
    RevisionService,
    DesignReferencesService,
    DesignCommitHooks,
    SavePointsService,
  ],
})
export class DesignsModule {}
