import {
  createSavePointRequestSchema,
  designParamsSchema,
  renameSavePointRequestSchema,
  savePointDetailSchema,
  savePointListResponseSchema,
  savePointParamsSchema,
  savePointSchema,
} from '@ai-designer/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { SavePointsService } from './save-points.service.js';

const DESIGN = { type: 'design', param: 'designId' };
const ERRORS = ['NOT_FOUND', 'PERMISSION_DENIED'] as const;

/** Save points of a design (owner request R2, ADR-094). Restoring is in the operations module. */
@Controller('orgs/:orgId/designs/:designId/save-points')
export class SavePointsController {
  constructor(private readonly savePoints: SavePointsService) {}

  @Get()
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Save points of a design, newest first (without their states)',
    tags: ['designs'],
    params: designParamsSchema,
    response: savePointListResponseSchema,
    errors: [...ERRORS],
  })
  list(@Req() req: Request, @Param('designId') designId: string) {
    return this.savePoints.list(authzContext(req), designId);
  }

  @Post()
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary:
      'Make a save point of the working copy as stored (the same id twice makes it once; an automatic one equal to the newest is not repeated)',
    tags: ['designs'],
    params: designParamsSchema,
    body: createSavePointRequestSchema,
    response: savePointSchema,
    successStatus: 201,
    errors: [...ERRORS, 'VALIDATION_FAILED', 'INVALID_STATE_TRANSITION'],
  })
  create(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof createSavePointRequestSchema>,
  ) {
    return this.savePoints.create(authzContext(req), designId, body);
  }

  @Get(':savePointId')
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'A save point with the design state it holds',
    tags: ['designs'],
    params: savePointParamsSchema,
    response: savePointDetailSchema,
    errors: [...ERRORS],
  })
  get(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Param('savePointId') savePointId: string,
  ) {
    return this.savePoints.get(authzContext(req), designId, savePointId);
  }

  @Patch(':savePointId')
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary: 'Rename a save point',
    tags: ['designs'],
    params: savePointParamsSchema,
    body: renameSavePointRequestSchema,
    response: savePointSchema,
    errors: [...ERRORS, 'VALIDATION_FAILED'],
  })
  rename(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Param('savePointId') savePointId: string,
    @Body() body: z.output<typeof renameSavePointRequestSchema>,
  ) {
    return this.savePoints.rename(authzContext(req), designId, savePointId, body.name);
  }

  @Delete(':savePointId')
  @HttpCode(204)
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary: 'Delete a save point',
    tags: ['designs'],
    params: savePointParamsSchema,
    successStatus: 204,
    errors: [...ERRORS],
  })
  async remove(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Param('savePointId') savePointId: string,
  ) {
    await this.savePoints.remove(authzContext(req), designId, savePointId);
  }
}
