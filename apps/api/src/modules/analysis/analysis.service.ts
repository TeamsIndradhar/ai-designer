import {
  type AiActivity,
  type Analysis,
  type changePromptDesignRequestSchema,
  type chooseFabricSuggestionRequestSchema,
  type chooseSketchDesignRequestSchema,
  type createAnalysisRequestSchema,
  type createBlockDesignRequestSchema,
  type createDesignFromAnalysisRequestSchema,
  DisplayIdPrefixes,
  JobKinds,
} from '@ai-designer/contracts';
import { newId, nextDisplayId, Prisma } from '@ai-designer/db';
import {
  type AnalysisResult,
  buildDesignState,
  type ComponentDecision,
  type FabricChoice,
  type FabricSuggestions,
  type InputRole,
  libraryCategoryOf,
  normalizedAttributes,
  type PromptDesign,
  type SketchAnalysis,
  type SketchSheet,
  type SourceImage,
  promptChat,
  wearerSaid,
} from '@ai-designer/design-ai';
import {
  patternSpecSchema,
  type PropertyValue,
  validateDesignState,
} from '@ai-designer/garment-model';
import {
  applyLibraryItem,
  draftPattern,
  type FabricLook,
  patternDesignState,
  withFabricSurface,
} from '@ai-designer/pattern-model';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';

import { AuditService } from '../../platform/audit/audit.service.js';
import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { ResourceResolverRegistry } from '../../platform/authz/resource-resolvers.js';
import { AppError } from '../../platform/errors/app-error.js';
import { JobSubjectRegistry } from '../../platform/jobs/job-subjects.js';
import { JobService } from '../../platform/jobs/job.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AiActivityService } from '../ai/ai-activity.service.js';
import { AiUsageService } from '../ai/ai-usage.service.js';
import { ArtifactsService } from '../artifacts/artifacts.service.js';
import { AssetsService } from '../assets/assets.service.js';
import { DesignsService } from '../designs/designs.service.js';
import { PatternLibraryService } from '../pattern-library/pattern-library.service.js';
import { ProjectsService } from '../projects/projects.service.js';

type AnalysisRow = Prisma.DesignAnalysisGetPayload<object>;

/** Component types a fabric artifact may be used on. */
const FABRIC_TARGETS = [
  'garment_body',
  'front_body_panel',
  'back_body_panel',
  'sleeve',
  'cuff',
  'collar',
  'collar_stand',
  'placket',
  'pocket',
  'yoke',
  'waistband',
  'skirt_panel',
  'leg_panel',
  'hood',
  'lining',
  'facing',
  'neckline',
  'custom',
];

const aiProperty = (value: string, analysisId: string): PropertyValue => ({
  value,
  unit: null,
  status: 'inferred',
  sourceType: 'ai_interpretation',
  sourceRefs: [
    { sourceType: 'ai_interpretation', entityId: analysisId, revisionId: null, note: null },
  ],
  confidence: null,
  reviewRequired: true,
  confirmedBy: null,
  confirmedAt: null,
});

/**
 * Component 1 — AI design analyzer (ADR-056). Owns `design_analyses`. Creating an analysis queues a
 * durable job (worker: decomposition, library matching, detail pass, crops); the user reviews the
 * result and creates a design from it — fabrics and new components are saved to the library then.
 */
