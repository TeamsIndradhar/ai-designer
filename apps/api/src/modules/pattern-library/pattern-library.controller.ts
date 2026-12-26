import {
  orgIdParamsSchema,
  patternLibraryItemDetailSchema,
  patternLibraryItemParamsSchema,
  patternLibraryItemSchema,
  patternLibraryListQuerySchema,
  patternLibraryPageSchema,
  savePatternLibraryItemSchema,
  similarPatternsRequestSchema,
  similarPatternsResponseSchema,
  updatePatternLibraryItemSchema,
} from '@ai-designer/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Idempotent } from '../../platform/idempotency/idempotent.decorator.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { PatternLibraryService } from './pattern-library.service.js';

const ITEM = { type: 'pattern_library_item', param: 'itemId' };

/**
 * Pattern library (ADR-078). Reading and saving privately follow the library permissions
 * (`artifact.view` / `artifact.create`); sharing with the organization needs `artifact.publish`;
 * private items are only ever visible to their owner (404 for everyone else).
 */
@Controller('orgs/:orgId/pattern-library')
export class PatternLibraryController {
  constructor(private readonly library: PatternLibraryService) {}

  @Get()
  @RequirePermission('artifact.view')
  @Endpoint({
    summary: 'Search the pattern library: shared items and your private ones',
    tags: ['pattern-library'],
    params: orgIdParamsSchema,
    query: patternLibraryListQuerySchema,
    response: patternLibraryPageSchema,
    errors: ['PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Query() query: z.output<typeof patternLibraryListQuerySchema>) {
    return this.library.list(authzContext(req), query);
  }

  @Post()
  @Idempotent()
  @RequirePermission('artifact.create')
  @Endpoint({
    summary: 'Save a garment or a part (private, or shared with the organization)',
    tags: ['pattern-library'],
    params: orgIdParamsSchema,
    body: savePatternLibraryItemSchema,
    response: patternLibraryItemSchema,
    successStatus: 201,
    errors: ['PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  save(@Req() req: Request, @Body() body: z.output<typeof savePatternLibraryItemSchema>) {
    return this.library.save(authzContext(req), body);
  }

  @Post('similar')
  @HttpCode(200)
  @RequirePermission('artifact.view')
  @Endpoint({
    summary: 'Saved patterns most like a pattern spec (for reuse instead of generating)',
    tags: ['pattern-library'],
    params: orgIdParamsSchema,
    body: similarPatternsRequestSchema,
    response: similarPatternsResponseSchema,
    errors: ['PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  similar(@Req() req: Request, @Body() body: z.output<typeof similarPatternsRequestSchema>) {
    return this.library.similar(authzContext(req), body);
  }

  @Get(':itemId')
  @RequirePermission('artifact.view', { resource: ITEM })
  @Endpoint({
    summary: 'One library item with its pieces',
    tags: ['pattern-library'],
    params: patternLibraryItemParamsSchema,
    response: patternLibraryItemDetailSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('itemId') itemId: string) {
    return this.library.get(authzContext(req), itemId);
  }

  @Post(':itemId/use')
  @HttpCode(200)
  @RequirePermission('artifact.view', { resource: ITEM })
  @Endpoint({
    summary: 'Take a library item into a design (counts the use, returns its pieces)',
    tags: ['pattern-library'],
    params: patternLibraryItemParamsSchema,
    response: patternLibraryItemDetailSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  use(@Req() req: Request, @Param('itemId') itemId: string) {
    return this.library.useItem(authzContext(req), itemId);
  }

  @Patch(':itemId')
  @RequirePermission('artifact.create', { resource: ITEM })
  @Endpoint({
    summary: 'Rename, describe or tag an item (its author or a library editor)',
    tags: ['pattern-library'],
    params: patternLibraryItemParamsSchema,
    body: updatePatternLibraryItemSchema,
    response: patternLibraryItemSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  update(
    @Req() req: Request,
    @Param('itemId') itemId: string,
    @Body() body: z.output<typeof updatePatternLibraryItemSchema>,
  ) {
    return this.library.update(authzContext(req), itemId, body);
  }

  @Post(':itemId/share')
  @HttpCode(200)
  @RequirePermission('artifact.publish', { resource: ITEM })
  @Endpoint({
    summary: 'Share a private item with everyone in the organization',
    tags: ['pattern-library'],
    params: patternLibraryItemParamsSchema,
    response: patternLibraryItemSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  share(@Req() req: Request, @Param('itemId') itemId: string) {
    return this.library.share(authzContext(req), itemId);
  }

  @Delete(':itemId')
  @HttpCode(204)
  @RequirePermission('artifact.create', { resource: ITEM })
  @Endpoint({
    summary: 'Remove an item from the library (its author or a library editor)',
    tags: ['pattern-library'],
    params: patternLibraryItemParamsSchema,
    successStatus: 204,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  async remove(@Req() req: Request, @Param('itemId') itemId: string) {
    await this.library.remove(authzContext(req), itemId);
  }
}
