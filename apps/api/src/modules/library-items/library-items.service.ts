import {
  type createLibraryItemRequestSchema,
  decodeCursor,
  encodeCursor,
  type LibraryItem,
  type LibraryItemKind,
  type libraryItemListQuerySchema,
  type updateLibraryItemRequestSchema,
} from '@ai-designer/contracts';
import { newId, type Prisma } from '@ai-designer/db';
import { materialSchema } from '@ai-designer/garment-model';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';

import { AuditService } from '../../platform/audit/audit.service.js';
import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { ResourceResolverRegistry } from '../../platform/authz/resource-resolvers.js';
import { AppError } from '../../platform/errors/app-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AssetsService } from '../assets/assets.service.js';
import { AssetReferenceRegistry } from '../assets/reference-registry.js';

type Row = Prisma.LibraryItemGetPayload<object>;

const isMaterial = (kind: string) => ['fabric', 'material', 'accessory'].includes(kind);

/** The organization's libraries of uploads (ADR-125): garment photos, sketches, fabrics, materials, accessories. */
@Injectable()
export class LibraryItemsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly resolvers: ResourceResolverRegistry,
    private readonly assets: AssetsService,
    private readonly assetReferences: AssetReferenceRegistry,
  ) {}

  onModuleInit(): void {
    this.resolvers.register('library_item', {
      label: 'Library item',
      organizationOf: async (id) =>
        (
          await this.prisma.libraryItem.findFirst({
            where: { id },
            select: { organizationId: true },
          })
        )?.organizationId ?? null,
    });
    this.assetReferences.register('libraries', async (asset) => {
      const row = await this.prisma.libraryItem.findFirst({
        where: { organizationId: asset.organizationId, assetId: asset.id },
        select: { name: true },
      });
      return row ? `saved as “${row.name}”` : null;
    });
  }

  async list(ctx: AuthzContext, query: z.output<typeof libraryItemListQuerySchema>) {
    const cursor = query.cursor ? decodeCursor<{ t: string; id: string }>(query.cursor) : null;
    const rows = await this.prisma.libraryItem.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(query.kinds ? { kind: { in: query.kinds } } : {}),
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: new Date(cursor.t) } },
                { createdAt: new Date(cursor.t), id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => this.view(r)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id })
          : null,
    };
  }

  async create(
    ctx: AuthzContext,
    body: z.output<typeof createLibraryItemRequestSchema>,
  ): Promise<LibraryItem> {
    const data = this.checkData(body.kind, body.name, body.data);
    if (body.assetId) {
      await this.readyPicture(ctx, body.assetId);
      // Saving the same picture again keeps the entry it already has.
      const same = await this.prisma.libraryItem.findFirst({
        where: { organizationId: ctx.organizationId, kind: body.kind, assetId: body.assetId },
      });
      if (same) return this.view(same);
    }
    const id = newId();
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.libraryItem.create({
        data: {
          id,
          organizationId: ctx.organizationId,
          kind: body.kind,
          name: body.name,
          assetId: body.assetId ?? null,
          data: data as Prisma.InputJsonValue,
          createdBy: ctx.userId,
        },
      });
      await this.record(tx, 'created', id, { name: body.name, kind: body.kind });
      return created;
    });
    return this.view(row);
  }

  async update(
    ctx: AuthzContext,
    id: string,
    body: z.output<typeof updateLibraryItemRequestSchema>,
  ): Promise<LibraryItem> {
    const before = await this.find(ctx, id);
    const kind = body.kind ?? (before.kind as LibraryItemKind);
    if (isMaterial(kind) !== isMaterial(before.kind))
      throw new AppError('VALIDATION_FAILED', 'A picture cannot become a material here', {
        issues: [{ path: 'kind', message: 'Not possible', code: 'kind_change' }],
      });
    if (body.assetId && body.assetId !== before.assetId) await this.readyPicture(ctx, body.assetId);
    if (body.assetId === null && !isMaterial(kind))
      throw new AppError('VALIDATION_FAILED', 'A photo needs its picture', {
        issues: [{ path: 'assetId', message: 'Add a picture', code: 'required' }],
      });
    const name = body.name ?? before.name;
    const data =
      isMaterial(kind) && (body.data || body.name || body.kind)
        ? this.checkData(kind, name, body.data ?? (before.data as Record<string, unknown>))
        : undefined;
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.libraryItem.update({
        where: { id },
        data: {
          kind,
          name,
          ...(body.assetId !== undefined ? { assetId: body.assetId } : {}),
          ...(data ? { data: data as Prisma.InputJsonValue } : {}),
        },
      });
      await this.record(tx, 'updated', id, { name, kind });
      return updated;
    });
    return this.view(row);
  }

  /** Removes the entry only: the picture stays in Files and in the designs that use it. */
  async remove(ctx: AuthzContext, id: string): Promise<void> {
    const row = await this.find(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.libraryItem.delete({ where: { id } });
      await this.record(tx, 'deleted', id, { name: row.name, kind: row.kind });
    });
  }

  /** The picture is this organization's, and finished uploading. */
  private async readyPicture(ctx: AuthzContext, assetId: string): Promise<void> {
    const asset = await this.assets.get(ctx, assetId);
    if (asset.status !== 'ready' || !asset.mediaType?.startsWith('image/'))
      throw new AppError('VALIDATION_FAILED', 'Only a picture that finished uploading', {
        issues: [{ path: 'assetId', message: 'Not a ready image', code: 'asset_not_ready' }],
      });
  }

  /** Fabrics and materials keep a valid material (never its design-only parts); pictures nothing. */
  private checkData(
    kind: LibraryItemKind,
    name: string,
    data: Record<string, unknown> | undefined,
  ): Record<string, unknown> {
    if (!isMaterial(kind)) return {};
    const parsed = materialSchema.safeParse({
      id: 'mtl_library0',
      type: kind === 'fabric' ? 'fabric' : 'other',
      ...data,
      name,
    });
    if (!parsed.success || (kind === 'fabric') !== (parsed.data.type === 'fabric'))
      throw new AppError('VALIDATION_FAILED', 'These material details are not valid', {
        issues: parsed.success
          ? [{ path: 'data.type', message: 'Wrong library for this type', code: 'wrong_kind' }]
          : parsed.error.issues.map((i) => ({
              path: ['data', ...i.path].join('.'),
              message: i.message,
              code: i.code,
            })),
      });
    const { id: _id, parts: _parts, ...rest } = parsed.data;
    return rest;
  }

  private record(
    tx: Prisma.TransactionClient,
    what: 'created' | 'updated' | 'deleted',
    id: string,
    metadata: Record<string, string>,
  ) {
    return this.audit.record(
      {
        eventType: `library_item.${what}`,
        action: 'artifact.edit',
        outcome: 'success',
        resourceType: 'library_item',
        resourceId: id,
        metadata,
      },
      tx,
    );
  }

  private async find(ctx: AuthzContext, id: string): Promise<Row> {
    const row = await this.prisma.libraryItem.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!row) throw AppError.notFound('Library item');
    return row;
  }

  private view(row: Row): LibraryItem {
    return {
      id: row.id,
      kind: row.kind as LibraryItemKind,
      name: row.name,
      assetId: row.assetId,
      data: (row.data as Record<string, unknown>) ?? {},
      createdBy: row.createdBy,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