@Injectable()
export class AnalysisService implements OnModuleInit {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jobs: JobService,
    private readonly resolvers: ResourceResolverRegistry,
    private readonly assets: AssetsService,
    private readonly projects: ProjectsService,
    private readonly designs: DesignsService,
    private readonly artifacts: ArtifactsService,
    private readonly ai: AiUsageService,
    private readonly activityOf: AiActivityService,
    private readonly jobSubjects: JobSubjectRegistry,
    private readonly library: PatternLibraryService,
  ) {}

  onModuleInit(): void {
    this.jobSubjects.register('design_analysis', {
      resourceType: 'analysis',
      stop: (ctx, id) => this.stop(ctx, id),
    });
    this.resolvers.register('analysis', {
      label: 'Analysis',
      organizationOf: async (id) =>
        (
          await this.prisma.designAnalysis.findFirst({
            where: { id },
            select: { organizationId: true },
          })
        )?.organizationId ?? null,
      governedBy: async (id) => {
        const row = await this.prisma.designAnalysis.findFirst({
          where: { id },
          select: { projectId: true },
        });
        return row ? { type: 'project', id: row.projectId } : null;
      },
    });
  }

  async create(
    ctx: AuthzContext,
    projectId: string,
    body: z.output<typeof createAnalysisRequestSchema>,
  ): Promise<Analysis> {
    await this.projects.requireWorkable(ctx.organizationId, projectId);
    const inputs: { assetId: string; role: string; fileName: string | null }[] = [];
    for (const input of body.inputs) {
      const asset = await this.assets.get(ctx, input.assetId);
      if (
        asset.status !== 'ready' ||
        !asset.mediaType ||
        !/^image\/(png|jpeg|webp)$/.test(asset.mediaType)
      )
        throw new AppError(
          'VALIDATION_FAILED',
          'Every input must be a PNG, JPEG or WebP image that finished uploading',
          {
            issues: [
              {
                path: 'inputs',
                message: `${asset.fileName ?? asset.displayId} is not a ready image`,
                code: 'asset_not_ready',
              },
            ],
          },
        );
      inputs.push({ assetId: asset.id, role: input.role, fileName: asset.fileName });
    }
    const max = { sketch: 4, photo: 4, fabric: 3, images: 10, prompt: 0 }[body.mode];
    if (body.inputs.length > max)
      throw new AppError(
        'VALIDATION_FAILED',
        body.mode === 'prompt'
          ? 'A design from a prompt takes no images'
          : body.mode === 'fabric'
            ? 'Upload one fabric (and up to 2 more photos of it)'
            : `Upload one ${body.mode === 'photo' ? 'photo' : 'sketch'} (and up to 3 more views of it)`,
        { issues: [{ path: 'inputs', message: 'Too many images', code: 'too_many' }] },
      );
    // AI calls: sketch = two reading passes (classify, checklist — ADR-061); photo = the line
    // sketch + the two passes; fabric = the reading and suggestions (the design is a later step).
    const [calls, operations] = {
      sketch: [2, ['image_analysis']] as const,
      photo: [3, ['image_generation', 'image_analysis']] as const,
      fabric: [1, ['image_analysis']] as const,
      prompt: body.promptOutput
        ? ([1, ['image_generation']] as const)
        : ([3, ['image_generation', 'image_analysis']] as const),
      images: [2, ['garment_reconstruction']] as const,
    }[body.mode];
    const provider = await this.ai.preflight(ctx, body.provider, calls, operations);
    const row = await this.prisma.$transaction(async (tx) => {
      const id = newId();
      const created = await tx.designAnalysis.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          projectId,
          displayId: await nextDisplayId(tx, ctx.organizationId, DisplayIdPrefixes.analysis),
          status: 'queued',
          stage: 'Waiting for the analyzer',
          inputs: inputs as unknown as Prisma.InputJsonValue,
          notes: body.notes ?? null,
          garmentHint: body.garmentHint ?? null,
          audience: body.audience ?? null,
          mode: body.mode,
          size: body.size ?? null,
          provider,
          // ADR-129: the user changes the picture prompt by prompt before anything is read.
          ...(body.mode === 'prompt' && body.promptOutput
            ? {
                result: {
                  mode: 'prompt_design',
                  output: body.promptOutput,
                  versions: [],
                  pending: { prompt: body.notes!, output: body.promptOutput, from: null },
                } satisfies PromptDesign as unknown as Prisma.InputJsonValue,
              }
            : {}),
          createdBy: ctx.userId,
        },
      });
      const job = await this.jobs.create(
        {
          kind: JobKinds.designAnalysis,
          payload: { analysisId: id },
          maxAttempts: 2,
          subject: { type: 'design_analysis', id },
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'analysis.requested',
          action: 'design.create',
          outcome: 'success',
          resourceType: 'analysis',
          resourceId: id,
          metadata: { projectId, provider, inputs: inputs.length, mode: body.mode },
        },
        tx,
      );
      return tx.designAnalysis.update({ where: { id: created.id }, data: { jobId: job.id } });
    });
    return this.view(row);
  }

  /** Progress, Stop state and every AI call of the run (ADR-088). */
  async activity(ctx: AuthzContext, analysisId: string): Promise<AiActivity> {
    const row = await this.aiRunRow(ctx, analysisId);
    return this.activityOf.activity(
      ctx.organizationId,
      { type: 'design_analysis', id: row.id },
      row,
    );
  }

  /** Stop (ADR-088): a waiting run ends at once, a running one within seconds. */
  async stop(ctx: AuthzContext, analysisId: string): Promise<Analysis> {
    const row = await this.aiRunRow(ctx, analysisId);
    if (row.status !== 'queued' && row.status !== 'running')
      throw new AppError('INVALID_STATE_TRANSITION', 'The AI is not working on this');
    const result = await this.activityOf.stop(ctx.organizationId, row.jobId);
    await this.prisma.$transaction(async (tx) => {
      if (result === 'stopped')
        await tx.designAnalysis.updateMany({
          where: { id: row.id, status: { in: ['queued', 'running'] } },
          data: {
            status: 'cancelled',
            stage: null,
            error: { message: 'Stopped by the designer', kind: 'cancelled' },
            completedAt: new Date(),
          },
        });
      else await tx.designAnalysis.update({ where: { id: row.id }, data: { stage: 'Stopping…' } });
      await this.audit.record(
        {
          eventType: 'analysis.stopped',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'analysis',
          resourceId: row.id,
          metadata: { projectId: row.projectId, was: row.status },
        },
        tx,
      );
    });
    return this.get(ctx, analysisId);
  }

  private async aiRunRow(ctx: AuthzContext, id: string) {
    const row = await this.prisma.designAnalysis.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw AppError.notFound('Analysis');
    return row;
  }

  async get(ctx: AuthzContext, analysisId: string): Promise<Analysis> {
    return this.view(await this.find(ctx, analysisId));
  }

  async createDesign(
    ctx: AuthzContext,
    analysisId: string,
    body: z.output<typeof createDesignFromAnalysisRequestSchema>,
  ) {
    const row = await this.find(ctx, analysisId);
    if (row.status !== 'succeeded' || !row.result)
      throw new AppError('INVALID_STATE_TRANSITION', 'The analysis has not finished', {
        status: row.status,
      });
    if (
      row.mode === 'sketch' ||
      row.mode === 'photo' ||
      row.mode === 'fabric' ||
      row.mode === 'prompt'
    ) {
      const kind = (row.result as { mode?: string }).mode;
      if (kind !== 'sketch')
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          kind === 'sketch_sheet'
            ? 'Choose one design of the sheet first'
            : kind === 'prompt_design'
              ? 'Confirm the picture first'
              : 'Choose a garment for the fabric first',
        );
      return this.createPatternDesign(ctx, row, body);
    }
    const result = row.result as unknown as AnalysisResult;
    const inputs = row.inputs as unknown as {
      assetId: string;
      role: string;
      fileName: string | null;
    }[];
    const crops = row.crops as unknown as Record<string, string>;
    const scope = ctx.permissions.has('artifact.publish') ? 'organization' : 'user';
    const notes: string[] = [];
    const canCreateArtifacts = ctx.permissions.has('artifact.create');

    // Sources with their roles (the model decided the roles left on "auto").
    const sources: SourceImage[] = inputs.map((input, index) => {
      const decided = result.decomposition.inputs.find((i) => i.index === index)?.role;
      const role = (input.role === 'auto' ? (decided ?? 'other') : input.role) as InputRole;
      return { index, assetId: input.assetId, role, label: input.fileName };
    });

    // Fabrics become reusable fabric artifacts (preview = the uploaded swatch).
    const fabrics: Record<string, FabricChoice> = {};
    let fabricsCreated = 0;
    if (canCreateArtifacts)
      for (const f of result.decomposition.fabrics) {
        try {
          const preview = f.imageIndex !== null ? inputs[f.imageIndex]?.assetId : undefined;
          const visual: Record<string, PropertyValue> = {};
          if (f.color) visual['appearance.color'] = aiProperty(f.color.toLowerCase(), row.id);
          if (['solid', 'stripe', 'check', 'print'].includes(f.pattern))
            visual['appearance.pattern'] = aiProperty(
              f.pattern === 'stripe' ? 'stripe' : f.pattern,
              row.id,
            );
          const created = await this.artifacts.create(ctx, {
            category: 'fabric',
            name: f.name.slice(0, 120),
            description: [
              f.texture,
              f.likelyMaterial ? `Likely ${f.likelyMaterial} (unconfirmed)` : '',
              f.notes,
            ]
              .filter(Boolean)
              .join(' · ')
              .slice(0, 2000),
            tags: ['ai'],
            scope,
            definition: {
              compatibleTargetTypes: FABRIC_TARGETS,
              placementModes: ['tiled_fill'],
              repeatable: true,
              shapeParams: { kind: 'swatch', params: { repeatMm: 120 } },
            },
            properties: { visual, physical: {} },
            ...(preview ? { previewAssetId: preview } : {}),
            changeNote: `Identified by the AI design analyzer (${row.displayId})`,
          });
          fabrics[f.key] = {
            artifactId: created.id,
            artifactRevisionId: created.currentRevisionId!,
            name: created.name,
            color: f.color,
          };
          fabricsCreated++;
        } catch (e) {
          // Keep going without that fabric (e.g. invalid visual value) — never block the design.
          notes.push(`Fabric "${f.name}" was not saved to the library: ${(e as Error).message}`);
          this.logger.warn({ err: e, analysisId }, 'fabric artifact not created');
        }
      }

    const decisions: Record<string, ComponentDecision> = {};
    for (const c of result.decomposition.components) {
      const choice = body.decisions[c.key];
      const match = result.matches[c.key];
      if (choice === 'skip') decisions[c.key] = { use: 'skip' };
      else if (
        (choice === 'library' ||
          (!choice && (match?.kind === 'exact' || match?.kind === 'compatible'))) &&
        match?.entry
      )
        decisions[c.key] = { use: 'library', entry: match.entry };
      else decisions[c.key] = { use: 'ai' };
    }

    const built = buildDesignState({
      analysisId: row.id,
      analysis: result.decomposition,
      details: result.details,
      sources,
      crops,
      decisions,
      fabrics,
      fabricAssignments: body.fabricAssignments,
      ...(result.imageSizes ? { imageSizes: result.imageSizes } : {}),
      actor: { userId: ctx.userId, now: new Date().toISOString() },
    });
    notes.push(...built.notes);
    if (built.problems.length)
      throw new AppError(
        'VALIDATION_FAILED',
        `The analysed garment could not be turned into a valid design: ${built.problems.slice(0, 3).join('; ')}`,
        {
          issues: built.problems
            .slice(0, 20)
            .map((message) => ({ path: 'analysis', message, code: 'design_invalid' })),
        },
      );
    const design = await this.designs.createFromState(ctx, row.projectId, {
      name: body.name,
      state: built.state,
      summary: `Created by the AI design analyzer (${row.displayId}, ${result.provider})`,
    });

    // Save newly identified components to the library (deduplicated by signature).
    let libraryEntriesCreated = 0;
    if (body.saveToLibrary && canCreateArtifacts) {
      const seen = new Set<string>();
      for (const c of result.decomposition.components) {
        const decision = decisions[c.key];
        if (decision?.use !== 'ai') continue;
        const category = libraryCategoryOf(c.componentType);
        if (!category) continue;
        const detail = result.details?.details.find((d) => d.key === c.key);
        const attributes = normalizedAttributes({ ...c.attributes, ...(detail?.attributes ?? {}) });
        const dims = { ...c.measurementsMm, ...(detail?.measurementsMm ?? {}) };
        const signature = JSON.stringify([c.componentType, attributes]);
        if (seen.has(signature)) continue;
        seen.add(signature);
        const componentId = built.componentIds[c.key];
        const component = built.state.components.find((x) => x.componentId === componentId);
        const pieces = (built.state.patternPieces ?? []).filter(
          (p) => p.componentId === componentId,
        );
        const visual: Record<string, PropertyValue> = {};
        for (const [key, pv] of Object.entries(component?.properties ?? {}))
          if (
            pv.value !== null &&
            (key.startsWith('construction.') || key.startsWith('appearance.')) &&
            pv.sourceType === 'ai_interpretation'
          )
            visual[key] = pv;
        try {
          await this.artifacts.create(ctx, {
            category: category as never,
            artifactType: c.componentType,
            name:
              (c.side !== 'none' ? c.name.replace(/^(left|right)\s+/i, '') : c.name).slice(
                0,
                120,
              ) || c.name,
            description: (detail?.description || c.description).slice(0, 2000),
            tags: ['ai', c.componentType],
            scope,
            definition: {
              compatibleTargetTypes: [c.componentType],
              placementModes: ['attach'],
              matchSignature: { componentType: c.componentType, attributes, dimensionsMm: dims },
              patternPieces: pieces.map((p) => ({ ...p, status: 'provisional' })),
              details: {
                description: (detail?.description || c.description).slice(0, 2000),
                constructionNotes: detail?.constructionNotes ?? [],
              },
            },
            properties: { visual, physical: {} },
            ...(crops[c.key] ? { previewAssetId: crops[c.key] } : {}),
            changeNote: `Identified by the AI design analyzer (${row.displayId})`,
          });
          libraryEntriesCreated++;
        } catch (e) {
          notes.push(`"${c.name}" was not saved to the library: ${(e as Error).message}`);
          this.logger.warn({ err: e, analysisId }, 'library entry not created');
        }
      }
    }

    await this.prisma.designAnalysis.update({
      where: { id: row.id },
      data: { designId: design.id },
    });
    return { design, libraryEntriesCreated, fabricsCreated, notes: notes.slice(0, 30) };
  }

  /**
   * Garment blocks (ADR-073): a pattern-first design drafted straight from a spec — no sketch, no
   * analysis, no AI.
   */
  async createBlockDesign(
    ctx: AuthzContext,
    projectId: string,
    body: z.output<typeof createBlockDesignRequestSchema>,
  ) {
    // From the library the saved garment's own spec is used (ADR-078).
    const parsed = body.libraryItemId
      ? patternSpecSchema.safeParse({ family: 'top', audience: 'women', size: 'M' })
      : patternSpecSchema.safeParse(body.patternSpec);
    if (!parsed.success)
      throw new AppError('VALIDATION_FAILED', 'The pattern options are not valid', {
        issues: parsed.error.issues.slice(0, 20).map((i) => ({
          path: `patternSpec.${i.path.join('.')}`,
          message: i.message,
          code: i.code,
        })),
      });
    let draft = draftPattern(parsed.data);
    const state = patternDesignState(draft, { createdFrom: 'user', sources: [] });
    state.metadata = { garmentLabel: draft.rootName, startedFrom: 'blocks' };
    let summary = `Patterns drafted from garment blocks (${draft.rootName})`;
    if (body.libraryItemId) {
      // ADR-078: start from a saved garment — its style and its exact pieces.
      const item = await this.library.useItem(ctx, body.libraryItemId);
      if (item.kind !== 'garment')
        throw new AppError('VALIDATION_FAILED', 'Start a design from a saved garment, not a part', {
          issues: [{ path: 'libraryItemId', message: 'Not a garment', code: 'kind' }],
        });
      const saved = patternSpecSchema.parse(item.payload.patternSpec);
      draft = draftPattern(saved);
      const base = patternDesignState(draft, { createdFrom: 'user', sources: [] });
      const applied = applyLibraryItem(base, base.patternSpec!, 'main', {
        patternSpec: saved,
        patternPieces: item.payload.patternPieces as unknown as NonNullable<
          typeof base.patternPieces
        >,
        partId: null,
      });
      Object.assign(state, base, {
        components: applied.components,
        patternPieces: applied.patternPieces,
        patternSpec: applied.patternSpec,
        metadata: { garmentLabel: draft.rootName, startedFrom: 'library', libraryItemId: item.id },
      });
      summary = `Started from the pattern library (${item.displayId} ${item.name})`;
    }
    const issues = validateDesignState(state).findings.filter((f) => f.outcome === 'error');
    if (issues.length)
      throw new AppError(
        'VALIDATION_FAILED',
        `The drafted pattern is not valid: ${issues[0]!.message}`,
        {
          issues: issues
            .slice(0, 20)
            .map((f) => ({ path: 'pattern', message: f.message, code: f.ruleId })),
        },
      );
    const design = await this.designs.createFromState(ctx, projectId, {
      name: body.name,
      state,
      summary,
    });
    return { design };
  }

  /**
   * Sketch mode (ADR-058): the reviewed pattern spec → pattern engine → a pattern-first design whose
   * pieces carry exact dimensions. The sketch stays as the reference image.
   */
  private async createPatternDesign(
    ctx: AuthzContext,
    row: AnalysisRow,
    body: z.output<typeof createDesignFromAnalysisRequestSchema>,
  ) {
    const result = row.result as unknown as SketchAnalysis;
    const parsed = patternSpecSchema.safeParse(body.patternSpec ?? result.spec);
    if (!parsed.success)
      throw new AppError('VALIDATION_FAILED', 'The pattern options are not valid', {
        issues: parsed.error.issues.slice(0, 20).map((i) => ({
          path: `patternSpec.${i.path.join('.')}`,
          message: i.message,
          code: i.code,
        })),
      });
    const inputs = row.inputs as unknown as { assetId: string; fileName: string | null }[];
    // ADR-079: a design started from a fabric is made of that fabric (picture, colours, print).
    const fabricReading = (result as { fabric?: FabricLook }).fabric;
    const spec =
      row.mode === 'fabric' && fabricReading
        ? withFabricSurface(parsed.data, fabricReading, inputs[0]?.assetId ?? null)
        : parsed.data;
    const draft = draftPattern(spec);
    // ADR-066: the line sketch made from a photo / fabric design comes first (it is what was read),
    // then the uploads (photo → reference, fabric → fabric) and the fabric design picture.
    const made = (result as { generated?: { sketchAssetId?: string; designAssetId?: string } })
      .generated;
    const uploadRole = { photo: 'reference', fabric: 'fabric' }[row.mode] ?? 'sketch';
    const sources = [
      ...(made?.sketchAssetId
        ? [{ assetId: made.sketchAssetId, role: 'sketch' as const, label: 'Line sketch (AI)' }]
        : []),
      ...(made?.designAssetId
        ? [{ assetId: made.designAssetId, role: 'reference' as const, label: 'Design (AI)' }]
        : []),
      ...inputs.map((i, n) => ({
        assetId: i.assetId,
        role: uploadRole as 'sketch' | 'reference' | 'fabric',
        label:
          i.fileName ?? (uploadRole === 'fabric' ? 'Fabric' : n === 0 ? 'Sketch' : `View ${n + 1}`),
      })),
    ];
    const state = patternDesignState(draft, { createdFrom: 'ai', sources });
    state.metadata = {
      garmentLabel: result.reading?.label ?? draft.rootName,
      analysisId: row.id,
      sketchDetails: result.reading?.details ?? [],
    };
    const issues = validateDesignState(state).findings.filter((f) => f.outcome === 'error');
    if (issues.length)
      throw new AppError(
        'VALIDATION_FAILED',
        `The drafted pattern is not valid: ${issues[0]!.message}`,
        {
          issues: issues
            .slice(0, 20)
            .map((f) => ({ path: 'pattern', message: f.message, code: f.ruleId })),
        },
      );
    const design = await this.designs.createFromState(ctx, row.projectId, {
      name: body.name,
      state,
      summary: `Patterns drafted from ${{ photo: 'a garment photo', fabric: 'a fabric' }[row.mode] ?? 'a sketch'} (${row.displayId}, ${result.provider})`,
    });
    await this.prisma.designAnalysis.update({
      where: { id: row.id },
      data: { designId: design.id },
    });
    // ADR-078: every AI-generated pattern goes into the organization's pattern library.
    const saved = await this.library.saveGenerated(ctx, { id: design.id, name: body.name }, state);
    return {
      design,
      libraryEntriesCreated: saved,
      fabricsCreated: 0,
      notes: [...(result.notes ?? [])].slice(0, 30),
    };
  }

  /**
   * From a fabric (ADR-066), step 2: the user picked one of the suggested garments. The same
   * analysis runs again in the worker: the design is drawn in the fabric (a reference picture), then
   * its line sketch, which is read like any sketch. A failed attempt keeps the suggestions, so the
   * user can pick again.
   */
  async chooseFabricSuggestion(
    ctx: AuthzContext,
    analysisId: string,
    body: z.output<typeof chooseFabricSuggestionRequestSchema>,
  ): Promise<Analysis> {
    const row = await this.find(ctx, analysisId);
    const result = row.result as unknown as (FabricSuggestions & { chosen?: number }) | null;
    if (
      row.mode !== 'fabric' ||
      row.designId ||
      !result?.suggestions?.length ||
      (row.status !== 'succeeded' && row.status !== 'failed') ||
      (row.status === 'succeeded' && (result as { mode?: string }).mode !== 'fabric_suggestions')
    )
      throw new AppError('INVALID_STATE_TRANSITION', 'There are no garment suggestions to choose');
    const suggestion = result.suggestions[body.suggestion];
    if (!suggestion)
      throw new AppError('VALIDATION_FAILED', 'Choose one of the suggested garments', {
        issues: [{ path: 'suggestion', message: 'No such suggestion', code: 'out_of_range' }],
      });
    await this.projects.requireWorkable(ctx.organizationId, row.projectId);
    // Design picture + line sketch + the two sketch reading passes.
    const provider = await this.ai.preflight(ctx, body.provider ?? (row.provider as never), 4, [
      'image_generation',
      'image_analysis',
    ]);
    const updated = await this.prisma.$transaction(async (tx) => {
      const job = await this.jobs.create(
        {
          kind: JobKinds.designAnalysis,
          payload: { analysisId: row.id },
          maxAttempts: 2,
          subject: { type: 'design_analysis', id: row.id },
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'analysis.fabric_choice',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'analysis',
          resourceId: row.id,
          metadata: { suggestion: body.suggestion, title: suggestion.title, provider },
        },
        tx,
      );
      return tx.designAnalysis.update({
        where: { id: row.id },
        data: {
          status: 'queued',
          stage: 'Waiting for the designer',
          provider,
          audience: suggestion.audience,
          garmentHint: suggestion.title.slice(0, 120),
          size: body.size ?? null,
          error: Prisma.DbNull,
          completedAt: null,
          jobId: job.id,
          result: {
            mode: 'fabric_suggestions',
            fabric: result.fabric,
            bestFor: result.bestFor,
            suggestions: result.suggestions,
            provider: result.provider,
            chosen: body.suggestion,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });
    return this.view(updated);
  }

  /**
   * From a prompt (ADR-129): another prompt changes one of the pictures drawn so far. Every version
   * stays, so the user can go back; confirming one starts a sketch or garment photo analysis on it.
   */
  async changePromptDesign(
    ctx: AuthzContext,
    analysisId: string,
    body: z.output<typeof changePromptDesignRequestSchema>,
  ): Promise<Analysis> {
    const row = await this.find(ctx, analysisId);
    const result = row.result as unknown as PromptDesign | null;
    if (
      row.mode !== 'prompt' ||
      result?.mode !== 'prompt_design' ||
      row.status === 'queued' ||
      row.status === 'running'
    )
      throw new AppError('INVALID_STATE_TRANSITION', 'There is no picture to change right now');
    const from = body.from ?? (result.versions.length ? result.versions.length - 1 : null);
    if (from !== null && !result.versions[from])
      throw new AppError('VALIDATION_FAILED', 'Choose one of the pictures', {
        issues: [{ path: 'from', message: 'No such picture', code: 'out_of_range' }],
      });
    if (result.versions.length >= 100 || promptChat(result).length >= 300)
      throw new AppError('INVALID_STATE_TRANSITION', 'Start a new design to keep going');
    await this.projects.requireWorkable(ctx.organizationId, row.projectId);
    // The answer in words, then the picture when one is wanted (ADR-132).
    const provider = await this.ai.preflight(ctx, row.provider as never, 2, ['image_generation']);
    const before = from === null ? null : result.versions[from]!;
    const audience =
      wearerSaid(body.prompt, row.garmentHint) ?? before?.audience ?? row.audience ?? null;
    const updated = await this.prisma.$transaction(async (tx) => {
      const job = await this.jobs.create(
        {
          kind: JobKinds.designAnalysis,
          payload: { analysisId: row.id },
          maxAttempts: 2,
          subject: { type: 'design_analysis', id: row.id },
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'analysis.prompt_change',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'analysis',
          resourceId: row.id,
          metadata: { version: result.versions.length + 1, provider },
        },
        tx,
      );
      return tx.designAnalysis.update({
        where: { id: row.id },
        data: {
          status: 'queued',
          stage: 'Waiting for the designer',
          provider,
          error: Prisma.DbNull,
          completedAt: null,
          jobId: job.id,
          result: {
            mode: 'prompt_design',
            output: result.output,
            versions: result.versions,
            chat: promptChat(result),
            pending: { prompt: body.prompt, output: body.output ?? result.output, from, audience },
          } satisfies PromptDesign as unknown as Prisma.InputJsonValue,
        },
      });
    });
    return this.view(updated);
  }

  /**
   * From a design sheet (G2, ADR-103): the first reading found several designs in one image and
   * stopped. The user picked one; the same analysis runs again in the worker on the crop of that
   * design (pass 1 + pass 2). A failed attempt keeps the designs, so the user can pick again.
   */
  async chooseSketchDesign(
    ctx: AuthzContext,
    analysisId: string,
    body: z.output<typeof chooseSketchDesignRequestSchema>,
  ): Promise<Analysis> {
    const row = await this.find(ctx, analysisId);
    const result = row.result as unknown as (SketchSheet & { chosen?: number }) | null;
    if (
      row.mode !== 'sketch' ||
      row.designId ||
      result?.mode !== 'sketch_sheet' ||
      !result.designs?.length ||
      (row.status !== 'succeeded' && row.status !== 'failed')
    )
      throw new AppError('INVALID_STATE_TRANSITION', 'There are no designs to choose');
    const design = result.designs[body.design];
    if (!design)
      throw new AppError('VALIDATION_FAILED', 'Choose one of the designs', {
        issues: [{ path: 'design', message: 'No such design', code: 'out_of_range' }],
      });
    await this.projects.requireWorkable(ctx.organizationId, row.projectId);
    // The two sketch reading passes on the crop.
    const provider = await this.ai.preflight(ctx, body.provider ?? (row.provider as never), 2, [
      'image_analysis',
    ]);
    const updated = await this.prisma.$transaction(async (tx) => {
      const job = await this.jobs.create(
        {
          kind: JobKinds.designAnalysis,
          payload: { analysisId: row.id },
          maxAttempts: 2,
          subject: { type: 'design_analysis', id: row.id },
        },
        tx,
      );
      await this.audit.record(
        {
          eventType: 'analysis.design_choice',
          action: 'design.generate',
          outcome: 'success',
          resourceType: 'analysis',
          resourceId: row.id,
          metadata: { design: body.design, label: design.label, provider },
        },
        tx,
      );
      return tx.designAnalysis.update({
        where: { id: row.id },
        data: {
          status: 'queued',
          stage: 'Waiting for the designer',
          provider,
          error: Prisma.DbNull,
          completedAt: null,
          jobId: job.id,
          result: {
            mode: 'sketch_sheet',
            classification: result.classification,
            designs: result.designs,
            provider: result.provider,
            models: result.models,
            chosen: body.design,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });
    return this.view(updated);
  }

  private async find(ctx: AuthzContext, id: string): Promise<AnalysisRow> {
    const row = await this.prisma.designAnalysis.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw AppError.notFound('Analysis');
    return row;
  }

  private view(row: AnalysisRow): Analysis {
    const error = row.error as { message?: string; kind?: string } | null;
    return {
      id: row.id,
      displayId: row.displayId,
      projectId: row.projectId,
      status: row.status as Analysis['status'],
      stage: row.stage,
      inputs: row.inputs as unknown as Analysis['inputs'],
      notes: row.notes,
      garmentHint: row.garmentHint,
      audience: row.audience,
      mode: (['sketch', 'photo', 'fabric', 'prompt'].includes(row.mode)
        ? row.mode
        : 'images') as Analysis['mode'],
      size: row.size,
      provider: row.provider as Analysis['provider'],
      result: (row.result as Record<string, unknown> | null) ?? null,
      crops: (row.crops as Record<string, string>) ?? {},
      error: error
        ? { message: error.message ?? 'The analysis failed', kind: error.kind ?? null }
        : null,
      designId: row.designId,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    };
  }
}
