import type { AiImageInput, ModelRef } from '@ai-designer/ai';
import {
  LOOK_VIEW_TITLES,
  type LookStyle,
  type LookView,
  lookPrompt,
  patternFlatViews,
  surfaceLines,
  withCurrentMaterials,
} from '@ai-designer/design-ai';
import { canonicalJson, readAnyVersion, sha256Hex } from '@ai-designer/garment-model';
import {
  type DesignGarment,
  designGarments,
  patternSheetSvg,
  piecesOfGarment,
} from '@ai-designer/pattern-model';
import sharp from 'sharp';
import { z } from 'zod';

import {
  type AiStudioDeps,
  errorOf,
  loadImage,
  storeImage,
  studioProvider,
  aiRun,
  STOPPED,
  stepper,
} from './ai-studio.js';
import type { JobHandler, JobHandlerContext } from './durable-job-processor.js';
import { type DesignFabrics, loadFabrics, NO_FABRICS } from './fabric.js';

const ALL_VIEWS: readonly LookView[] = ['front', 'back', 'left', 'right'];
const payloadSchema = z.object({ lookId: z.uuid() });

interface StoredView {
  view: LookView;
  /** Line sketches: the garment of the set (`main`, `shorts`…); null for a model look. */
  garment: string | null;
  garmentName: string | null;
  assetId: string | null;
  note: string | null;
}

/**
 * `look.generate` (ADR-064): draws the garment sewn from the pattern pieces of one committed
 * revision. The drawings to make are the row's initial `views` (written by the API): on a model,
 * one per chosen view (whole outfit); as a line sketch, one per garment and view (front/back), each
 * garment on its own. Inputs to the image model are the patterns only: the pattern sheet (of that
 * garment for a sketch) and the first drawing made from it (so the others match). The original
 * sketch and reference photos are never sent — the look shows the edited patterns.
 * Each view is stored as soon as it is ready so the editor shows progress; a failed view is
 * recorded with its reason and the others still run. The design is never changed.
 */
export function lookHandler(deps: AiStudioDeps): JobHandler {
  return (ctx: JobHandlerContext) => drawLook(deps, ctx, payloadSchema.parse(ctx.payload).lookId);
}

/**
 * Draws one look: the job above, or the tech pack's job for its cover (ADR-130), which then reports
 * the steps as its own through `onStep`.
 */
