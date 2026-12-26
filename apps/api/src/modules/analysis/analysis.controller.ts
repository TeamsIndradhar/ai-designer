import {
  aiActivitySchema,
  analysisParamsSchema,
  analysisSchema,
  changePromptDesignRequestSchema,
  chooseFabricSuggestionRequestSchema,
  chooseSketchDesignRequestSchema,
  createAnalysisRequestSchema,
  createDesignFromAnalysisRequestSchema,
  createDesignFromAnalysisResponseSchema,
  createBlockDesignRequestSchema,
  createBlockDesignResponseSchema,
  projectParamsSchema,
} from '@ai-designer/contracts';
import { Body, Controller, HttpCode, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';

import { authzContext } from '../../platform/authz/authorizer.js';
import { RequirePermission } from '../../platform/authz/decorators.js';
import { Idempotent } from '../../platform/idempotency/idempotent.decorator.js';
import { Endpoint } from '../../platform/validation/endpoint.js';

import { AnalysisService } from './analysis.service.js';

const PROJECT = { type: 'project', param: 'projectId' };
const ANALYSIS = { type: 'analysis', param: 'analysisId' };

@Controller('orgs/:orgId/projects/:projectId/analyses')
export class ProjectAnalysesController {
  constructor(private readonly analyses: AnalysisService) {}

  @Post()
  @Idempotent()
  @RequirePermission('design.generate', { resource: PROJECT })
  @Endpoint({
    summary: 'AnalyzeDesign: queue the AI design analyzer on uploaded images (ADR-056)',
    tags: ['ai-studio'],
    params: projectParamsSchema,
    body: createAnalysisRequestSchema,
    response: analysisSchema,
    successStatus: 201,
    errors: [
      'NOT_FOUND',
      'PERMISSION_DENIED',
      'VALIDATION_FAILED',
      'UNSUPPORTED_CAPABILITY',
      'QUOTA_EXCEEDED',
      'INVALID_STATE_TRANSITION',
    ],
  })
  create(
    @Req() req: Request,
    @Param('projectId') projectId: string,
    @Body() body: z.output<typeof createAnalysisRequestSchema>,
  ) {
    return this.analyses.create(authzContext(req), projectId, body);
  }
}

@Controller('orgs/:orgId/analyses/:analysisId')
export class AnalysesController {
  constructor(private readonly analyses: AnalysisService) {}

  @Get('activity')
  @RequirePermission('design.view', { resource: ANALYSIS })
  @Endpoint({
    summary:
      'What the AI is doing for this design analysis: progress and every call (prompt, pictures, answer)',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    response: aiActivitySchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  activity(@Req() req: Request, @Param('analysisId') analysisId: string) {
    return this.analyses.activity(authzContext(req), analysisId);
  }

  @Post('stop')
  @HttpCode(200)
  @RequirePermission('design.generate', { resource: ANALYSIS })
  @Endpoint({
    summary: 'Stop the AI working on this design analysis',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    response: analysisSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'INVALID_STATE_TRANSITION'],
  })
  stop(@Req() req: Request, @Param('analysisId') analysisId: string) {
    return this.analyses.stop(authzContext(req), analysisId);
  }

  @Get()
  @RequirePermission('design.view', { resource: ANALYSIS })
  @Endpoint({
    summary: 'One design analysis with its progress and result',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    response: analysisSchema,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED'],
  })
  get(@Req() req: Request, @Param('analysisId') analysisId: string) {
    return this.analyses.get(authzContext(req), analysisId);
  }

  @Post('design')
  @Idempotent()
  @RequirePermission('design.create', { resource: ANALYSIS })
  @Endpoint({
    summary:
      'CreateDesignFromAnalysis: build the structured design from the reviewed analysis; saves fabrics and new components to the library',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    body: createDesignFromAnalysisRequestSchema,
    response: createDesignFromAnalysisResponseSchema,
    successStatus: 201,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED', 'INVALID_STATE_TRANSITION'],
  })
  createDesign(
    @Req() req: Request,
    @Param('analysisId') analysisId: string,
    @Body() body: z.output<typeof createDesignFromAnalysisRequestSchema>,
  ) {
    return this.analyses.createDesign(authzContext(req), analysisId, body);
  }

  @Post('fabric-choice')
  @Idempotent()
  @RequirePermission('design.generate', { resource: ANALYSIS })
  @Endpoint({
    summary:
      'From a fabric (ADR-066): design the chosen suggestion — the AI draws it in the fabric, makes its line sketch and reads it',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    body: chooseFabricSuggestionRequestSchema,
    response: analysisSchema,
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
  chooseFabricSuggestion(
    @Req() req: Request,
    @Param('analysisId') analysisId: string,
    @Body() body: z.output<typeof chooseFabricSuggestionRequestSchema>,
  ) {
    return this.analyses.chooseFabricSuggestion(authzContext(req), analysisId, body);
  }

  @Post('prompt-change')
  @Idempotent()
  @RequirePermission('design.generate', { resource: ANALYSIS })
  @Endpoint({
    summary:
      'From a prompt (ADR-129): another prompt changes one of the pictures drawn so far; every version is kept',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    body: changePromptDesignRequestSchema,
    response: analysisSchema,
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
  changePromptDesign(
    @Req() req: Request,
    @Param('analysisId') analysisId: string,
    @Body() body: z.output<typeof changePromptDesignRequestSchema>,
  ) {
    return this.analyses.changePromptDesign(authzContext(req), analysisId, body);
  }

  @Post('design-choice')
  @Idempotent()
  @RequirePermission('design.generate', { resource: ANALYSIS })
  @Endpoint({
    summary:
      'From a design sheet (ADR-103): read the chosen design — its part of the image is cut out and read like any sketch',
    tags: ['ai-studio'],
    params: analysisParamsSchema,
    body: chooseSketchDesignRequestSchema,
    response: analysisSchema,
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
  chooseSketchDesign(
    @Req() req: Request,
    @Param('analysisId') analysisId: string,
    @Body() body: z.output<typeof chooseSketchDesignRequestSchema>,
  ) {
    return this.analyses.chooseSketchDesign(authzContext(req), analysisId, body);
  }
}

/** Start a pattern from garment blocks, without a sketch (ADR-073). */
@Controller('orgs/:orgId/projects/:projectId/block-designs')
export class BlockDesignsController {
  constructor(private readonly analyses: AnalysisService) {}

  @Post()
  @Idempotent()
  @RequirePermission('design.create', { resource: PROJECT })
  @Endpoint({
    summary:
      'CreateBlockDesign: draft the chosen garment(s) for a wearer and size and open them as a pattern-first design (no AI)',
    tags: ['ai-studio'],
    params: projectParamsSchema,
    body: createBlockDesignRequestSchema,
    response: createBlockDesignResponseSchema,
    successStatus: 201,
    errors: ['NOT_FOUND', 'PERMISSION_DENIED', 'VALIDATION_FAILED', 'INVALID_STATE_TRANSITION'],
  })
  create(
    @Req() req: Request,
    @Param('projectId') projectId: string,
    @Body() body: z.output<typeof createBlockDesignRequestSchema>,
  ) {
    return this.analyses.createBlockDesign(authzContext(req), projectId, body);
  }
}
