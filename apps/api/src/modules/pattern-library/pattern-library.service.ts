import { createHash } from 'node:crypto';

import {
  DisplayIdPrefixes,
  decodeCursor,
  encodeCursor,
  type PatternLibraryItem,
  type PatternLibraryItemDetail,
  type patternLibraryListQuerySchema,
  type savePatternLibraryItemSchema,
  type similarPatternsRequestSchema,
  type updatePatternLibraryItemSchema,
} from '@ai-designer/contracts';
import { newId, nextDisplayId, type Prisma } from '@ai-designer/db';
import {
  garmentsOf,
  type GarmentDesignState,
  type PatternPiece,
  patternPieceSchema,
  type PatternSpec,
  patternSpecSchema,
} from '@ai-designer/garment-model';
import {
  designGarments,
  facetSimilarity,
  libraryFacets,
  type LibraryPayload,
  libraryPayload,
  libraryPreview,
  type PartId,
} from '@ai-designer/pattern-model';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';

import { AuditService } from '../../platform/audit/audit.service.js';
import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { ResourceResolverRegistry } from '../../platform/authz/resource-resolvers.js';
import { AppError } from '../../platform/errors/app-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

type Row = Prisma.PatternLibraryItemGetPayload<object>;
type SaveInput = z.output<typeof savePatternLibraryItemSchema>;
type ListQuery = z.output<typeof patternLibraryListQuerySchema>;

/**
 * Pattern library (ADR-078): garments and parts saved with their pieces, private to the person who
 * saved them or shared with everyone in the organization. Every AI-generated pattern is saved here
 * automatically (organization, `generated`) so it can be found and reused instead of generated
 * again. The same pattern is stored once per organization (content hash); items are archived, never
 * hard-deleted, because designs may have been started from them.
 */
@Injectable()
export class PatternLibraryService implements OnModuleInit {
  private readonly logger = new Logger(PatternLibraryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly resolvers: ResourceResolverRegistry,
  ) {}

  onModuleInit(): void {
    this.resolvers.register('pattern_library_item', {
      label: 'Library item',
      organizationOf: async (id) =>
        (
          await this.prisma.patternLibraryItem.findFirst({
            where: { id },
            select: { organizationId: true },
          })
        )?.organizationId ?? null,
    });
  }

  /** What the caller may see: shared items and their own private ones, not archived. */
  private visible(ctx: AuthzContext): Prisma.PatternLibraryItemWhereInput {
    return {
      organizationId: ctx.organizationId,
      status: 'active',
      OR: [{ ownerScope: 'organization' }, { ownerScope: 'user', ownerUserId: ctx.userId }],
    };
  }