export async function drawLook(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  lookId: string,
  onStep?: (label: string) => Promise<void>,
  /** The image model picked for the tech pack (ADR-132). */
  imageModel?: ModelRef | null,
): Promise<Record<string, unknown>> {
  const prisma = deps.assets.prisma;
  const row = await prisma.designLook.findUnique({ where: { id: lookId } });
  if (!row) return { skipped: 'not_found' };
  if (['succeeded', 'failed', 'cancelled'].includes(row.status)) return { skipped: row.status };
  // The drawings to make (placeholders written by the API); rows without them draw all four.
  const stored = ((row.views as Partial<StoredView>[] | null) ?? []).filter(
    (v): v is Partial<StoredView> & { view: LookView } => ALL_VIEWS.includes(v.view as LookView),
  );
  const views: StoredView[] = (
    stored.length
      ? stored
      : ALL_VIEWS.map((view): Partial<StoredView> & { view: LookView } => ({ view }))
  ).map((v) => ({
    view: v.view,
    garment: v.garment ?? null,
    garmentName: v.garmentName ?? null,
    assetId: null,
    note: null,
  }));
  const save = async (data: { stage?: string | null; status?: string }) => {
    await prisma.designLook.update({
      where: { id: row.id },
      data: { status: 'running', ...data, views: JSON.parse(JSON.stringify(views)) as object },
    });
    await ctx.heartbeat();
  };
  const stage = (text: string) => save({ stage: text });
  const own = stepper(ctx, 1 + views.length, stage);
  const steps = {
    next: async (label: string) => {
      if (!onStep) return own.next(label);
      await stage(label);
      await onStep(label);
    },
  };
  try {
    await steps.next('Reading the patterns');
    const revision = await prisma.designRevision.findFirst({
      where: { id: row.revisionId, organizationId: row.organizationId, designId: row.designId },
    });
    if (!revision) throw new Error('The revision no longer exists');
    if (sha256Hex(canonicalJson(revision.snapshot)) !== revision.contentHash)
      throw new Error('The revision failed its integrity check');
    const state = withCurrentMaterials(readAnyVersion(revision.snapshot).state);
    const pieces = state.patternPieces ?? [];
    if (!pieces.length) throw new Error('The revision has no pattern pieces');
    const design = await prisma.design.findFirst({
      where: { id: row.designId },
      select: { projectId: true },
    });
    const provider = await studioProvider(deps, row.organizationId, row.provider, {
      ...aiRun(deps, ctx, row.organizationId, { type: 'design_look', id: row.id }),
      stage,
      prefer: imageModel ? { operation: 'image_generation', ref: imageModel } : null,
    });

    // The pattern sheet is the source of the shape (names, cut, sizes printed on each piece);
    // a line sketch of one garment of a set gets the sheet of that garment only.
    const garments: DesignGarment[] = state.patternSpec ? designGarments(state.patternSpec) : [];
    const piecesFor = (key: string | null) => {
      if (!key || !garments.length) return pieces;
      const own = piecesOfGarment(pieces, garments, key);
      return own.length ? own : pieces;
    };
    const sheets = new Map<string, AiImageInput>();
    const sheetFor = async (key: string | null) => {
      const id = key ?? '*';
      let sheet = sheets.get(id);
      if (!sheet) {
        const png = await sharp(Buffer.from(patternSheetSvg(piecesFor(key))), { density: 72 })
          .resize({ width: 1600, height: 1600, fit: 'inside' })
          .flatten({ background: '#ffffff' })
          .png()
          .toBuffer();
        sheet = {
          mediaType: 'image/png',
          data: new Uint8Array(png),
          label: 'pattern sheet (source of the shape)',
        };
        sheets.set(id, sheet);
      }
      return sheet;
    };
    // Legacy 'realistic' looks were a dress form; they are drawn on a model now.
    const style: LookStyle = row.style === 'sketch' ? 'sketch' : 'model';
    // Model looks wear the design's colours (ADR-079) and trims: the flat drawn from the patterns in its
    // colours (the shape is still the pattern sheet's) and the fabric pictures.
    let coloured: AiImageInput | null = null;
    let fabrics: DesignFabrics = NO_FABRICS;
    // Trims (ADR-083) show on the coloured flat too.
    if (style === 'model' && (surfaceLines(state).length || state.trims?.length)) {
      fabrics = await loadFabrics(deps, row.organizationId, state, {
        provider,
        logger: ctx.logger,
        signal: ctx.signal,
      });
      const flat = patternFlatViews(state, fabrics.url)[0]?.svg;
      const png = flat
        ? await sharp(Buffer.from(flat))
            .resize({ width: 1024 })
            .flatten({ background: '#ffffff' })
            .png()
            .toBuffer()
            .catch(() => null)
        : null;
      if (png)
        coloured = {
          mediaType: 'image/png',
          data: new Uint8Array(png),
          label: 'coloured flat (colours and prints)',
        };
    }
    // Closures chosen from the materials (R5): their names and first pictures.
    const closures: NonNullable<Parameters<typeof lookPrompt>[1]['closures']> = {};
    const closureRefs: AiImageInput[] = [];
    if (style === 'model') {
      for (const k of ['buttons', 'zip'] as const) {
        const id = state.materialChoice?.[k];
        const m = id ? state.materials?.find((x) => x.id === id) : null;
        if (!m) continue;
        const pic = m.assetIds[0]
          ? await loadImage(deps, row.organizationId, m.assetIds[0]).catch(() => null)
          : null;
        if (pic)
          closureRefs.push({
            ...pic.image,
            label: `${k === 'buttons' ? 'buttons' : 'zip'} picture`,
          });
        closures[k] = { name: m.name, picture: !!pic };
      }
    }
    ctx.logger.info(
      { lookId: row.id, style, colouredFlat: !!coloured, fabrics: fabrics.refs.length },
      'look references',
    );
    const references = new Map<string, { view: LookView; image: AiImageInput }>();
    let lastError: ReturnType<typeof errorOf> | null = null;
    for (const [i, entry] of views.entries()) {
      const { view } = entry;
      const key = style === 'sketch' ? entry.garment : null;
      const reference = references.get(key ?? '*') ?? null;
      const sheet = await sheetFor(key);
      const what = entry.garmentName ? `${entry.garmentName.toLowerCase()} — ` : '';
      await steps.next(`Drawing the ${what}${LOOK_VIEW_TITLES[view].toLowerCase()}`);
      try {
        const out = await provider.generateImage({
          task: 'image_look_view',
          prompt: lookPrompt(view, {
            state,
            style,
            reference: reference?.view ?? null,
            garment:
              style === 'sketch'
                ? {
                    name: entry.garmentName ?? 'Garment',
                    pieces: piecesFor(key),
                    ofSet: garments.length > 1,
                  }
                : null,
            colours:
              style === 'model'
                ? { flat: !!coloured, fabrics: fabrics.refs.length, cloth: fabrics.cloth }
                : null,
            closures,
          }),
          // Only the patterns (and a drawing already made from them) — never the original
          // sketch or reference photos (ADR-064).
          referenceImages: [
            sheet,
            coloured,
            reference?.image,
            ...fabrics.refs,
            ...closureRefs,
          ].filter((x): x is AiImageInput => !!x),
          aspect: 'portrait',
        });
        // Normalize to PNG (the fake provider returns SVG placeholders).
        const png = await sharp(Buffer.from(out.image.data)).png().toBuffer();
        const assetId = await storeImage(deps, {
          organizationId: row.organizationId,
          projectId: design?.projectId ?? null,
          buffer: png,
          fileName: `${row.displayId}-${key && key !== 'main' ? `${key}-` : ''}${view}.png`,
          assetType: 'generated_image',
          provenance: { sourceType: 'ai_job', sourceEntityId: row.id, jobId: ctx.job.id },
          createdBy: row.createdBy,
        });
        if (!reference)
          references.set(key ?? '*', {
            view,
            image: { mediaType: 'image/png', data: new Uint8Array(png), label: `${view} view` },
          });
        views[i] = { ...entry, assetId, note: null };
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        lastError = errorOf(err);
        ctx.logger.warn({ err, lookId, view, garment: key }, 'look view failed');
        views[i] = { ...entry, assetId: null, note: `Not drawn: ${lastError.message}` };
      }
      await save({});
    }

    const drawn = views.filter((v) => v.assetId).length;
    await prisma.designLook.update({
      where: { id: row.id },
      data: {
        status: drawn > 0 ? 'succeeded' : 'failed',
        stage: null,
        views: JSON.parse(JSON.stringify(views)) as object,
        error: drawn > 0 || !lastError ? undefined : (lastError as object),
        completedAt: new Date(),
      },
    });
    return { views: drawn };
  } catch (err) {
    ctx.logger.warn({ err, lookId }, 'look preview failed');
    await prisma.designLook.update({
      where: { id: row.id },
      data: {
        status: ctx.signal.aborted ? 'cancelled' : 'failed',
        stage: null,
        views: JSON.parse(JSON.stringify(views)) as object,
        error: (ctx.signal.aborted ? STOPPED : errorOf(err)) as object,
        completedAt: new Date(),
      },
    });
    return { failed: errorOf(err).kind ?? 'error' };
  }
}
