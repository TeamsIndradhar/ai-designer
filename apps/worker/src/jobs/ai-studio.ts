import {
  type AiEnv,
  type AiImageInput,
  type AiProvider,
  AiProviderError,
  type AiProviderName,
  type AiTask,
  type AiUsage,
  type AttemptRecord,
  createAdapter,
  type DiscoveredModel,
  discoverModels,
  FAKE_MODELS,
  healthFrom,
  type ModelPreferences,
  type AiOperation,
  type ModelRef,
  planChain,
  readAiEnv,
  AiRoutingError,
  routedProvider,
  TASK_OPERATION,
} from '@ai-designer/ai';
import { type Provenance } from '@ai-designer/contracts';
import { newId, type PrismaClient } from '@ai-designer/db';
import {
  ANALYST_SYSTEM,
  type AnalysisResult,
  analyzeDesign,
  type AnalyzerImage,
  type ArtifactName,
  buildTechPack,
  designDescriptionForImages,
  designSummary,
  fakeResponders,
  imagePrompt,
  lookPrompt,
  type LibraryEntry,
  libraryEntryFromArtifact,
  TECHPACK_TEXT_SHAPE,
  type TechPackImage,
  type TechPackText,
  buildDocumentV2,
  documentHtml,
  techPackTextPrompt,
  techPackTextSchema,
  technicalFlats,
  type TechPackDocument,
  type TechPackSizing,
  reconstructionSvg,
  DEFAULT_PRESENTATION,
  type Presentation,
  readSketch,
  classifySketch,
  isDesignSheet,
  type SketchDesign,
  type SketchSheet,
  patternDescription,
  designToSketchPrompt,
  type FabricAudience,
  fabricDesignPrompt,
  type FabricSuggestions,
  photoToSketchPrompt,
  type PromptDesign,
  designChat,
  promptChat,
  promptDesignPrompt,
  promptToSketchPrompt,
  promptTrail,
  suggestFromFabric,
  patternSection,
  patternFlatViews,
  withCurrentMaterials,
} from '@ai-designer/design-ai';
import {
  canonicalJson,
  type GarmentDesignState,
  type PatternAudience,
  type PropertyValue,
  readAnyVersion,
  sha256Hex,
} from '@ai-designer/garment-model';
import { type AssetProcessingDeps, processAsset, storeGeneratedAsset } from '@ai-designer/media';
import { patternSheetSvg, sewingOrder } from '@ai-designer/pattern-model';
import { createSecretCipher } from '@ai-designer/secrets';
import type { Logger } from 'pino';
import sharp from 'sharp';
import { z } from 'zod';

import {
  type AiSubjectType,
  callTracer,
  type CallTracer,
  tracedProvider,
  withSignal,
} from './ai-trace.js';
import type { JobHandler, JobHandlerContext } from './durable-job-processor.js';
import { loadFabrics, NO_FABRICS } from './fabric.js';
import { drawLook } from './look.js';
import { loadMaskPictures } from './masks.js';
import { endSubject } from './subjects.js';

/**
 * AI studio jobs (ADR-056): `design.analysis` (Component 1) and `techpack.generate` (Component 3).
 * The worker reads input assets and library artifacts read-only and writes `design_analyses`,
 * `tech_packs`, `ai_usage_records` and generated assets (documented deviation from module
 * ownership: the worker is the AI runtime). Provider failures never crash the job: the row is
 * marked `failed` with the error kind so the user sees what happened.
 */

export interface AiStudioDeps {
  assets: AssetProcessingDeps;
  /** Defaults to `readAiEnv(process.env)`. */
  aiEnv?: AiEnv;
  /** Chromium for PDFs; undefined = Playwright's installed browser. */
  pdfChromiumPath?: string;
  /** Test hook: override the adapter per provider. */
  providerFactory?: (name: AiProviderName) => AiProvider;
}

const MAX_INPUT_EDGE = 1600;

export type UsageOutcome = 'succeeded' | 'failed' | 'outcome_unknown';
export type UsageSink = (
  usage: AiUsage,
  outcome: UsageOutcome,
  error?: AiProviderError | null,
) => Promise<void>;

/** Records every provider call (succeeded / failed / outcome_unknown) — never free when unknown. */
export function meteredProvider(inner: AiProvider, record: UsageSink): AiProvider {
  const failure = async (task: AiTask, model: string, started: number, err: unknown) => {
    const e = err instanceof AiProviderError ? err : null;
    const unknown = e ? e.kind === 'unavailable' : true;
    await record(
      {
        provider: inner.name,
        model,
        task,
        inputTokens: null,
        outputTokens: null,
        images: 0,
        latencyMs: Date.now() - started,
      },
      unknown ? 'outcome_unknown' : 'failed',
      e,
    ).catch(() => undefined);
  };
  return {
    name: inner.name,
    models: inner.models,
    capabilities: inner.capabilities,
    async generateStructured(req) {
      const started = Date.now();
      try {
        const out = await inner.generateStructured(req);
        await record(out.usage, 'succeeded');
        return out;
      } catch (err) {
        await failure(req.task, inner.models.text, started, err);
        throw err;
      }
    },
    async generateImage(req) {
      const started = Date.now();
      try {
        const out = await inner.generateImage(req);
        await record(out.usage, 'succeeded');
        return out;
      } catch (err) {
        await failure(req.task, inner.models.image, started, err);
        throw err;
      }
    },
  };
}

/** One AI processing record per provider call (ADR-057): operation, subject, attempt, error. */
export function usageRecorder(
  prisma: PrismaClient,
  organizationId: string,
  jobId: string,
  subject: { type: 'design_analysis' | 'tech_pack' | 'design_look' | 'pattern_edit'; id: string },
): UsageSink {
  const attempts = new Map<string, number>();
  return async (usage, outcome, error) => {
    const n = (attempts.get(usage.task) ?? 0) + 1;
    attempts.set(usage.task, n);
    await prisma.aiUsageRecord.create({
      data: {
        id: newId(),
        organizationId,
        jobId,
        provider: usage.provider,
        model: usage.model,
        task: usage.task,
        operation: TASK_OPERATION[usage.task],
        subjectType: subject.type,
        subjectId: subject.id,
        attempt: n,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        images: usage.images,
        latencyMs: Math.round(usage.latencyMs),
        outcome,
        errorKind: error?.kind ?? null,
        errorMessage: error?.message.slice(0, 300) ?? null,
      },
    });
  };
}

const PROVIDER_LABEL: Record<string, string> = { gemini: 'Gemini', openai: 'OpenAI', fake: 'Demo' };
const keyContext = (organizationId: string, provider: string) =>
  `ai-provider:${organizationId}:${provider}`;
const serverDiscovery = new Map<string, { at: number; models: DiscoveredModel[] }>();

/** Models and keys usable by an organization: its own encrypted keys first, then `.env` keys. */
async function loadCatalog(
  prisma: PrismaClient,
  env: AiEnv,
  organizationId: string,
): Promise<{ catalog: DiscoveredModel[]; keys: Partial<Record<string, string>> }> {
  const cipher = createSecretCipher({
    masterKey: process.env['SECRETS_MASTER_KEY'],
    devSecret: process.env['BETTER_AUTH_SECRET'],
  });
  const rows = await prisma.aiProviderConnection.findMany({ where: { organizationId } });
  const catalog: DiscoveredModel[] = [...FAKE_MODELS];
  const keys: Partial<Record<string, string>> = { fake: 'fake' };
  for (const provider of ['gemini', 'openai'] as const) {
    const row = rows.find((r) => r.provider === provider);
    if (row) {
      if (row.status !== 'connected') continue;
      keys[provider] = cipher.decrypt(row.encryptedKey, keyContext(organizationId, provider));
      catalog.push(...(row.models as unknown as DiscoveredModel[]));
      continue;
    }
    const key = provider === 'gemini' ? env.GEMINI_API_KEY : env.OPENAI_API_KEY;
    if (!key) continue;
    keys[provider] = key;
    let cached = serverDiscovery.get(provider);
    if (!cached || Date.now() - cached.at > 10 * 60_000) {
      try {
        cached = { at: Date.now(), models: await discoverModels(provider, key) };
      } catch {
        cached = { at: Date.now(), models: [] };
      }
      serverDiscovery.set(provider, cached);
    }
    catalog.push(...cached.models);
  }
  return { catalog, keys };
}