  async list(ctx: AuthzContext, q: ListQuery) {
    const words = (q.q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const facets = (q.facets ?? '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
      .slice(0, 12);
    const where: Prisma.PatternLibraryItemWhereInput = {
      AND: [
        this.visible(ctx),
        ...(q.kind ? [{ kind: q.kind }] : []),
        ...(q.family ? [{ family: q.family }] : []),
        ...(q.audience ? [{ audience: q.audience }] : []),
        ...(q.partId ? [{ partId: q.partId }] : []),
        ...(q.source ? [{ source: q.source }] : []),
        ...(q.scope === 'mine'
          ? [{ ownerScope: 'user', ownerUserId: ctx.userId }]
          : q.scope === 'organization'
            ? [{ ownerScope: 'organization' }]
            : []),
        ...(facets.length ? [{ facets: { hasEvery: facets } }] : []),
        ...words.map((w) => ({
          OR: [{ searchText: { contains: w } }, { displayId: { equals: w.toUpperCase() } }],
        })),
      ],
    };
    const orderBy: Prisma.PatternLibraryItemOrderByWithRelationInput[] =
      q.sort === 'popular'
        ? [{ usageCount: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }]
        : q.sort === 'name'
          ? [{ name: 'asc' }, { id: 'asc' }]
          : [{ updatedAt: 'desc' }, { id: 'asc' }];
    const offset = q.cursor ? (decodeCursor<{ o: number }>(q.cursor)?.o ?? 0) : 0;
    const rows = await this.prisma.patternLibraryItem.findMany({
      where,
      orderBy,
      skip: offset,
      take: q.limit + 1,
    });
    const more = rows.length > q.limit;
    return {
      items: rows.slice(0, q.limit).map((r) => this.view(ctx, r)),
      nextCursor: more ? encodeCursor({ o: offset + q.limit }) : null,
    };
  }

  async get(ctx: AuthzContext, id: string): Promise<PatternLibraryItemDetail> {
    return this.detail(ctx, await this.find(ctx, id));
  }

  /** The stored garment / part, for starting a design from it (counts as a use). */
  async useItem(ctx: AuthzContext, id: string): Promise<PatternLibraryItemDetail> {
    await this.find(ctx, id);
    const row = await this.prisma.patternLibraryItem.update({
      where: { id },
      data: { usageCount: { increment: 1 }, lastUsedAt: new Date() },
    });
    return this.detail(ctx, row);
  }

  async save(
    ctx: AuthzContext,
    body: SaveInput,
    opts: { source?: 'saved' | 'generated'; system?: boolean } = {},
  ): Promise<PatternLibraryItem> {
    if (body.scope === 'organization' && !opts.system && !ctx.permissions.has('artifact.publish'))
      throw new AppError('PERMISSION_DENIED', 'Sharing with the organization needs publish rights');
    const payload = this.parsePayload(body.payload);
    if (body.kind === 'part' && !body.partId)
      throw new AppError('VALIDATION_FAILED', 'Say which part this is', {
        issues: [{ path: 'partId', message: 'Required for a part', code: 'required' }],
      });
    const partId = body.kind === 'part' ? (body.partId as PartId) : undefined;
    const f = libraryFacets(payload.patternSpec, 'main', partId);
    const contentHash = hashOf(payload, partId ?? null);
    const tags = [...new Set([...body.tags, ...f.labels])].slice(0, 20);
    const ownerScope = body.scope === 'organization' ? 'organization' : 'user';
    // The same pattern once per organization (visible to the caller): return what is there.
    const same = await this.prisma.patternLibraryItem.findFirst({
      where: { AND: [this.visible(ctx), { contentHash, kind: body.kind }] },
    });
    if (same) return this.view(ctx, same);
    const id = newId();
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.patternLibraryItem.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          displayId: await nextDisplayId(tx, ctx.organizationId, DisplayIdPrefixes.patternLibrary),
          kind: body.kind,
          ownerScope,
          ownerUserId: ctx.userId,
          name: body.name,
          description: body.description ?? null,
          tags,
          family: f.family,
          audience: f.audience,
          partId: partId ?? null,
          facets: [...f.facets, `kind:${body.kind}`],
          searchText: [body.name, body.description ?? '', ...tags, f.text].join(' ').toLowerCase(),
          source: opts.source ?? 'saved',
          sourceDesignId: body.sourceDesignId ?? null,
          contentHash,
          payload: payload as unknown as Prisma.InputJsonValue,
          preview: libraryPreview(payload.patternPieces) as unknown as Prisma.InputJsonValue,
          createdBy: ctx.userId,
        },
      });
      await this.audit.record(
        {
          eventType: 'pattern_library.saved',
          action: 'artifact.create',
          outcome: 'success',
          resourceType: 'pattern_library_item',
          resourceId: id,
          metadata: { kind: body.kind, scope: ownerScope, source: opts.source ?? 'saved' },
        },
        tx,
      );
      return created;
    });
    return this.view(ctx, row);
  }

  /**
   * Save every garment of an AI-generated design (one item per garment of a set), shared with the
   * organization. Never fails the generation: problems are logged.
   */
  async saveGenerated(
    ctx: AuthzContext,
    design: { id: string; name: string },
    state: Pick<GarmentDesignState, 'patternSpec' | 'patternPieces'>,
  ): Promise<number> {
    if (!state.patternSpec || !state.patternPieces?.length) return 0;
    let saved = 0;
    try {
      const spec = patternSpecSchema.parse(state.patternSpec);
      const garments = designGarments(spec);
      for (const g of garmentsOf(spec)) {
        const payload = libraryPayload(spec, state.patternPieces, g.key);
        if (!payload.patternPieces.length) continue;
        const name =
          garments.length > 1
            ? `${design.name} — ${garments.find((x) => x.key === g.key)?.name ?? g.key}`
            : design.name;
        await this.save(
          ctx,
          {
            kind: 'garment',
            name: name.slice(0, 120),
            tags: [],
            scope: 'organization',
            sourceDesignId: design.id,
            payload: payload as unknown as SaveInput['payload'],
          },
          { source: 'generated', system: true },
        );
        saved++;
      }
    } catch (e) {
      this.logger.warn(
        { err: e, designId: design.id },
        'generated pattern not saved to the library',
      );
    }
    return saved;
  }

  async update(
    ctx: AuthzContext,
    id: string,
    body: z.output<typeof updatePatternLibraryItemSchema>,
  ): Promise<PatternLibraryItem> {
    const row = await this.find(ctx, id);
    this.mayChange(ctx, row, 'artifact.edit');
    const name = body.name ?? row.name;
    const description = body.description === undefined ? row.description : body.description;
    const tags = body.tags ?? row.tags;
    const style = libraryFacets(
      (row.payload as unknown as LibraryPayload).patternSpec,
      'main',
      (row.partId as PartId | null) ?? undefined,
    );
    const updated = await this.prisma.patternLibraryItem.update({
      where: { id },
      data: {
        name,
        description,
        tags,
        searchText: [name, description ?? '', ...tags, style.text].join(' ').toLowerCase(),
      },
    });
    return this.view(ctx, updated);
  }

  /** Private → everyone in the organization (the owner; the route needs publish rights). */
  async share(ctx: AuthzContext, id: string): Promise<PatternLibraryItem> {
    const row = await this.find(ctx, id);
    if (row.ownerScope === 'organization') return this.view(ctx, row);
    if (row.ownerUserId !== ctx.userId) throw AppError.notFound('Library item');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.patternLibraryItem.update({
        where: { id },
        data: { ownerScope: 'organization' },
      });
      await this.audit.record(
        {
          eventType: 'pattern_library.shared',
          action: 'artifact.publish',
          outcome: 'success',
          resourceType: 'pattern_library_item',
          resourceId: id,
          metadata: { name: row.name },
        },
        tx,
      );
      return u;
    });
    return this.view(ctx, updated);
  }

  /** Archive (designs started from it keep their copy). */
  async remove(ctx: AuthzContext, id: string): Promise<void> {
    const row = await this.find(ctx, id);
    this.mayChange(ctx, row, 'artifact.delete');
    await this.prisma.$transaction(async (tx) => {
      await tx.patternLibraryItem.update({ where: { id }, data: { status: 'archived' } });
      await this.audit.record(
        {
          eventType: 'pattern_library.archived',
          action: 'artifact.delete',
          outcome: 'success',
          resourceType: 'pattern_library_item',
          resourceId: id,
          metadata: { name: row.name },
        },
        tx,
      );
    });
  }

  /**
   * Saved patterns most like a spec (ADR-078): same family, ranked by shared style facets. The
   * generators will use this to reuse a saved pattern instead of asking the AI again.
   */
  async similar(ctx: AuthzContext, body: z.output<typeof similarPatternsRequestSchema>) {
    const parsed = patternSpecSchema.safeParse(body.patternSpec);
    if (!parsed.success)
      throw new AppError('VALIDATION_FAILED', 'The pattern spec is not valid', {
        issues: parsed.error.issues.slice(0, 10).map((i) => ({
          path: `patternSpec.${i.path.join('.')}`,
          message: i.message,
          code: i.code,
        })),
      });
    const f = libraryFacets(parsed.data, body.garment);
    const rows = await this.prisma.patternLibraryItem.findMany({
      where: { AND: [this.visible(ctx), { kind: body.kind, family: f.family }] },
      orderBy: [{ updatedAt: 'desc' }],
      take: 500,
    });
    const ranked = rows
      .map((r) => ({ r, ...facetSimilarity(f.facets, r.facets) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.r.usageCount - a.r.usageCount)
      .slice(0, body.limit);
    return {
      items: ranked.map((x) => ({ item: this.view(ctx, x.r), score: x.score, matched: x.matched })),
    };
  }

  private mayChange(ctx: AuthzContext, row: Row, permission: 'artifact.edit' | 'artifact.delete') {
    if (row.ownerScope === 'user') {
      if (row.ownerUserId !== ctx.userId) throw AppError.notFound('Library item');
      return;
    }
    if (row.createdBy !== ctx.userId && !ctx.permissions.has(permission))
      throw new AppError('PERMISSION_DENIED', 'Only its author or a library editor can change it');
  }

  private parsePayload(p: SaveInput['payload']): LibraryPayload {
    const spec = patternSpecSchema.safeParse(p.patternSpec);
    const pieces = patternPieceSchema.array().safeParse(p.patternPieces);
    if (!spec.success || !pieces.success)
      throw new AppError('VALIDATION_FAILED', 'The pattern is not valid', {
        issues: [
          ...(spec.success ? [] : spec.error.issues),
          ...(pieces.success ? [] : pieces.error.issues),
        ]
          .slice(0, 20)
          .map((i) => ({ path: `payload.${i.path.join('.')}`, message: i.message, code: i.code })),
      });
    if (spec.data.garments.length)
      throw new AppError('VALIDATION_FAILED', 'Save one garment at a time', {
        issues: [{ path: 'payload.patternSpec.garments', message: 'One garment', code: 'set' }],
      });
    return { patternSpec: spec.data as PatternSpec, patternPieces: pieces.data as PatternPiece[] };
  }

  private async find(ctx: AuthzContext, id: string): Promise<Row> {
    const row = await this.prisma.patternLibraryItem.findFirst({
      where: { AND: [this.visible(ctx), { id }] },
    });
    if (!row) throw AppError.notFound('Library item');
    return row;
  }

  private view(ctx: AuthzContext, r: Row): PatternLibraryItem {
    return {
      id: r.id,
      displayId: r.displayId,
      kind: r.kind as PatternLibraryItem['kind'],
      scope: r.ownerScope === 'organization' ? 'organization' : 'private',
      mine: r.createdBy === ctx.userId,
      name: r.name,
      description: r.description,
      tags: r.tags,
      family: r.family,
      audience: r.audience,
      partId: (r.partId as PatternLibraryItem['partId']) ?? null,
      facets: r.facets,
      source: r.source as PatternLibraryItem['source'],
      sourceDesignId: r.sourceDesignId,
      usageCount: r.usageCount,
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      preview: (r.preview as PatternLibraryItem['preview']) ?? [],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private detail(ctx: AuthzContext, r: Row): PatternLibraryItemDetail {
    return {
      ...this.view(ctx, r),
      payload: r.payload as unknown as PatternLibraryItemDetail['payload'],
    };
  }
}

/** Same pieces and spec → same hash (rounded to 0.1 mm, ids and canvas positions ignored). */
function hashOf(p: LibraryPayload, partId: string | null): string {
  const pieces = p.patternPieces
    .map((x) => ({
      t: x.draft?.template ?? x.partOf ?? x.name,
      o: x.outline.map((q) => [Math.round(q.x * 10), Math.round(q.y * 10)]),
      m: x.markings ?? [],
    }))
    .sort((a, b) => a.t.localeCompare(b.t));
  const { size, audience, family, style, sizeSystem } = p.patternSpec;
  return createHash('sha256')
    .update(JSON.stringify({ partId, size, audience, family, style, sizeSystem, pieces }))
    .digest('hex');
}
