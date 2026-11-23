import {
  aiActivitySchema,
  createLookRequestSchema,
  designParamsSchema,
  lookListResponseSchema,
  lookParamsSchema,
  lookSchema,
  updateLookRequestSchema,
} from '@ai-designer/contracts';
import { Body, Controller, HttpCode, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Idempotent } from '../../platform/idempotency/idempotent.decorator.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { LooksService } from './looks.service.js';

const DESIGN = { type: 'design', param: 'designId' };
const LOOK = { type: 'look', param: 'lookId' };

@Controller('orgs/:orgId/designs/:designId/looks')
export class DesignLooksController {
  constructor(private readonly looks: LooksService) {}

  @Post()
  @Idempotent()
  @RequirePermission('design.generate', { resource: DESIGN })
  @Endpoint({
    summary:
      'PreviewLook: draw the garment from the patterns of a committed revision (front, back, left, right)',
    tags: ['ai-studio'],
    params: designParamsSchema,
    body: createLookRequestSchema,
    response: lookSchema,
    successStatus: 201,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'REVISION_NOT_FOUND',
      'INTEGRITY_CHECK_FAILED',
      'INVALID_STATE_TRANSITION',
      'UNSUPPORTED_CAPABILITY',
      'QUOTA_EXCEEDED',
    ],
  })
  create(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof createLookRequestSchema>,
  ) {
    return this.looks.create(authzContext(req), designId, body);
  }

  @Get()
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Look previews of a design (newest first)',
    tags: ['ai-studio'],
    params: designParamsSchema,
    response: lookListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Param('designId') designId: string) {
    return this.looks.list(authzContext(req), designId);
  }
}

@Controller('orgs/:orgId/looks/:lookId')
export class LooksController {
  constructor(private readonly looks: LooksService) {}

  @Get('activity')
  @RequirePermission('design.view', { resource: LOOK })
  @Endpoint({
    summary:
      'What the AI is doing for this look preview: progress and every call (prompt, pictures, answer)',
    tags: ['ai-studio'],
    params: lookParamsSchema,
    response: aiActivitySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  activity(@Req() req: Request, @Param('lookId') lookId: string) {
    return this.looks.activity(authzContext(req), lookId);
  }

  @Post('stop')
  @HttpCode(200)
  @RequirePermission('design.generate', { resource: LOOK })
  @Endpoint({
    summary: 'Stop the AI working on this look preview',
    tags: ['ai-studio'],
    params: lookParamsSchema,
    response: lookSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'INVALID_STATE_TRANSITION'],
  })
  stop(@Req() req: Request, @Param('lookId') lookId: string) {
    return this.looks.stop(authzContext(req), lookId);
  }

  @Get()
  @RequirePermission('design.view', { resource: LOOK })
  @Endpoint({
    summary: 'One look preview',
    tags: ['ai-studio'],
    params: lookParamsSchema,
    response: lookSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('lookId') lookId: string) {
    return this.looks.get(authzContext(req), lookId);
  }

  @Patch()
  @RequirePermission('design.edit', { resource: LOOK })
  @Endpoint({
    summary: 'Use this look in the tech pack (the design’s other looks stop being used)',
    tags: ['ai-studio'],
    params: lookParamsSchema,
    body: updateLookRequestSchema,
    response: lookSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'INVALID_STATE_TRANSITION'],
  })
  update(
    @Req() req: Request,
    @Param('lookId') lookId: string,
    @Body() _body: z.output<typeof updateLookRequestSchema>,
  ) {
    return this.looks.useInTechPack(authzContext(req), lookId);
  }
}
