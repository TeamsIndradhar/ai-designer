import type { AiImageInput } from '@ai-designer/ai';
import {
  type ConversationReply,
  type ConversationTurn,
  conversationPicturePrompt,
  converse,
  markedPieceSvg,
  patternDescription,
  patternEditProposalSchema,
  patternFlatViews,
  proposePatternEdit,
} from '@ai-designer/design-ai';
import {
  type GarmentDesignState,
  type Markup,
  markupSchema,
  readAnyVersion,
} from '@ai-designer/garment-model';
import sharp from 'sharp';
import { z } from 'zod';

import {
  type AiStudioDeps,
  aiRun,
  errorOf,
  loadImage,
  STOPPED,
  storeImage,
  studioProvider,
} from './ai-studio.js';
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
      if (row.conversationId) {
        await answerMessage(deps, ctx, row, { state, images, provider, step });
        return { answered: true };
      }
      await step(3, 'Asking the AI to change the pattern');
      const proposal = await proposePatternEdit(
        {
          description: patternDescription(state),
          pieces,
          markups,
          note: row.note,
          ...(prompted ? { prompt: { pieceIds: scope, spec: state.patternSpec ?? null } } : {}),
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

interface StoredAnswer {
  text: string;
  pieceIds: string[];
  pictures: { assetId: string; title: string }[];
  pictureError: string | null;
}

/** Earlier messages the AI is reminded of. */
const MAX_TURNS = 20;

/**
 * One message of a conversation (ADR-131): the AI reads what was said before, answers in words and,
 * when asked, proposes a pattern change or has one picture drawn. The words are kept even when the
 * picture fails.
 */
async function answerMessage(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  row: {
    id: string;
    organizationId: string;
    designId: string;
    displayId: string;
    conversationId: string | null;
    note: string;
    pieceIds: string[];
    createdBy: string | null;
    createdAt: Date;
  },
  run: {
    state: GarmentDesignState;
    images: AiImageInput[];
    provider: Awaited<ReturnType<typeof studioProvider>>;
    step: (n: number, text: string) => Promise<void>;
  },
): Promise<void> {
  const { state, provider, step } = run;
  const prisma = deps.assets.prisma;
  const before = await prisma.patternEdit.findMany({
    where: {
      organizationId: row.organizationId,
      designId: row.designId,
      conversationId: row.conversationId,
      status: 'succeeded',
      createdAt: { lt: row.createdAt },
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_TURNS,
  });
  before.reverse();
  const earlier = before.map((r): ConversationTurn => {
    const answer = r.answer as unknown as StoredAnswer | null;
    const proposal = r.proposal ? patternEditProposalSchema.safeParse(r.proposal) : null;
    return {
      note: r.note,
      text: answer?.text ?? '',
      proposal: proposal?.success ? proposal.data : null,
      decision: (r.decision as ConversationTurn['decision']) ?? null,
      pictures: answer?.pictures.map((p) => p.title) ?? [],
    };
  });
  const lastPictureId = before
    .flatMap((r) => (r.answer as unknown as StoredAnswer | null)?.pictures ?? [])
    .at(-1)?.assetId;
  const last = lastPictureId
    ? await loadImage(deps, row.organizationId, lastPictureId).catch(() => null)
    : null;
  const lastImage = last ? { ...last.image, label: 'last picture' } : null;

  await step(3, 'Writing the answer');
  const reply = await converse(
    {
      state,
      message: row.note,
      pieceIds: row.pieceIds,
      earlier,
      canDraw: provider.capabilities.imageGeneration,
    },
    [...run.images, ...(lastImage ? [lastImage] : [])],
    { provider },
  );
  const answer: StoredAnswer = {
    text: reply.text,
    pieceIds: reply.pieceIds,
    pictures: [],
    pictureError: null,
  };
  if (reply.picture) {
    await step(4, 'Drawing the picture');
    try {
      const assetId = await drawPicture(deps, ctx, row, state, provider, reply.picture, lastImage);
      answer.pictures.push({ assetId, title: reply.picture.title || 'Picture' });
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.logger.warn({ err, editId: row.id }, 'conversation picture failed');
      answer.pictureError = errorOf(err).message;
    }
  }
  await prisma.patternEdit.update({
    where: { id: row.id },
    data: {
      status: 'succeeded',
      stage: null,
      answer: JSON.parse(JSON.stringify(answer)) as object,
      ...(reply.proposal ? { proposal: JSON.parse(JSON.stringify(reply.proposal)) as object } : {}),
      completedAt: new Date(),
    },
  });
}

async function drawPicture(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  row: {
    id: string;
    organizationId: string;
    designId: string;
    displayId: string;
    createdBy: string | null;
  },
  state: GarmentDesignState,
  provider: Awaited<ReturnType<typeof studioProvider>>,
  picture: NonNullable<ConversationReply['picture']>,
  last: AiImageInput | null,
): Promise<string> {
  const flatSvg = patternFlatViews(state)[0]?.svg;
  const flatPng = flatSvg
    ? await sharp(Buffer.from(flatSvg))
        .resize({ width: 1024 })
        .flatten({ background: '#ffffff' })
        .png()
        .toBuffer()
        .catch(() => null)
    : null;
  const flat: AiImageInput | null = flatPng
    ? { mediaType: 'image/png', data: new Uint8Array(flatPng), label: 'garment flat' }
    : null;
  const out = await provider.generateImage({
    task: 'image_prompt_design',
    prompt: conversationPicturePrompt(state, picture, { flat: !!flat, last: !!last }),
    referenceImages: [flat, last].filter((x): x is AiImageInput => !!x),
    aspect: 'portrait',
  });
  const design = await deps.assets.prisma.design.findFirst({
    where: { id: row.designId },
    select: { projectId: true },
  });
  return storeImage(deps, {
    organizationId: row.organizationId,
    projectId: design?.projectId ?? null,
    buffer: await sharp(Buffer.from(out.image.data)).png().toBuffer(),
    fileName: `${row.displayId}-conversation.png`,
    assetType: 'generated_image',
    provenance: { sourceType: 'ai_job', sourceEntityId: row.id, jobId: ctx.job.id },
    createdBy: row.createdBy,
  });
}