/**
 * The provider for a job (ADR-057): each task runs on the best compatible model for its operation
 * (organization preference → `.env` default → automatic ranking), with retries while a vendor is
 * busy and capability-safe fallback to other compatible models. Every call is metered; the
 * returned `history` is stored with the result.
 */
/**
 * "Step n of m" for a job (ADR-088): `next` moves on and shows the label; `total` grows when a run
 * turns out longer than first thought (one more picture to draw).
 */
export function stepper(
  ctx: JobHandlerContext,
  total: number,
  stage: (t: string) => Promise<void>,
) {
  let n = 0;
  return {
    total,
    async next(label: string) {
      n++;
      if (n > this.total) this.total = n;
      await ctx.progress(n, this.total, label);
      await stage(label);
    },
  };
}

/** The error stored on a run the designer stopped (ADR-088). */
export const STOPPED = { message: 'Stopped by the designer', kind: 'cancelled' };

/**
 * Usage metering, the "AI call" record and the Stop signal of one job's AI run (ADR-088): spread
 * into `studioProvider`'s options.
 */
export function aiRun(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  organizationId: string,
  subject: { type: AiSubjectType; id: string },
): { record: UsageSink; trace: CallTracer; signal: AbortSignal } {
  const prisma = deps.assets.prisma;
  const env = deps.aiEnv ?? readAiEnv(process.env);
  return {
    record: usageRecorder(prisma, organizationId, ctx.job.id, subject),
    trace: callTracer({
      prisma,
      storage: deps.assets.storage,
      bucket: deps.assets.buckets.derived,
      organizationId,
      jobId: ctx.job.id,
      subject,
      timeoutMs: env.AI_TIMEOUT_MS,
      logger: ctx.logger,
      notify: ctx.notify,
    }),
    signal: ctx.signal,
  };
}

export async function studioProvider(
  deps: AiStudioDeps,
  organizationId: string,
  requested: string,
  opts: {
    record: UsageSink;
    stage: (text: string) => Promise<void>;
    trace?: CallTracer;
    signal?: AbortSignal;
    /** The model the user picked for one operation; the usual fallbacks stay behind it. */
    prefer?: { operation: AiOperation; ref: ModelRef } | null;
  },
): Promise<AiProvider & { history: AttemptRecord[]; chains: Partial<Record<AiTask, ModelRef[]>> }> {
  const env = deps.aiEnv ?? readAiEnv(process.env);
  const prisma = deps.assets.prisma;
  const [{ catalog, keys }, settings, recent] = await Promise.all([
    loadCatalog(prisma, env, organizationId),
    prisma.aiSettings.findUnique({ where: { organizationId } }),
    prisma.aiUsageRecord.findMany({
      where: { organizationId, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } },
      select: {
        provider: true,
        model: true,
        outcome: true,
        errorMessage: true,
        errorKind: true,
        createdAt: true,
      },
      take: 500,
    }),
  ]);
  const plan = {
    catalog,
    preferences: {
      ...((settings?.preferences as ModelPreferences | undefined) ?? {}),
      ...(opts.prefer ? { [opts.prefer.operation]: opts.prefer.ref } : {}),
    },
    provider: requested as AiProviderName,
    env,
    health: healthFrom(recent),
    crossProviderFallback: settings?.crossProviderFallback ?? true,
  };
  const chains: Partial<Record<AiTask, ModelRef[]>> = {};
  const router = routedProvider({
    chainFor: (task) => (chains[task] ??= planChain(plan, TASK_OPERATION[task])),
    create: (ref) => {
      const metered = meteredProvider(
        deps.providerFactory
          ? deps.providerFactory(ref.provider)
          : createAdapter(ref, keys[ref.provider] ?? '', env, fakeResponders),
        opts.record,
      );
      return opts.trace ? tracedProvider(metered, ref, opts.trace) : metered;
    },
    busyRetries: env.AI_BUSY_RETRIES,
    busyWaitMs: env.AI_BUSY_WAIT_MS,
    onBusy: async ({ provider, model, waitMs, next }) =>
      opts.stage(
        next
          ? `${model} did not work — continuing with ${PROVIDER_LABEL[next.provider] ?? next.provider} ${next.model}`
          : `${PROVIDER_LABEL[provider] ?? provider} (${model}) is busy right now — trying again in ${Math.round(waitMs / 1000)} s`,
      ),
  });
  return withSignal(Object.assign(router, { chains }), opts.signal) as typeof router & {
    chains: typeof chains;
  };
}

export function errorOf(err: unknown): {
  message: string;
  kind: string | null;
  history?: AttemptRecord[];
} {
  const history = err instanceof AiRoutingError ? { history: err.history } : {};
  return { ...errorBase(err), ...history };
}

function errorBase(err: unknown): { message: string; kind: string | null } {
  if (err instanceof AiProviderError && err.kind === 'auth')
    return {
      message: `${PROVIDER_LABEL[err.provider] ?? err.provider} rejected the API key or denied access. Check the key in Settings → AI. (${err.message.slice(0, 200)})`,
      kind: err.kind,
    };
  if (err instanceof AiProviderError && err.kind === 'quota')
    return {
      message: `${PROVIDER_LABEL[err.provider] ?? err.provider} quota or billing limit reached for this key. (${err.message.slice(0, 200)})`,
      kind: err.kind,
    };
  if (err instanceof AiProviderError && (err.kind === 'unavailable' || err.kind === 'rate_limited'))
    return {
      message: `${PROVIDER_LABEL[err.provider] ?? err.provider} is overloaded or rate limited right now (we retried several times). Try again in a few minutes, or choose another provider.`,
      kind: err.kind,
    };
  if (err instanceof AiProviderError) return { message: err.message.slice(0, 500), kind: err.kind };
  return {
    message: (err instanceof Error ? err.message : String(err)).slice(0, 500),
    kind: null,
  };
}

/** Loads an asset of the organization and returns a provider-friendly image (≤ 1600 px). */
export async function loadImage(
  deps: AiStudioDeps,
  organizationId: string,
  assetId: string,
): Promise<{ image: AiImageInput; buffer: Buffer; width: number; height: number } | null> {
  const asset = await deps.assets.prisma.asset.findFirst({
    where: { id: assetId, organizationId, deletedAt: null, status: 'ready' },
  });
  if (!asset) return null;
  const raw = await deps.assets.storage.getObject(asset.bucket, asset.storageKey);
  if (asset.mediaType === 'image/svg+xml' || asset.mediaType === 'application/pdf') return null;
  const img = sharp(raw, { limitInputPixels: deps.assets.maxPixels }).rotate();
  const resized = img.resize({
    width: MAX_INPUT_EDGE,
    height: MAX_INPUT_EDGE,
    fit: 'inside',
    withoutEnlargement: true,
  });
  const isPng = asset.mediaType === 'image/png';
  const { data, info } = await (isPng ? resized.png() : resized.jpeg({ quality: 88 })).toBuffer({
    resolveWithObject: true,
  });
  return {
    image: { mediaType: isPng ? 'image/png' : 'image/jpeg', data: new Uint8Array(data) },
    buffer: data,
    width: info.width,
    height: info.height,
  };
}

/**
 * G2 (ADR-103): one design of a design sheet, cut from the full-resolution upload (box in 0–1 of
 * the image, with a small margin), as a PNG no larger than the provider input edge.
 */
