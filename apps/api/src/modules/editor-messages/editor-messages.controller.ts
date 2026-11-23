import {
  createEditorMessageRequestSchema,
  designParamsSchema,
  editorMessageHistoryRequestSchema,
  editorMessageListResponseSchema,
  editorMessageParamsSchema,
  editorMessageSchema,
  updateEditorMessageRequestSchema,
} from '@ai-designer/contracts';
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { EditorMessagesService } from './editor-messages.service.js';

const DESIGN = { type: 'design', param: 'designId' };

@Controller('orgs/:orgId/designs/:designId/messages')
export class EditorMessagesController {
  constructor(private readonly messages: EditorMessagesService) {}

  @Get()
  @RequirePermission('design.view', { resource: DESIGN })
  @Endpoint({
    summary: "The editor's messages for a design (questions, warnings, notes), newest first",
    tags: ['designs'],
    params: designParamsSchema,
    response: editorMessageListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  list(@Req() req: Request, @Param('designId') designId: string) {
    return this.messages.list(authzContext(req), designId);
  }

  @Post()
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary: 'Record an editor message (the same id twice records it once)',
    tags: ['designs'],
    params: designParamsSchema,
    body: createEditorMessageRequestSchema,
    response: editorMessageSchema,
    successStatus: 201,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  create(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof createEditorMessageRequestSchema>,
  ) {
    return this.messages.create(authzContext(req), designId, body);
  }

  @Post('history')
  @HttpCode(200)
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary: 'Undo/redo of editor changes: withdraw or reopen the messages they raised or answered',
    tags: ['designs'],
    params: designParamsSchema,
    body: editorMessageHistoryRequestSchema,
    response: editorMessageListResponseSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  history(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Body() body: z.output<typeof editorMessageHistoryRequestSchema>,
  ) {
    return this.messages.history(authzContext(req), designId, body);
  }

  @Patch(':messageId')
  @RequirePermission('design.edit', { resource: DESIGN })
  @Endpoint({
    summary: 'Answer, dismiss or reopen an editor message',
    tags: ['designs'],
    params: editorMessageParamsSchema,
    body: updateEditorMessageRequestSchema,
    response: editorMessageSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED'],
  })
  update(
    @Req() req: Request,
    @Param('designId') designId: string,
    @Param('messageId') messageId: string,
    @Body() body: z.output<typeof updateEditorMessageRequestSchema>,
  ) {
    return this.messages.update(authzContext(req), designId, messageId, body);
  }
}
