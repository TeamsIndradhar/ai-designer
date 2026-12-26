import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module.js';
import { DesignsModule } from '../designs/designs.module.js';

import { DesignJobsController, JobsController, OrgJobEventsController } from './jobs.controller.js';
import { JobsService } from './jobs.service.js';

/** Jobs overview, Stop and live job events (ADR-089, I21). Reads the platform `jobs` table. */
@Module({
  imports: [AiModule, DesignsModule],
  controllers: [JobsController, OrgJobEventsController, DesignJobsController],
  providers: [JobsService],
})
export class JobsModule {}
