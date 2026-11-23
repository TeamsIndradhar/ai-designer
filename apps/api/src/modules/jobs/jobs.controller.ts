import {
  aiActivitySchema,
  designParamsSchema,
  jobListQuerySchema,
  jobListResponseSchema,
  jobSummarySchema,
  orgJobParamsSchema,
} from '@ai-designer/contracts';
import { Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { JobsService } from './jobs.service.js';

const JOB = { type: 'job', param: 'jobId' };
const DESIGN = { type: 'design', param: 'designId' };
const orgParams = z.object({ orgId: z.uuid() });
type ListQuery = z.output<typeof jobListQuerySchema>;
const opts = (q: ListQuery) => ({ active: q.active === 'true', limit: q.limit });

@Controller('orgs/:orgId/jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  @RequirePermission('organization.update')
  @Endpoint({
    summary: 'AI jobs of the organization, newest first (overview)',
    tags: ['jobs'],
    params: orgParams,
    query: jobListQuerySchema,
    response: jobListResponseSchema,
    errors: ['PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Query() q: ListQuery) {
    return this.jobs.list(authzContext(req), opts(q));
  }

  @Get(':jobId')
  @RequirePermission('job.view', { resource: JOB })
  @Endpoint({
    summary: 'One job: status, progress, attempts',
    tags: ['jobs'],
    params: orgJobParamsSchema,
    response: jobSummarySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('jobId') jobId: string) {
    return this.jobs.get(authzContext(req), jobId);
  }

  @Get(':jobId/activity')
  @RequirePermission('job.view', { resource: JOB })
  @Endpoint({
    summary: 'What the AI did in this job: progress and every call (prompt, pictures, answer)',
    tags: ['jobs'],
    params: orgJobParamsSchema,
    response: aiActivitySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  activity(@Req() req: Request, @Param('jobId') jobId: string) {
    return this.jobs.activity(authzContext(req), jobId);
  }

  @Post(':jobId/cancel')
  @HttpCode(200)
  @RequirePermission('job.cancel', { resource: JOB })
  @Endpoint({
    summary: 'Stop the job (a waiting job ends at once, a running one within seconds)',
    tags: ['jobs'],
    params: orgJobParamsSchema,
    response: jobSummarySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'INVALID_STATE_TRANSITION'],
  })
  cancel(@Req() req: Request, @Param('jobId') jobId: string) {
    return this.jobs.cancel(authzContext(req), jobId);
  }

  @Get(':jobId/events')
  @RequirePermission('job.view', { resource: JOB })
  @Endpoint({
    summary: 'Live job changes (Server-Sent Events: `job` events with the job summary)',
    tags: ['jobs'],
    params: orgJobParamsSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  async events(@Req() req: Request, @Param('jobId') jobId: string, @Res() res: Response) {
    await this.jobs.streamJob(authzContext(req), jobId, res);
  }
}

@Controller('orgs/:orgId/job-events')
export class OrgJobEventsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  @RequirePermission('organization.update')
  @Endpoint({
    summary: 'Live changes of every AI job of the organization (Server-Sent Events)',
    tags: ['jobs'],
    params: orgParams,
    errors: ['PERMISSION_DENIED'],
  })
  events(@Req() req: Request, @Res() res: Response) {
    this.jobs.streamOrganization(authzContext(req), res);
  }
}

@Controller('orgs/:orgId/designs/:designId')
export class DesignJobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get('jobs')
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Jobs of a design, newest first',
    tags: ['jobs'],
    params: designParamsSchema,
    query: jobListQuerySchema,
    response: jobListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Param('designId') designId: string, @Query() q: ListQuery) {
    return this.jobs.listForDesign(authzContext(req), designId, opts(q));
  }

  @Get('job-events')
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Live changes of the jobs of a design (Server-Sent Events)',
    tags: ['jobs'],
    params: designParamsSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  async events(@Req() req: Request, @Param('designId') designId: string, @Res() res: Response) {
    await this.jobs.streamDesign(authzContext(req), designId, res);
  }
}