export async function cropDesign(
  deps: AiStudioDeps,
  organizationId: string,
  assetId: string,
  box: NonNullable<SketchDesign['box']>,
): Promise<Buffer | null> {
  const asset = await deps.assets.prisma.asset.findFirst({
    where: { id: assetId, organizationId, deletedAt: null, status: 'ready' },
  });
  if (!asset || asset.mediaType === 'image/svg+xml' || asset.mediaType === 'application/pdf')
    return null;
  const raw = await deps.assets.storage.getObject(asset.bucket, asset.storageKey);
  const { data, info } = await sharp(raw, { limitInputPixels: deps.assets.maxPixels })
    .rotate()
    .toBuffer({ resolveWithObject: true });
  const r = designCropRect(box, info.width, info.height);
  if (!r) return null;
  return sharp(data)
    .extract(r)
    .resize({
      width: MAX_INPUT_EDGE,
      height: MAX_INPUT_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer();
}

/** Pixel rectangle of a design box (0–1) with a 3 % margin, clamped to the image. */
export function designCropRect(
  box: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } | null {
  const m = 0.03;
  const x0 = Math.max(0, box.x - m);
  const y0 = Math.max(0, box.y - m);
  const x1 = Math.min(1, box.x + box.w + m);
  const y1 = Math.min(1, box.y + box.h + m);
  if (box.w * width < 16 || box.h * height < 16) return null;
  const left = Math.round(x0 * width);
  const top = Math.round(y0 * height);
  const w = Math.min(width - left, Math.round((x1 - x0) * width));
  const h = Math.min(height - top, Math.round((y1 - y0) * height));
  return { left, top, width: w, height: h };
}

export async function storeImage(
  deps: AiStudioDeps,
  input: {
    organizationId: string;
    projectId: string | null;
    buffer: Buffer;
    fileName: string;
    assetType: 'generated_image' | 'export';
    provenance: Provenance;
    createdBy: string | null;
  },
): Promise<string> {
  const { assetId } = await storeGeneratedAsset(deps.assets, input);
  const outcome = await processAsset(deps.assets, assetId);
  if (outcome.status === 'rejected') throw new Error(`generated file rejected: ${outcome.reason}`);
  return assetId;
}

/** Library entries this organization can reuse (built-in, organization and the requester's own). */
async function loadLibrary(
  prisma: PrismaClient,
  organizationId: string,
  userId: string | null,
): Promise<LibraryEntry[]> {
  const rows = await prisma.artifact.findMany({
    where: {
      OR: [{ organizationId }, { organizationId: null }],
      deletedAt: null,
      lifecycleStatus: 'active',
      category: { notIn: ['fabric', 'lace', 'trim', 'embroidery', 'button', 'artwork'] },
      AND: [
        {
          OR: [
            { ownerScope: { not: 'user' } },
            ...(userId ? [{ ownerScope: 'user', ownerUserId: userId }] : []),
          ],
        },
      ],
    },
    include: { currentRevision: true },
    take: 500,
  });
  const entries: LibraryEntry[] = [];
  for (const a of rows) {
    if (!a.currentRevision) continue;
    const entry = libraryEntryFromArtifact({
      artifactId: a.id,
      artifactRevisionId: a.currentRevision.id,
      displayId: a.displayId,
      name: a.name,
      category: a.category,
      artifactType: a.artifactType,
      description: a.description,
      definition: a.currentRevision.definition as Record<string, unknown>,
      properties: a.currentRevision.properties as { visual?: Record<string, PropertyValue> },
    });
    if (entry) entries.push(entry);
  }
  return entries;
}

// ── design.analysis ─────────────────────────────────────────────────────────

const analysisPayload = z.object({ analysisId: z.uuid() });

export function designAnalysisHandler(deps: AiStudioDeps): JobHandler {
  return async (ctx: JobHandlerContext) => {
    const { analysisId } = analysisPayload.parse(ctx.payload);
    const prisma = deps.assets.prisma;
    const row = await prisma.designAnalysis.findUnique({ where: { id: analysisId } });
    if (!row) return { skipped: 'not_found' };
    if (['succeeded', 'failed', 'cancelled'].includes(row.status)) return { skipped: row.status };
    const stage = async (text: string) => {
      await prisma.designAnalysis.update({
        where: { id: row.id },
        data: { stage: text, status: 'running' },
      });
      await ctx.heartbeat();
    };
    // ADR-129: a prompt start whose pictures the user is still changing.
    const promptDesign =
      row.mode === 'prompt' && (row.result as { mode?: string } | null)?.mode === 'prompt_design'
        ? (row.result as unknown as PromptDesign)
        : null;
    // prepare (+ photo/fabric → sketch) + read + finish
    const steps = stepper(
      ctx,
      row.mode === 'sketch' || promptDesign
        ? 2
        : row.mode === 'photo' || row.mode === 'prompt'
          ? 3
          : 4,
      stage,
    );
    try {
      await steps.next('Preparing your images');
      const inputs = row.inputs as { assetId: string; role: string; fileName: string | null }[];
      const loaded: { buffer: Buffer; width: number; height: number }[] = [];
      const images: AnalyzerImage[] = [];
      for (const [index, input] of inputs.entries()) {
        const img = await loadImage(deps, row.organizationId, input.assetId);
        if (!img) throw new Error(`Input ${input.fileName ?? input.assetId} is not available`);
        loaded[index] = img;
        images.push({ index, role: input.role, fileName: input.fileName, image: img.image });
      }
      const library = await loadLibrary(prisma, row.organizationId, row.createdBy);
      const provider = await studioProvider(deps, row.organizationId, row.provider, {
        ...aiRun(deps, ctx, row.organizationId, { type: 'design_analysis', id: row.id }),
        stage,
      });
      // ADR-066: a photo or a fabric first becomes a line sketch; the sketch is then read as usual.
      const toPng = (data: Uint8Array) =>
        sharp(Buffer.from(data)).flatten({ background: '#ffffff' }).png().toBuffer();
      const keep = async (png: Buffer, name: string) =>
        storeImage(deps, {
          organizationId: row.organizationId,
          projectId: row.projectId,
          buffer: png,
          fileName: `${row.displayId}-${name}.png`,
          assetType: 'generated_image',
          provenance: { sourceType: 'ai_job', sourceEntityId: row.id, jobId: ctx.job.id },
          createdBy: row.createdBy,
        });
      const asImage = (png: Buffer, label: string): AiImageInput => ({
        mediaType: 'image/png',
        data: new Uint8Array(png),
        label,
      });
      const audienceOf = (a: string | null) =>
        ['women', 'men', 'girls', 'boys'].includes(a ?? '') ? (a as PatternAudience) : null;
      const finishSketch = async (sketch: object, extra: object) => {
        await prisma.designAnalysis.update({
          where: { id: row.id },
          data: {
            status: 'succeeded',
            stage: null,
            result: JSON.parse(
              JSON.stringify({
                ...sketch,
                ...extra,
                processing: { chains: provider.chains, history: provider.history },
              }),
            ) as object,
            completedAt: new Date(),
          },
        });
      };
      if (row.mode === 'photo') {
        await steps.next('Turning the photo into a line sketch');
        const drawn = await provider.generateImage({
          task: 'image_line_sketch',
          prompt: photoToSketchPrompt({
            garmentHint: row.garmentHint,
            notes: row.notes,
            views: images.length,
          }),
          referenceImages: images.map((i, n) => ({
            ...i.image,
            label: n === 0 ? 'garment photo' : `photo ${n + 1} of the same outfit`,
          })),
          aspect: 'portrait',
        });
        const png = await toPng(drawn.image.data);
        const sketchAssetId = await keep(png, 'line-sketch');
        const sketch = await readSketch(
          {
            images: [asImage(png, 'line sketch'), ...images.map((i) => i.image)],
            labels: [
              'line sketch',
              ...images.map((_, n) => `photo ${n + 1} of the same garment (details only)`),
            ],
            garmentHint: row.garmentHint,
            audience: audienceOf(row.audience),
            size: row.size,
            notes: row.notes,
          },
          { provider, progress: stage },
        );
        await finishSketch(sketch, { generated: { sketchAssetId } });
        return { family: sketch.spec.family, from: 'photo' };
      }
      if (promptDesign) {
        const ask = promptDesign.pending;
        if (!ask) throw new Error('Nothing was asked for');
        const before = ask.from === null ? null : (promptDesign.versions[ask.from] ?? null);
        await steps.next(before ? 'Reading your message' : 'Drawing your design');
        const reference = before ? await loadImage(deps, row.organizationId, before.assetId) : null;
        if (before && !reference) throw new Error('The picture to change is not available');
        // ADR-132: a message is answered in words first; a question gets no new picture. When no text
        // model answers, the words are taken as the change, as before.
        const chat = promptChat(promptDesign);
        const answer = before
          ? await designChat(
              {
                chat,
                message: ask.prompt,
                version: ask.from! + 1,
                audience: ask.audience ?? row.audience,
                garmentHint: row.garmentHint,
              },
              { ...reference!.image, label: `version ${ask.from! + 1}` },
              { provider },
            ).catch((err: unknown) => {
              if (ctx.signal.aborted) throw err;
              ctx.logger.warn({ err, analysisId: row.id }, 'design chat failed; drawing the words');
              return null;
            })
          : null;
        const said = {
          prompt: ask.prompt,
          reply: answer?.reply.trim() || null,
          from: ask.from,
        };
        if (answer && !answer.draw) {
          await finishSketch(
            {
              mode: 'prompt_design',
              output: promptDesign.output,
              versions: promptDesign.versions,
              chat: [...chat, { ...said, version: null }],
            },
            {},
          );
          return { versions: promptDesign.versions.length, from: 'prompt' };
        }
        const change = answer?.change || ask.prompt;
        const audience = answer?.wearer ?? ask.audience ?? row.audience;
        if (before) await stage('Drawing the change');
        const drawn = await provider.generateImage({
          task: ask.output === 'sketch' ? 'image_line_sketch' : 'image_prompt_design',
          prompt: promptDesignPrompt({
            output: ask.output,
            trail: ask.from === null ? [] : promptTrail(promptDesign.versions, ask.from),
            prompt: change,
            garmentHint: row.garmentHint,
            audience,
          }),
          referenceImages: reference
            ? [{ ...reference.image, label: 'the picture to change' }]
            : [],
          aspect: 'portrait',
        });
        const assetId = await keep(
          await toPng(drawn.image.data),
          `${ask.output === 'sketch' ? 'sketch' : 'picture'}-${promptDesign.versions.length + 1}`,
        );
        await finishSketch(
          {
            mode: 'prompt_design',
            output: ask.output,
            versions: [
              ...promptDesign.versions,
              {
                prompt: ask.prompt,
                output: ask.output,
                assetId,
                from: ask.from,
                ...(change !== ask.prompt ? { change } : {}),
                ...(audience ? { audience } : {}),
              },
            ],
            chat: [...chat, { ...said, version: promptDesign.versions.length }],
          },
          {},
        );
        return { versions: promptDesign.versions.length + 1, from: 'prompt' };
      }
      if (row.mode === 'prompt') {
        // ADR-124: the words become a line sketch, which is then read like an uploaded one.
        await steps.next('Drawing a line sketch from your description');
        const drawn = await provider.generateImage({
          task: 'image_line_sketch',
          prompt: promptToSketchPrompt({
            description: row.notes ?? '',
            garmentHint: row.garmentHint,
            audience: row.audience,
          }),
          referenceImages: [],
          aspect: 'portrait',
        });
        const png = await toPng(drawn.image.data);
        const sketchAssetId = await keep(png, 'line-sketch');
        await steps.next('Reading the sketch');
        const sketch = await readSketch(
          {
            images: [asImage(png, 'line sketch')],
            labels: ['line sketch'],
            garmentHint: row.garmentHint,
            audience: audienceOf(row.audience),
            size: row.size,
            notes: row.notes,
          },
          { provider, progress: stage },
        );
        await finishSketch(sketch, { generated: { sketchAssetId } });
        return { family: sketch.spec.family, from: 'prompt' };
      }
      if (row.mode === 'fabric') {
        const prev = row.result as (FabricSuggestions & { chosen?: number | null }) | null;
        const chosen = prev?.chosen ?? null;
        if (chosen === null || !prev?.suggestions?.[chosen]) {
          // Step 1: read the fabric and suggest garments (the user picks one).
          const suggestions = await suggestFromFabric(
            {
              images: images.map((i) => i.image),
              audience: audienceOf(row.audience) as FabricAudience | null,
              notes: row.notes,
            },
            { provider, progress: stage },
          );
          await prisma.designAnalysis.update({
            where: { id: row.id },
            data: {
              status: 'succeeded',
              stage: null,
              result: JSON.parse(
                JSON.stringify({
                  ...suggestions,
                  processing: { chains: provider.chains, history: provider.history },
                }),
              ) as object,
              completedAt: new Date(),
            },
          });
          return { suggestions: suggestions.suggestions.length };
        }
        // Step 2: the chosen garment drawn in the fabric, then its line sketch, then the reading.
        const s = prev.suggestions[chosen]!;
        await steps.next(`Designing the ${s.title.toLowerCase()} in your fabric`);
        const design = await provider.generateImage({
          task: 'image_fabric_design',
          prompt: fabricDesignPrompt(s, prev.fabric, row.notes),
          referenceImages: images.map((i, n) => ({
            ...i.image,
            label: n === 0 ? 'fabric swatch' : `fabric photo ${n + 1}`,
          })),
          aspect: 'portrait',
        });
        const designPng = await toPng(design.image.data);
        const designAssetId = await keep(designPng, 'design');
        await steps.next('Drawing the line sketch');
        const drawn = await provider.generateImage({
          task: 'image_line_sketch',
          prompt: designToSketchPrompt(s, row.notes),
          referenceImages: [asImage(designPng, 'design picture')],
          aspect: 'portrait',
        });
        const png = await toPng(drawn.image.data);
        const sketchAssetId = await keep(png, 'line-sketch');
        await steps.next('Reading the sketch');
        const sketch = await readSketch(
          {
            images: [asImage(png, 'line sketch'), asImage(designPng, 'design picture')],
            labels: ['line sketch', 'design picture of the same garment (details only)'],
            garmentHint: `${s.title} (${s.garmentType.replaceAll('_', ' ')})`,
            audience: s.audience,
            size: row.size,
            notes:
              [s.styleDetails.length ? `Details: ${s.styleDetails.join('; ')}` : null, row.notes]
                .filter(Boolean)
                .join('. ') || null,
          },
          { provider, progress: stage },
        );
        await finishSketch(sketch, {
          fabric: prev.fabric,
          bestFor: prev.bestFor,
          suggestions: prev.suggestions,
          chosen,
          generated: { sketchAssetId, designAssetId },
        });
        return { family: sketch.spec.family, from: 'fabric' };
      }
      if (row.mode === 'sketch') {
        // ADR-058: the AI reads the sketch; patterns are drafted by the engine when the user confirms.
        const audience = ['women', 'men', 'girls', 'boys'].includes(row.audience ?? '')
          ? (row.audience as PatternAudience)
          : null;
        const imageSizes = loaded.map((l) => (l ? { width: l.width, height: l.height } : null));
        const base = {
          garmentHint: row.garmentHint,
          audience,
          size: row.size,
          notes: row.notes,
        };
        // G2 (ADR-103): a design sheet stops after pass 1 — the user picks one design, then the
        // same analysis runs again on the crop of that design.
        const prev = row.result as (SketchSheet & { chosen?: number | null }) | null;
        const chosen =
          prev?.mode === 'sketch_sheet' && typeof prev.chosen === 'number'
            ? (prev.designs[prev.chosen] ?? null)
            : null;
        await steps.next('Reading the sketch');
        let readImages = images.map((i) => i.image);
        let classification = undefined as Awaited<ReturnType<typeof classifySketch>> | undefined;
        let sheet: object | undefined;
        if (prev && chosen) {
          let cropAssetId: string | null = null;
          if (chosen.box && inputs[0]) {
            const png = await cropDesign(deps, row.organizationId, inputs[0].assetId, chosen.box);
            if (png) {
              cropAssetId = await keep(png, `design-${prev.chosen! + 1}`);
              readImages = [asImage(png, 'sketch'), ...readImages.slice(1)];
            }
          }
          sheet = { designs: prev.designs, chosen: prev.chosen, cropAssetId };
        } else {
          classification = await classifySketch(
            { images: readImages, ...base },
            { provider, progress: stage },
          );
          if (isDesignSheet(classification)) {
            const result: SketchSheet = {
              mode: 'sketch_sheet',
              classification,
              designs: classification.designs,
              provider: provider.name,
              models: provider.models,
            };
            await prisma.designAnalysis.update({
              where: { id: row.id },
              data: {
                status: 'succeeded',
                stage: null,
                result: JSON.parse(
                  JSON.stringify({
                    ...result,
                    imageSizes,
                    processing: { chains: provider.chains, history: provider.history },
                  }),
                ) as object,
                completedAt: new Date(),
              },
            });
            return { designs: classification.designs.length };
          }
        }
        const sketch = await readSketch(
          {
            images: readImages,
            ...base,
            design: chosen?.label ?? null,
            ...(classification ? { classification } : {}),
          },
          { provider, progress: stage },
        );
        await prisma.designAnalysis.update({
          where: { id: row.id },
          data: {
            status: 'succeeded',
            stage: null,
            result: JSON.parse(
              JSON.stringify({
                ...sketch,
                imageSizes,
                ...(sheet ? { sheet } : {}),
                processing: { chains: provider.chains, history: provider.history },
              }),
            ) as object,
            completedAt: new Date(),
          },
        });
        return { family: sketch.spec.family, size: sketch.spec.size };
      }
      await steps.next('Reading the design');
      const result = await analyzeDesign(
        { images, notes: row.notes, garmentHint: row.garmentHint, audience: row.audience },
        { provider, library, progress: stage },
      );
      await steps.next('Cutting out component images');
      const crops = await cropComponents(deps, ctx.logger, row, result, loaded, ctx.job.id);
      await prisma.designAnalysis.update({
        where: { id: row.id },
        data: {
          status: 'succeeded',
          stage: null,
          result: JSON.parse(
            JSON.stringify({
              ...result,
              imageSizes: loaded.map((l) => (l ? { width: l.width, height: l.height } : null)),
              processing: { chains: provider.chains, history: provider.history },
            }),
          ) as object,
          crops,
          completedAt: new Date(),
        },
      });
      return {
        components: result.decomposition.components.length,
        libraryReuse: result.libraryReuseFor.length,
      };
    } catch (err) {
      ctx.logger.warn({ err, analysisId }, 'design analysis failed');
      await prisma.designAnalysis.update({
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

async function cropComponents(
  deps: AiStudioDeps,
  logger: Logger,
  row: { id: string; organizationId: string; projectId: string; createdBy: string | null },
  result: AnalysisResult,
  loaded: readonly { buffer: Buffer; width: number; height: number }[],
  jobId: string,
): Promise<Record<string, string>> {
  const crops: Record<string, string> = {};
  for (const c of result.decomposition.components.slice(0, 30)) {
    const r = c.region;
    const src = r ? loaded[r.imageIndex] : undefined;
    if (!r || !src || c.componentType === 'garment_body') continue;
    // A little margin around the region so the part reads in context.
    const pad = 0.04;
    const left = Math.max(0, Math.floor((r.x - pad) * src.width));
    const top = Math.max(0, Math.floor((r.y - pad) * src.height));
    const width = Math.min(src.width - left, Math.ceil((r.width + 2 * pad) * src.width));
    const height = Math.min(src.height - top, Math.ceil((r.height + 2 * pad) * src.height));
    if (width < 8 || height < 8) continue;
    try {
      const buffer = await sharp(src.buffer)
        .extract({ left, top, width, height })
        .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .png()
        .toBuffer();
      crops[c.key] = await storeImage(deps, {
        organizationId: row.organizationId,
        projectId: row.projectId,
        buffer,
        fileName: `${c.key}.png`,
        assetType: 'generated_image',
        provenance: { sourceType: 'ai_job', sourceEntityId: row.id, jobId },
        createdBy: row.createdBy,
      });
    } catch (err) {
      logger.warn({ err, key: c.key }, 'component crop failed');
    }
  }
  return crops;
}

// ── techpack.generate ───────────────────────────────────────────────────────

const techPackPayload = z.object({ techPackId: z.uuid(), pdfOnly: z.boolean().optional() });

interface TechPackOptions {
  modelImages?: boolean;
  /** The look page (ADR-085). */
  images?: 'model' | 'mannequin' | 'both' | 'none';
  presentation?: Presentation;
  revisionLabel?: string;
  designName?: string;
  designDisplayId?: string;
  projectName?: string;
  /** Size chart request, checked by the API (ADR-067). */
  sizing?: TechPackSizing;
  /** R7 (ADR-098): the build-only documents. Absent: the older full tech pack. */
  kind?: 'techpack' | 'body' | 'details';
  cuttingLayout?: boolean;
  costing?: boolean;
  /** Also the body measurements of every size (ADR-126). */
  bodyMeasurements?: boolean;
  /** Also the sewing instructions, by this model or the default (ADR-128). */
  sewingInstructions?: boolean;
  model?: ModelRef;
  /** The image model that draws the cover (ADR-132). */
  imageModel?: ModelRef;
  toBeSpecified?: string[];
  /** The look on the cover; without a picture yet (`assetId` null) this job draws it (ADR-130). */
  cover?: {
    lookId: string;
    lookDisplayId: string;
    assetId: string | null;
    note?: string | null;
  } | null;
  /** Why no picture is drawn for the cover (no image model, allowance used up). */
  coverNote?: string | null;
  designerName?: string | null;
}

async function artifactNames(
  prisma: PrismaClient,
  organizationId: string,
  state: GarmentDesignState,
): Promise<Map<string, ArtifactName>> {
  const ids = new Set<string>();
  for (const c of state.components) {
    for (const b of c.artifactBindings) ids.add(b.artifactRevisionId);
    const fabric = c.properties['material.fabric_ref']?.value;
    if (typeof fabric === 'string') ids.add(fabric);
  }
  const rows = await prisma.artifactRevision.findMany({
    where: {
      id: { in: [...ids] },
      OR: [{ organizationId }, { organizationId: null }],
    },
    include: { artifact: { select: { name: true, category: true } } },
  });
  const map = new Map<string, ArtifactName>();
  for (const r of rows) {
    const props = r.properties as {
      visual?: Record<string, PropertyValue>;
      physical?: Record<string, PropertyValue>;
    };
    const color = props.visual?.['appearance.color']?.value;
    const composition =
      props.physical?.['material.composition']?.value ??
      props.physical?.['material.fiber_content']?.value;
    map.set(r.id, {
      name: r.artifact.name,
      category: r.artifact.category,
      color: typeof color === 'string' ? color : null,
      composition: typeof composition === 'string' ? composition : null,
    });
  }
  return map;
}

type ImageKind = 'front' | 'back' | 'side' | 'mannequin' | 'model';
const IMAGE_TITLES: Record<ImageKind, string> = {
  front: 'Front view',
  back: 'Back view',
  side: 'Side view',
  mannequin: 'On a mannequin',
  model: 'On a model',
};
const IMAGE_TASK: Record<ImageKind, AiTask> = {
  front: 'image_design_view',
  back: 'image_design_view',
  side: 'image_design_view',
  mannequin: 'image_mannequin',
  model: 'image_model',
};

export function techPackHandler(deps: AiStudioDeps): JobHandler {
  return async (ctx: JobHandlerContext) => {
    const payload = techPackPayload.parse(ctx.payload);
    const { techPackId } = payload;
    const prisma = deps.assets.prisma;
    const row = await prisma.techPack.findUnique({ where: { id: techPackId } });
    if (!row) return { skipped: 'not_found' };
    const options = row.options as TechPackOptions;
    if (payload.pdfOnly) {
      if (row.status !== 'succeeded' || !row.document) return { skipped: 'not_ready' };
      const doc = row.document as unknown as TechPackDocument;
      const dataUris = await dataUrisFor(deps, row.organizationId, doc);
      const pdf = await printPdf(deps, row, doc, options, dataUris, ctx.job.id, ctx.logger);
      await prisma.techPack.update({
        where: { id: row.id },
        data: {
          pdfAssetId: pdf.assetId ?? row.pdfAssetId,
          pdfStatus: pdf.assetId ? 'ready' : 'failed',
          pdfError: pdf.error,
        },
      });
      return { pdf: !!pdf.assetId };
    }
    if (['succeeded', 'failed', 'cancelled'].includes(row.status)) return { skipped: row.status };
    const stage = async (text: string) => {
      await prisma.techPack.update({
        where: { id: row.id },
        data: { stage: text, status: 'running' },
      });
      await ctx.heartbeat();
    };
    // read + notes + images + components + assemble + PDF (images counted once known)
    const steps = stepper(ctx, 5, stage);
    try {
      await steps.next('Reading the committed design');
      const revision = await prisma.designRevision.findFirst({
        where: { id: row.revisionId, organizationId: row.organizationId, designId: row.designId },
      });
      if (!revision) throw new Error('The revision no longer exists');
      if (sha256Hex(canonicalJson(revision.snapshot)) !== revision.contentHash)
        throw new Error('The revision failed its integrity check');
      const design = await prisma.design.findFirst({
        where: { id: row.designId },
        select: { projectId: true },
      });
      const state = withCurrentMaterials(readAnyVersion(revision.snapshot).state);
      const artifacts = await artifactNames(prisma, row.organizationId, state);
      const provider = await studioProvider(deps, row.organizationId, row.provider, {
        ...aiRun(deps, ctx, row.organizationId, { type: 'tech_pack', id: row.id }),
        stage,
        prefer: options.model ? { operation: 'techpack_documentation', ref: options.model } : null,
      });
      const projectId = design?.projectId ?? null;
      if (options.kind)
        return await buildOnly(deps, ctx, { row, state, artifacts, provider, options, steps });
      const dataUris = new Map<string, string>();
      const store = async (
        buffer: Buffer,
        fileName: string,
        assetType: 'generated_image' | 'export',
      ) =>
        storeImage(deps, {
          organizationId: row.organizationId,
          projectId,
          buffer,
          fileName,
          assetType,
          provenance: { sourceType: 'ai_job', sourceEntityId: row.id, jobId: ctx.job.id },
          createdBy: row.createdBy,
        });

      // Final geometry first: the editable reconstruction (and the technical flat for shirts).
      const reconstructed = (['front', 'back'] as const)
        .map((view) => ({ view, svg: reconstructionSvg(state, view) }))
        .filter((v): v is { view: 'front' | 'back'; svg: string } => !!v.svg)
        .map((v): TechPackImage => ({
          key: `garment_${v.view}`,
          title: `Garment — ${v.view} (final geometry)`,
          kind: 'reconstruction',
          svg: v.svg,
        }));
      const patternFirst = !!state.patternSpec;
      // Pattern-first: the flats drawn from the patterns, in the design's colours (ADR-079).
      const fabrics = patternFirst
        ? await loadFabrics(deps, row.organizationId, state, {
            provider: options.images === 'none' ? null : provider,
            logger: ctx.logger,
            signal: ctx.signal,
          })
        : NO_FABRICS;
      const flats = patternFirst ? patternFlatViews(state, fabrics.url) : technicalFlats(state);
      // Original uploads: references for the document and the image model.
      const references: TechPackImage[] = [];
      let original: AiImageInput | null = null;
      for (const src of (state.sources ?? []).filter(
        (x) => x.role === 'sketch' || x.role === 'reference',
      )) {
        const img = await loadImage(deps, row.organizationId, src.assetId).catch(() => null);
        if (!img) continue;
        dataUris.set(
          src.assetId,
          `data:${img.image.mediaType};base64,${img.buffer.toString('base64')}`,
        );
        references.push({
          key: `original_${src.assetId}`,
          title: src.label ? `Original — ${src.label}` : `Original ${src.role}`,
          kind: 'original',
          assetId: src.assetId,
        });
        original ??= { ...img.image, label: `original ${src.role} (reference only)` };
      }
      // The image model follows the final drawing; the original only helps with look and feel.
      let reference: AiImageInput | null = null;
      const drawing = patternFirst
        ? (flats[0]?.svg ?? reconstructed[0]?.svg)
        : (reconstructed[0]?.svg ?? flats[0]?.svg);
      if (drawing) {
        const png = await sharp(Buffer.from(drawing))
          .resize({ width: 1024 })
          .flatten({ background: '#ffffff' })
          .png()
          .toBuffer();
        reference = {
          mediaType: 'image/png',
          data: new Uint8Array(png),
          label: 'finalized garment drawing',
        };
      }
      const imageRefs = [reference, original, ...fabrics.refs].filter(
        (x): x is AiImageInput => !!x,
      );

      await steps.next('Drafting construction notes');
      let text: TechPackText | null = null;
      try {
        text = (
          await provider.generateStructured({
            task: 'techpack_text',
            system: ANALYST_SYSTEM,
            prompt: techPackTextPrompt({
              state,
              summary: patternFirst
                ? {
                    garment: patternDescription(state),
                    pattern: patternSection(state),
                    // ADR-060: the deterministic order from the parts, for the AI to refine.
                    proposedSewingOrder: state.patternSpec
                      ? sewingOrder({
                          patternSpec: state.patternSpec,
                          components: state.components,
                          patternPieces: state.patternPieces ?? [],
                        }).map((x) => `${x.step}. ${x.title}: ${x.detail}`)
                      : [],
                  }
                : designSummary(state, artifacts),
            }),
            images: imageRefs,
            schema: techPackTextSchema,
            shapeHint: TECHPACK_TEXT_SHAPE,
          })
        ).data;
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        ctx.logger.warn({ err, techPackId }, 'tech pack text failed; using generic steps');
      }

      // The look page (ADR-085): the garment on a model, a mannequin or both. Pattern-first designs
      // are drawn like a look preview — from the pattern sheet of this revision (pencil edits
      // included), the coloured flat with its trims and the fabric pictures; no original sketch.
      const which = options.images ?? (options.modelImages === false ? 'none' : 'both');
      const kinds: ('model' | 'mannequin')[] =
        which === 'both' ? ['model', 'mannequin'] : which === 'none' ? [] : [which];
      const presentation = options.presentation ?? DEFAULT_PRESENTATION;
      let lookRefs: AiImageInput[] = imageRefs;
      if (patternFirst && kinds.length) {
        const sheetPng = await sharp(
          Buffer.from(patternSheetSvg(state.patternPieces ?? [], { trims: state.trims ?? [] })),
          { density: 72 },
        )
          .resize({ width: 1600, height: 1600, fit: 'inside' })
          .flatten({ background: '#ffffff' })
          .png()
          .toBuffer();
        lookRefs = [
          {
            mediaType: 'image/png',
            data: new Uint8Array(sheetPng),
            label: 'pattern sheet (source of the shape)',
          },
          ...(reference ? [{ ...reference, label: 'coloured flat (colours, prints, trims)' }] : []),
          ...fabrics.refs,
        ];
      }
      const description = patternDescription(state) ?? designDescriptionForImages(state, artifacts);
      const aiViews: TechPackImage[] = [];
      steps.total = 5 + kinds.length;
      for (const kind of kinds) {
        await steps.next(`Generating the ${IMAGE_TITLES[kind].toLowerCase()} image`);
        try {
          const out = await provider.generateImage({
            task: patternFirst ? 'image_look_view' : IMAGE_TASK[kind],
            prompt: patternFirst
              ? lookPrompt(presentation.view === 'back' ? 'back' : 'front', {
                  state,
                  style: kind,
                  reference: null,
                  colours: {
                    flat: !!reference,
                    fabrics: fabrics.refs.length,
                    cloth: fabrics.cloth,
                  },
                  presentation,
                })
              : imagePrompt(kind, description, presentation, fabrics.refs.length),
            referenceImages: lookRefs,
            aspect: 'portrait',
          });
          // Normalize (the fake returns SVG placeholders) to PNG for storage and the PDF.
          const png = await sharp(Buffer.from(out.image.data)).png().toBuffer();
          const assetId = await store(png, `${kind}.png`, 'generated_image');
          dataUris.set(assetId, `data:image/png;base64,${png.toString('base64')}`);
          aiViews.push({ key: `ai_${kind}`, title: IMAGE_TITLES[kind], kind: 'ai', assetId });
        } catch (err) {
          if (ctx.signal.aborted) throw err;
          aiViews.push({
            key: `ai_${kind}`,
            title: IMAGE_TITLES[kind],
            kind: 'ai',
            assetId: null,
            note: `Not generated: ${errorOf(err).message}`,
          });
        }
      }

      await steps.next('Collecting component images');
      const componentImages: Record<string, TechPackImage> = {};
      for (const c of state.components) {
        const visual = c.assetRefs.find((a) => a.role === 'visual');
        if (!visual) continue;
        const img = await loadImage(deps, row.organizationId, visual.assetId).catch(() => null);
        if (!img) continue;
        dataUris.set(
          visual.assetId,
          `data:${img.image.mediaType};base64,${img.buffer.toString('base64')}`,
        );
        componentImages[c.componentId] = {
          key: `component_${c.componentId}`,
          title: c.displayName,
          kind: 'crop',
          assetId: visual.assetId,
        };
      }

      await steps.next('Assembling the tech pack');
      const document = buildTechPack({
        state,
        header: {
          designName: options.designName ?? 'Design',
          designDisplayId: options.designDisplayId ?? '',
          revisionLabel: options.revisionLabel ?? '',
          revisionId: row.revisionId,
          projectName: options.projectName ?? '',
          generatedAt: new Date().toISOString(),
          provider: `${provider.name} (${provider.models.text} / ${provider.models.image})`,
        },
        artifacts,
        text,
        views: [...reconstructed, ...flats, ...aiViews],
        componentImages,
        references,
        sizing: options.sizing ?? null,
      });

      const finalDocument = {
        ...document,
        processing: { chains: provider.chains, history: provider.history },
      };
      await steps.next('Printing the PDF');
      const pdf = await printPdf(
        deps,
        row,
        finalDocument,
        options,
        dataUris,
        ctx.job.id,
        ctx.logger,
      );

      await prisma.techPack.update({
        where: { id: row.id },
        data: {
          status: 'succeeded',
          stage: null,
          document: JSON.parse(JSON.stringify(finalDocument)) as object,
          pdfAssetId: pdf.assetId,
          pdfStatus: pdf.assetId ? 'ready' : 'failed',
          pdfError: pdf.error,
          completedAt: new Date(),
        },
      });
      return { pdf: pdf.assetId !== null, images: aiViews.filter((v) => v.assetId).length };
    } catch (err) {
      ctx.logger.warn({ err, techPackId }, 'tech pack generation failed');
      if (options.cover && !options.cover.assetId)
        await endSubject(
          prisma,
          { subjectType: 'design_look', subjectId: options.cover.lookId },
          ctx.signal.aborted ? 'cancelled' : 'failed',
          ctx.signal.aborted ? STOPPED : { message: 'The tech pack failed', kind: 'error' },
        );
      await prisma.techPack.update({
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

/** Data URIs for every stored image a document references (PDF is printed offline). */
async function dataUrisFor(
  deps: AiStudioDeps,
  organizationId: string,
  doc: TechPackDocument,
): Promise<Map<string, string>> {
  const ids = new Set<string>();
  const add = (img: TechPackImage | null | undefined) => {
    if (img?.assetId) ids.add(img.assetId);
  };
  doc.views.forEach(add);
  (doc.references ?? []).forEach(add);
  doc.components.forEach((c) => add(c.image));
  // R7: the cover look, material pictures and fabric pictures of the layouts.
  if (doc.cover?.lookAssetId) ids.add(doc.cover.lookAssetId);
  if (doc.company?.logoAssetId) ids.add(doc.company.logoAssetId);
  for (const r of doc.materialsBom?.rows ?? []) if (r.pictureAssetId) ids.add(r.pictureAssetId);
  for (const m of doc.fabricMarkers?.markers ?? []) if (m.pictureAssetId) ids.add(m.pictureAssetId);
  const out = new Map<string, string>();
  for (const id of ids) {
    const img = await loadImage(deps, organizationId, id).catch(() => null);
    if (img) out.set(id, `data:${img.image.mediaType};base64,${img.buffer.toString('base64')}`);
  }
  return out;
}

/** Prints and stores the PDF; failures are reported, never fatal (the document stays usable). */
async function printPdf(
  deps: AiStudioDeps,
  row: { id: string; organizationId: string; designId: string; createdBy: string | null },
  doc: TechPackDocument,
  options: TechPackOptions,
  dataUris: Map<string, string>,
  jobId: string,
  logger: Logger,
): Promise<{ assetId: string | null; error: string | null }> {
  try {
    const html = documentHtml(
      doc,
      (img) => (img.assetId ? (dataUris.get(img.assetId) ?? null) : null),
      (id) => dataUris.get(id) ?? null,
    );
    // No revision on the tech pack's pages (owner request, ADR-126): it is named under the cutting list.
    const footer = [
      options.designDisplayId,
      options.kind === 'techpack' ? null : options.revisionLabel,
      options.projectName,
    ]
      .filter(Boolean)
      .join(' · ');
    const header = `${options.designName ?? 'Design'} — ${
      doc.kind === 'body'
        ? 'body measurements'
        : doc.kind === 'details'
          ? 'garment details & sewing instructions'
          : 'technical package'
    }`;
    const pdf = await renderPdf(html, deps.pdfChromiumPath, footer, header);
    const design = await deps.assets.prisma.design.findFirst({
      where: { id: row.designId },
      select: { projectId: true },
    });
    const what =
      doc.kind === 'body'
        ? 'body-measurements'
        : doc.kind === 'details'
          ? 'garment-details'
          : 'tech-pack';
    const name = `${options.designDisplayId ?? 'design'}-${options.revisionLabel ?? ''}-${what}.pdf`;
    const assetId = await storeImage(deps, {
      organizationId: row.organizationId,
      projectId: design?.projectId ?? null,
      buffer: pdf,
      fileName: name,
      assetType: 'export',
      provenance: { sourceType: 'export', sourceEntityId: row.id, jobId },
      createdBy: row.createdBy,
    });
    return { assetId, error: null };
  } catch (err) {
    logger.warn({ err, techPackId: row.id }, 'tech pack PDF failed (document kept)');
    const msg = (err as Error).message ?? String(err);
    return {
      assetId: null,
      error: /Executable doesn't exist|no browser|Chromium/i.test(msg)
        ? 'No Chrome/Chromium was found on the server to print the PDF. Install Chrome or Edge, run `pnpm e2e:install`, or set PDF_CHROMIUM_PATH — or use “Print / Save as PDF” in the browser.'
        : msg.slice(0, 300),
    };
  }
}

/** Installed Chrome / Edge / Chromium executables to try when Playwright's browser is missing. */
export function browserCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
): string[] {
  if (platform === 'win32') {
    const roots = [
      env['PROGRAMFILES'],
      env['PROGRAMFILES(X86)'],
      env['ProgramFiles(x86)'],
      env['LOCALAPPDATA'],
    ].filter(Boolean) as string[];
    return roots.flatMap((r) => [
      `${r}\\Google\\Chrome\\Application\\chrome.exe`,
      `${r}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${r}\\Chromium\\Application\\chrome.exe`,
    ]);
  }
  if (platform === 'darwin')
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/opt/pw-browsers/chromium',
  ];
}

/** HTML → A4 PDF with headless Chromium (no network: everything is inlined), page numbers in the footer. */
export async function renderPdf(
  html: string,
  executablePath?: string,
  footer = '',
  header = '',
): Promise<Buffer> {
  const { chromium } = await import('playwright-core');
  const { existsSync } = await import('node:fs');
  const tries = [executablePath, undefined, ...browserCandidates().filter((p) => existsSync(p))];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  let lastError: unknown = null;
  for (const path of [...new Set(tries)]) {
    if (path === undefined && tries[0]) continue; // an explicit path was given
    try {
      browser = await chromium.launch({
        ...(path ? { executablePath: path } : {}),
        args: ['--no-sandbox'],
      });
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!browser) throw lastError instanceof Error ? lastError : new Error('No Chromium available');
  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: 60_000 });
    return Buffer.from(
      await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: header
          ? `<div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:7.5px;letter-spacing:.12em;text-transform:uppercase;color:#64748b;width:100%;padding:0 14mm;display:flex;justify-content:space-between"><span>${esc(header)}</span><span style="color:#1e3a5f;font-weight:600">${esc(footer.split(' · ')[0] ?? '')}</span></div>`
          : '<div></div>',
        footerTemplate: `<div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:7.5px;color:#64748b;width:100%;padding:0 14mm;display:flex;justify-content:space-between;padding-top:2mm"><span>${esc(footer)}</span><span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      }),
    );
  } finally {
    await browser.close();
  }
}

/**
 * The look for the cover (ADR-130). When no finished look shows this design, the API adds one to
 * draw and this job draws it, like any preview look. A picture that fails does not stop the tech
 * pack: the flat takes its place and the reason is shown with the document.
 */
async function coverLook(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  row: { organizationId: string },
  cover: NonNullable<TechPackOptions['cover']>,
  steps: ReturnType<typeof stepper>,
  imageModel: ModelRef | null,
): Promise<{ assetId: string | null; lookDisplayId: string; note: string | null }> {
  if (cover.assetId)
    return { assetId: cover.assetId, lookDisplayId: cover.lookDisplayId, note: cover.note ?? null };
  steps.total += 2;
  await drawLook(deps, ctx, cover.lookId, (label) => steps.next(label), imageModel);
  if (ctx.signal.aborted) throw new Error('stopped');
  const look = await deps.assets.prisma.designLook.findFirst({
    where: { id: cover.lookId, organizationId: row.organizationId },
    select: { views: true, error: true },
  });
  const views = (look?.views as { assetId?: string | null; note?: string | null }[] | null) ?? [];
  const drawn = views.find((v) => v.assetId);
  const why =
    (look?.error as { message?: string } | null)?.message ??
    views.find((v) => v.note)?.note?.replace(/^Not drawn: /, '') ??
    'the image model gave no picture';
  return {
    assetId: drawn?.assetId ?? null,
    lookDisplayId: cover.lookDisplayId,
    note: drawn ? null : `The picture could not be drawn: ${why}`,
  };
}

/**
 * The build-only documents (owner request R7, ADR-098). The tech pack and the body measurements
 * use no AI: cover with the tech pack's look (or the coloured flat), garment size chart, bill of
 * materials with pictures, patterns, one cutting layout per fabric. The garment details draft their
 * construction notes with AI (generic steps when that fails); a tech pack can have them too (ADR-128).
 */
async function buildOnly(
  deps: AiStudioDeps,
  ctx: JobHandlerContext,
  input: {
    row: {
      id: string;
      organizationId: string;
      designId: string;
      revisionId: string;
      createdBy: string | null;
    };
    state: GarmentDesignState;
    artifacts: Map<string, ArtifactName>;
    provider: Awaited<ReturnType<typeof studioProvider>>;
    options: TechPackOptions;
    steps: ReturnType<typeof stepper>;
  },
) {
  const { row, state, artifacts, provider, options, steps } = input;
  const prisma = deps.assets.prisma;
  const kind = options.kind!;
  const dataUris = new Map<string, string>();
  const keep = async (id: string | null | undefined) => {
    if (!id || dataUris.has(id)) return false;
    const img = await loadImage(deps, row.organizationId, id).catch(() => null);
    if (img)
      dataUris.set(id, `data:${img.image.mediaType};base64,${img.buffer.toString('base64')}`);
    return !!img;
  };
  const patternFirst = !!state.patternSpec;
  let text: TechPackText | null = null;
  const writes = kind === 'details' || options.sewingInstructions === true;
  if (writes) {
    await steps.next('Drafting the sewing instructions');
    try {
      text = (
        await provider.generateStructured({
          task: 'techpack_text',
          system: ANALYST_SYSTEM,
          prompt: techPackTextPrompt({
            state,
            summary: patternFirst
              ? {
                  garment: patternDescription(state),
                  pattern: patternSection(state),
                  proposedSewingOrder: state.patternSpec
                    ? sewingOrder({
                        patternSpec: state.patternSpec,
                        components: state.components,
                        patternPieces: state.patternPieces ?? [],
                      }).map((x) => `${x.step}. ${x.title}: ${x.detail}`)
                    : [],
                }
              : designSummary(state, artifacts),
          }),
          images: [],
          schema: techPackTextSchema,
          shapeHint: TECHPACK_TEXT_SHAPE,
        })
      ).data;
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.logger.warn({ err, techPackId: row.id }, 'garment details text failed; generic steps');
    }
  } else await steps.next('Collecting the materials');
  // The cover's picture first (ADR-130): it reads the fabrics, which the flats then use too.
  const cover = options.cover
    ? await coverLook(deps, ctx, row, options.cover, steps, options.imageModel ?? null)
    : null;
  const fabrics = patternFirst
    ? await loadFabrics(deps, row.organizationId, state, { logger: ctx.logger })
    : NO_FABRICS;
  const flats = patternFirst
    ? patternFlatViews(
        state,
        fabrics.url,
        (await loadMaskPictures(deps, row.organizationId, state)).url,
      )
    : technicalFlats(state);
  const look = cover?.assetId && (await keep(cover.assetId)) ? cover : null;
  const lookNote = look
    ? (cover?.note ?? null)
    : cover
      ? (cover.note ?? 'The picture could not be opened')
      : (options.coverNote ?? null);
  // S6: the company name and logo on page 1 (read when the document is built, so they are current).
  const org =
    kind === 'techpack'
      ? await prisma.organization.findUnique({
          where: { id: row.organizationId },
          select: { name: true, logoAssetId: true },
        })
      : null;
  const logoAssetId = org?.logoAssetId && (await keep(org.logoAssetId)) ? org.logoAssetId : null;
  for (const m of (state.materials ?? []).slice(0, 30)) await keep(m.assetIds[0]);

  await steps.next('Assembling the document');
  const document = buildDocumentV2(
    {
      state,
      header: {
        designName: options.designName ?? 'Design',
        designDisplayId: options.designDisplayId ?? '',
        revisionLabel: options.revisionLabel ?? '',
        revisionId: row.revisionId,
        projectName: options.projectName ?? '',
        generatedAt: new Date().toISOString(),
        provider: writes ? `${provider.name} (${provider.models.text})` : 'none',
      },
      artifacts,
      text,
      views: flats,
      componentImages: {},
      sizing: options.sizing ?? null,
    },
    {
      kind,
      toBeSpecified: options.toBeSpecified ?? [],
      cuttingLayout: options.cuttingLayout !== false,
      withCosting: options.costing !== false,
      bodyMeasurements: options.bodyMeasurements === true,
      sewingInstructions: options.sewingInstructions === true,
      look: look ? { assetId: look.assetId!, title: look.lookDisplayId } : null,
      lookNote,
      flatSvg: flats[0]?.svg ?? null,
      designerName: options.designerName ?? null,
      company: org ? { name: org.name, logoAssetId } : null,
    },
  );
  const finalDocument = writes
    ? { ...document, processing: { chains: provider.chains, history: provider.history } }
    : document;
  await steps.next('Printing the PDF');
  const pdf = await printPdf(deps, row, finalDocument, options, dataUris, ctx.job.id, ctx.logger);
  await prisma.techPack.update({
    where: { id: row.id },
    data: {
      status: 'succeeded',
      stage: null,
      document: JSON.parse(JSON.stringify(finalDocument)) as object,
      pdfAssetId: pdf.assetId,
      pdfStatus: pdf.assetId ? 'ready' : 'failed',
      pdfError: pdf.error,
      completedAt: new Date(),
    },
  });
  return { pdf: pdf.assetId !== null, kind };
}
