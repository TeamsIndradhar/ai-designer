import {
  createLibraryItemRequestSchema,
  libraryItemListQuerySchema,
  libraryItemListResponseSchema,
  libraryItemParamsSchema,
  libraryItemSchema,
  orgIdParamsSchema,
  updateLibraryItemRequestSchema,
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

import { LibraryItemsService } from './library-items.service.js';

const ITEM = { type: 'library_item', param: 'itemId' };

/** Photo, fabric and material libraries (ADR-125). Everyone who sees designs uses them. */
@Controller('orgs/:orgId/library-items')
export class LibraryItemsController {
  constructor(private readonly items: LibraryItemsService) {}

  @Get()
  @RequirePermission('design.view')
  @Endpoint({
    summary: 'Saved photos, sketches, fabrics and materials (newest first)',
    tags: ['library'],
    params: orgIdParamsSchema,
    query: libraryItemListQuerySchema,
    response: libraryItemListResponseSchema,
    errors: ['PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Query() query: z.output<typeof libraryItemListQuerySchema>) {
    return this.items.list(authzContext(req), query);
  }

  @Post()
  @Idempotent()
  @RequirePermission('artifact.create')
  @Endpoint({
    summary: 'Save a picture or a material to its library',
    tags: ['library'],
    params: orgIdParamsSchema,
    body: createLibraryItemRequestSchema,
    response: libraryItemSchema,
    successStatus: 201,
    errors: ['PERMISSION_DENIED', 'VALIDATION_FAILED', 'NOT_FOUND'],
  })
  create(@Req() req: Request, @Body() body: z.output<typeof createLibraryItemRequestSchema>) {
    return this.items.create(authzContext(req), body);
  }

  @Patch(':itemId')
  @RequirePermission('artifact.edit', { resource: ITEM })
  @Endpoint({
    summary: 'Rename an entry or change its details (designs keep the copy they made)',
    tags: ['library'],
    params: libraryItemParamsSchema,
    body: updateLibraryItemRequestSchema,
    response: libraryItemSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  update(
    @Req() req: Request,
    @Param('itemId') itemId: string,
    @Body() body: z.output<typeof updateLibraryItemRequestSchema>,
  ) {
    return this.items.update(authzContext(req), itemId, body);
  }

  @Delete(':itemId')
  @HttpCode(204)
  @RequirePermission('artifact.edit', { resource: ITEM })
  @Endpoint({
    summary: 'Remove an entry (the picture stays in Files and in designs)',
    tags: ['library'],
    params: libraryItemParamsSchema,
    successStatus: 204,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  async remove(@Req() req: Request, @Param('itemId') itemId: string) {
    await this.items.remove(authzContext(req), itemId);
  }
}
