import {
  aiActivitySchema,
  conversationListResponseSchema,
  createPatternEditRequestSchema,
  decidePatternEditRequestSchema,
  designParamsSchema,
  patternEditListQuerySchema,
  patternEditListResponseSchema,
  patternEditParamsSchema,
  patternEditSchema,
} from '@ai-designer/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Idempotent } from '../../platform/idempotency/idempotent.decorator.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { PatternEditsService } from './pattern-edits.service.js';

const DESIGN = { type: 'design', param: 'designId' };
const EDIT = { type: 'pattern_edit', param: 'editId' };

@Controller('orgs/:orgId/designs/:designId/pattern-edits')
export class DesignPatternEditsController {
  constructor(private readonly edits: PatternEditsService) {}

  @Post()
  @Idempotent()
  @RequirePermission('design.generate', { resource: DESIGN })
  @Endpoint({
    summary: 'ApplySketch: the AI turns sketch markups on the pattern into proposed piece changes',
    tags: ['ai-studio'],
    params: designParamsSchema,
    body: createPatternEditRequestSchema,
    response: patternEditSchema,
    successStatus: 201,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'INVALID_STATE_TRANSITION',
      'UNSUPPORTED_CAPABILITY',
      'QUOTA_EXCEEDED',
    ],
  })
  create(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof createPatternEditRequestSchema>,
  ) {
    return this.edits.create(authzContext(req), designId, body);
  }

  @Get()
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary:
      'Sketch-to-pattern changes of a design, or the messages of one conversation (newest first)',
    tags: ['ai-studio'],
    params: designParamsSchema,
    query: patternEditListQuerySchema,
    response: patternEditListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  list(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Query() query: z.output<typeof patternEditListQuerySchema>,
  ) {
    return this.edits.list(authzContext(req), designId, query.conversationId);
  }

  @Get('conversations')
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: 'Conversations with the AI about a design (the one written in last first)',
    tags: ['ai-studio'],
    params: designParamsSchema,
    response: conversationListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  conversations(@Req() req: Request, @Param('designId') designId: string) {
    return this.edits.conversations(authzContext(req), designId);
  }
}

@Controller('orgs/:orgId/pattern-edits/:editId')
export class PatternEditsController {
  constructor(private readonly edits: PatternEditsService) {}

  @Get()
  @RequirePermission('design.view', { resource: EDIT })
  @Endpoint({
    summary: 'One sketch-to-pattern change (poll until it is ready)',
    tags: ['ai-studio'],
    params: patternEditParamsSchema,
    response: patternEditSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('editId') editId: string) {
    return this.edits.get(authzContext(req), editId);
  }

  @Get('activity')
  @RequirePermission('design.view', { resource: EDIT })
  @Endpoint({
    summary:
      'What the AI is doing for this change: progress and every call (prompt, pictures, answer)',
    tags: ['ai-studio'],
    params: patternEditParamsSchema,
    response: aiActivitySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  activity(@Req() req: Request, @Param('editId') editId: string) {
    return this.edits.activity(authzContext(req), editId);
  }

  @Post('stop')
  @HttpCode(200)
  @RequirePermission('design.generate', { resource: EDIT })
  @Endpoint({
    summary: 'Stop the AI working on this change',
    tags: ['ai-studio'],
    params: patternEditParamsSchema,
    response: patternEditSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'INVALID_STATE_TRANSITION'],
  })
  stop(@Req() req: Request, @Param('editId') editId: string) {
    return this.edits.stop(authzContext(req), editId);
  }

  @Post('decision')
  @HttpCode(200)
  @RequirePermission('design.edit', { resource: EDIT })
  @Endpoint({
    summary: 'Record whether the proposal was applied to the design or discarded',
    tags: ['ai-studio'],
    params: patternEditParamsSchema,
    body: decidePatternEditRequestSchema,
    response: patternEditSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED', 'INVALID_STATE_TRANSITION'],
  })
  decide(
    @Req() req: Request,
    @Param('editId') editId: string,
    @Body() body: z.output<typeof decidePatternEditRequestSchema>,
  ) {
    return this.edits.decide(authzContext(req), editId, body.decision);
  }
}
