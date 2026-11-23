import {
  designOperationSchema,
  designParamsSchema,
  operationListQuerySchema,
  operationListResponseSchema,
  operationParamsSchema,
  restoreSavePointRequestSchema,
  savePointParamsSchema,
  submitOperationRequestSchema,
  submitOperationResponseSchema,
  undoHistoryResponseSchema,
  validateOperationRequestSchema,
  validateOperationResponseSchema,
} from '@ai-designer/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Idempotent } from '../../platform/idempotency/idempotent.decorator.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { OperationsService } from './operations.service.js';

const DESIGN = { type: 'design', param: 'designId' };
const OPERATION = { type: 'operation', param: 'operationId' };

@Controller('orgs/:orgId/designs/:designId/operations')
export class DesignOperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Post()
  @Idempotent()
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary:
      'Submit a design operation (or batch / revert) against the working copy version you saw',
    tags: ['operations'],
    params: designParamsSchema,
    body: submitOperationRequestSchema,
    response: submitOperationResponseSchema,
    successStatus: 201,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'VALIDATION_BLOCKED',
      'UNSUPPORTED_CAPABILITY',
      'CONCURRENT_MODIFICATION',
      'INVALID_STATE_TRANSITION',
      'NO_CHANGES',
      'CONFLICT',
    ],
  })
  submit(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof submitOperationRequestSchema>,
  ) {
    const key = req.header('idempotency-key');
    return this.operations.submit(authzContext(req), designId, body, key ?? undefined);
  }

  @Post('validate')
  @HttpCode(200)
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary:
      'Dry run: would this operation apply? (findings, strategy, resulting patch; nothing stored)',
    tags: ['operations'],
    params: designParamsSchema,
    body: validateOperationRequestSchema,
    response: validateOperationResponseSchema,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'CONCURRENT_MODIFICATION',
      'NO_CHANGES',
      'CONFLICT',
    ],
  })
  validate(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof validateOperationRequestSchema>,
  ) {
    return this.operations.validate(authzContext(req), designId, body);
  }

  @Get('undo-history')
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'My steps since the last commit, to rebuild undo after a reload (R2)',
    tags: ['operations'],
    params: designParamsSchema,
    response: undoHistoryResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  undoHistory(@Req() req: Request, @Param('designId') designId: string) {
    return this.operations.undoHistory(authzContext(req), designId);
  }

  @Get()
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Operation history of a design (newest first)',
    tags: ['operations'],
    params: designParamsSchema,
    query: operationListQuerySchema,
    response: operationListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  history(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Query() query: z.output<typeof operationListQuerySchema>,
  ) {
    return this.operations.history(authzContext(req), designId, query);
  }
}

@Controller('orgs/:orgId/operations/:operationId')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get()
  @RequirePermission('design.view', { resource: OPERATION })
  @Endpoint({
    summary: 'One design operation with its provenance',
    tags: ['operations'],
    params: operationParamsSchema,
    response: designOperationSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('operationId') operationId: string) {
    return this.operations.get(authzContext(req), operationId);
  }
}

/** Restoring a save point (R2, ADR-094) is a design operation, so it lives here. */
@Controller('orgs/:orgId/designs/:designId/save-points/:savePointId/restore')
export class SavePointRestoreController {
  constructor(private readonly operations: OperationsService) {}

  @Post()
  @HttpCode(200)
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary:
      'Restore a save point: keep the current state as an automatic save point, then replace the working copy (one undoable operation)',
    tags: ['operations'],
    params: savePointParamsSchema,
    body: restoreSavePointRequestSchema,
    response: submitOperationResponseSchema,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'VALIDATION_BLOCKED',
      'CONCURRENT_MODIFICATION',
      'NO_CHANGES',
    ],
  })
  restore(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Param('savePointId') savePointId: string,
    @Body() body: z.output<typeof restoreSavePointRequestSchema>,
  ) {
    return this.operations.restoreSavePoint(authzContext(req), designId, savePointId, body);
  }
}
