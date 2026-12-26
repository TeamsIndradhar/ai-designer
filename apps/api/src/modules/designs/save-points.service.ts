import type { SavePoint } from '@ai-designer/contracts';
import { newId, type Prisma } from '@ai-designer/db';
import { readAnyVersion, type GarmentDesignState } from '@ai-designer/garment-model';
import { Injectable } from '@nestjs/common';

import type { AuthzContext } from '../../platform/authz/authorizer.js';
import { AppError } from '../../platform/errors/app-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { ProjectsService } from '../projects/projects.service.js';

type Row = Prisma.WorkingCopyCheckpointGetPayload<object>;
type Db = Prisma.TransactionClient | PrismaService;

/** Automatic save points kept per design (manual ones stay until deleted). */
export const KEEP_AUTO = 30;
const LIST = 200;

export interface SnapshotInput {
  id?: string;
  name: string;
  auto: boolean;
  reason: SavePoint['reason'];
  userId: string | null;
}

/**
 * Save points (owner request R2, ADR-094). Owns `working_copy_checkpoints`: named snapshots of the
 * working copy as stored on the server (so pending editor changes are sent first). An automatic
 * one is skipped when nothing changed since the newest save point; only the newest 30 automatic
 * ones are kept. Restoring is a design operation (operations module, `restoreSavePoint`).
 */
@Injectable()
export class SavePointsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  async list(ctx: AuthzContext, designId: string): Promise<{ items: SavePoint[] }> {
    await this.design(this.prisma, ctx.organizationId, designId);
    const rows = await this.prisma.workingCopyCheckpoint.findMany({
      where: { organizationId: ctx.organizationId, designId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LIST,
    });
    return { items: rows.map(view) };
  }

  async get(ctx: AuthzContext, designId: string, id: string) {
    const row = await this.find(this.prisma, ctx.organizationId, designId, id);
    return { ...view(row), state: row.state as Record<string, unknown> };
  }

  /** The stored state of a save point, upgraded to the current schema. */
  async stateOf(ctx: AuthzContext, designId: string, id: string) {
    const row = await this.find(this.prisma, ctx.organizationId, designId, id);
    return { row, state: readAnyVersion(row.state).migrated.state as GarmentDesignState };
  }

  async create(
    ctx: AuthzContext,
    designId: string,
    body: { id: string; name: string; auto: boolean; reason: SavePoint['reason'] },
  ): Promise<SavePoint> {
    const design = await this.design(this.prisma, ctx.organizationId, designId);
    await this.projects.requireWorkable(ctx.organizationId, design.projectId);
    const existing = await this.prisma.workingCopyCheckpoint.findFirst({
      where: { id: body.id, organizationId: ctx.organizationId, designId },
    });
    if (existing) return view(existing);
    const row = await this.prisma.$transaction((tx) =>
      this.snapshot(tx, ctx.organizationId, designId, { ...body, userId: ctx.userId }),
    );
    return view(row);
  }

  /**
   * Snapshot of the working copy as it is in this transaction. An automatic save point equal to
   * the newest one is not made again (that one is returned).
   */
  async snapshot(
    tx: Prisma.TransactionClient,
    organizationId: string,
    designId: string,
    input: SnapshotInput,
  ): Promise<Row> {
    const wc = await tx.workingCopy.findFirst({ where: { organizationId, designId } });
    if (!wc) throw AppError.notFound('Design');
    if (input.auto) {
      const newest = await tx.workingCopyCheckpoint.findFirst({
        where: { organizationId, designId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      if (newest && newest.semanticHash === wc.semanticHash) return newest;
    }
    const row = await tx.workingCopyCheckpoint.create({
      data: {
        id: input.id ?? newId(),
        organizationId,
        designId,
        name: input.name.slice(0, 120),
        auto: input.auto,
        reason: input.reason,
        state: wc.state as Prisma.InputJsonValue,
        schemaVersion: wc.schemaVersion,
        semanticHash: wc.semanticHash,
        workingCopyVersion: wc.version,
        createdBy: input.userId,
      },
    });
    if (input.auto) {
      const old = await tx.workingCopyCheckpoint.findMany({
        where: { organizationId, designId, auto: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: KEEP_AUTO,
        select: { id: true },
      });
      if (old.length)
        await tx.workingCopyCheckpoint.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    }
    return row;
  }

  async rename(ctx: AuthzContext, designId: string, id: string, name: string): Promise<SavePoint> {
    await this.find(this.prisma, ctx.organizationId, designId, id);
    const row = await this.prisma.workingCopyCheckpoint.update({
      where: { id },
      data: { name },
    });
    return view(row);
  }

  async remove(ctx: AuthzContext, designId: string, id: string): Promise<void> {
    await this.find(this.prisma, ctx.organizationId, designId, id);
    await this.prisma.workingCopyCheckpoint.delete({ where: { id } });
  }

  private async design(db: Db, organizationId: string, designId: string) {
    const design = await db.design.findFirst({
      where: { id: designId, organizationId, deletedAt: null },
      select: { id: true, projectId: true },
    });
    if (!design) throw AppError.notFound('Design');
    return design;
  }

  private async find(db: Db, organizationId: string, designId: string, id: string) {
    await this.design(db, organizationId, designId);
    const row = await db.workingCopyCheckpoint.findFirst({
      where: { id, organizationId, designId },
    });
    if (!row) throw AppError.notFound('Save point');
    return row;
  }
}

function view(r: Row): SavePoint {
  return {
    id: r.id,
    designId: r.designId,
    name: r.name,
    auto: r.auto,
    reason: r.reason as SavePoint['reason'],
    workingCopyVersion: r.workingCopyVersion,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
