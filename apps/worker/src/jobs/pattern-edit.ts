import type { AiImageInput } from '@ai-designer/ai';
import { markedPieceSvg, patternDescription, proposePatternEdit } from '@ai-designer/design-ai';
import { type Markup, markupSchema, readAnyVersion } from '@ai-designer/garment-model';
import sharp from 'sharp';
import { z } from 'zod';

import { type AiStudioDeps, aiRun, errorOf, STOPPED, studioProvider } from './ai-studio.js';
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
    if (['succeeded', 'failed', 'cancelled'].includes(row.status)) return { skipped: row.status };
    const stage = async (text: string) => {
      await prisma.patternEdit.update({
        where: { id: row.id },
        data: { status: 'running', stage: text },
      });
      await ctx.heartbeat();
    };
    /** The four steps shown as "step n of 4" (ADR-088). */
    const step = async (n: number, text: string) => {
      await ctx.progress(n, 4, text);
      await stage(text);
    };
    try {
      await step(1, 'Reading the request');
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
      // U5 (ADR-118): without marks the request is in words; the selected pieces (or none = the
      // whole garment) are drawn so the model sees them.
      const prompted = markups.length === 0;
      const scope = row.pieceIds ?? [];
      const marked = pieces
        .filter((p) =>
          prompted
            ? scope.length
              ? scope.includes(p.pieceId)
              : true
            : markups.some((m) => m.pieceId === p.pieceId),
        )
        .slice(0, MAX_PICTURES);
      await step(
        2,
        `Drawing ${marked.length} ${prompted ? '' : 'marked '}piece${marked.length === 1 ? '' : 's'}`,
      );
      const images: AiImageInput[] = [];
      for (const p of marked) {
        const png = await sharp(Buffer.from(markedPieceSvg(p, markups, numbers)))
          .flatten({ background: '#ffffff' })
          .png()
          .toBuffer();
        images.push({
          mediaType: 'image/png',
          data: new Uint8Array(png),
          label: prompted ? p.name : `${p.name} with the designer's marks`,
        });
      }
      const provider = await studioProvider(deps, row.organizationId, row.provider, {
        ...aiRun(deps, ctx, row.organizationId, { type: 'pattern_edit', id: row.id }),
        stage,
      });
      await step(3, 'Asking the AI to change the pattern');
      const proposal = await proposePatternEdit(
        {
          description: patternDescription(state),
          pieces,
          markups,
          note: row.note,
          ...(prompted
            ? { prompt: { pieceIds: scope, spec: state.patternSpec ?? null } }
            : {}),
        },
        images,
        { provider },
      );
      await step(4, 'Saving the proposal');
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
          status: ctx.signal.aborted ? 'cancelled' : 'failed',
          stage: null,
          error: (ctx.signal.aborted ? STOPPED : errorOf(err)) as object,
          completedAt: new Date(),
        },
      });
      return { failed: errorOf(err).kind ?? 'error' };
    }
  };
}
