import type { AiImageInput } from '@ai-designer/ai';
import { markedPieceSvg, patternDescription, proposePatternEdit } from '@ai-designer/design-ai';
import { type Markup, markupSchema, readAnyVersion } from '@ai-designer/garment-model';
import sharp from 'sharp';
import { z } from 'zod';

import { type AiStudioDeps, errorOf, studioProvider, usageRecorder } from './ai-studio.js';
import type { JobHandler, JobHandlerContext } from './durable-job-processor.js';

const payloadSchema = z.object({ editId: z.uuid() });

/** Pictures sent with the marks (one per marked piece, at most this many). */
const MAX_PICTURES = 6;

/**
 * `pattern.edit` (ADR-082): the designer's sketch markups → a proposal of changed pieces. Reads the
 * working copy's pieces, draws each marked piece with its marks (so the model sees the drawing),
 * asks the AI (`proposePatternEdit`: the marks and the designer's words become the prompt) and
 * stores the checked proposal. The design itself is never changed here.
 */
export function patternEditHandler(deps: AiStudioDeps): JobHandler {
  return async (ctx: JobHandlerContext) => {
    const { editId } = payloadSchema.parse(ctx.payload);
    const prisma = deps.assets.prisma;
    const row = await prisma.patternEdit.findUnique({ where: { id: editId } });
    if (!row) return { skipped: 'not_found' };
    if (row.status === 'succeeded' || row.status === 'failed') return { skipped: row.status };
    const stage = async (text: string) => {
      await prisma.patternEdit.update({
        where: { id: row.id },
        data: { status: 'running', stage: text },
      });
      await ctx.heartbeat();
    };
    try {
      await stage('Reading the marks');
      const wc = await prisma.workingCopy.findFirst({
        where: { organizationId: row.organizationId, designId: row.designId },
      });
      if (!wc) throw new Error('The design no longer exists');
      const state = readAnyVersion(wc.state).state;
      const pieces = state.patternPieces ?? [];
      const markups: Markup[] = ((row.markups as unknown[]) ?? []).map((m) =>
        markupSchema.parse(m),
      );
      const numbers = new Map(markups.map((m, i) => [m.id, i + 1]));
      const marked = pieces
        .filter((p) => markups.some((m) => m.pieceId === p.pieceId))
        .slice(0, MAX_PICTURES);
      const images: AiImageInput[] = [];
      for (const p of marked) {
        const png = await sharp(Buffer.from(markedPieceSvg(p, markups, numbers)))
          .flatten({ background: '#ffffff' })
          .png()
          .toBuffer();
        images.push({
          mediaType: 'image/png',
          data: new Uint8Array(png),
          label: `${p.name} with the designer's marks`,
        });
      }
      const provider = await studioProvider(deps, row.organizationId, row.provider, {
        record: usageRecorder(prisma, row.organizationId, ctx.job.id, {
          type: 'pattern_edit',
          id: row.id,
        }),
        stage,
      });
      await stage('Changing the pattern');
      const proposal = await proposePatternEdit(
        { description: patternDescription(state), pieces, markups, note: row.note },
        images,
        { provider },
      );
      await prisma.patternEdit.update({
        where: { id: row.id },
        data: {
          status: 'succeeded',
          stage: null,
          proposal: JSON.parse(JSON.stringify(proposal)) as object,
          completedAt: new Date(),
        },
      });
      ctx.logger.info(
        { editId, pieces: proposal.pieces.length, warnings: proposal.warnings.length },
        'pattern edit proposed',
      );
      return { pieces: proposal.pieces.length };
    } catch (err) {
      ctx.logger.warn({ err, editId }, 'pattern edit failed');
      await prisma.patternEdit.update({
        where: { id: row.id },
        data: {
          status: 'failed',
          stage: null,
          error: errorOf(err) as object,
          completedAt: new Date(),
        },
      });
      return { failed: errorOf(err).kind ?? 'error' };
    }
  };
}
