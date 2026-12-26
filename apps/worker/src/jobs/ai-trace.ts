import {
  type AiImageInput,
  type AiProvider,
  AiProviderError,
  type ImageRequest,
  type ModelRef,
  type StructuredRequest,
  structuredPrompt,
} from '@ai-designer/ai';
import { newId, type PrismaClient } from '@ai-designer/db';
import type { ObjectStorage } from '@ai-designer/media';
import type { Logger } from 'pino';
import sharp from 'sharp';

/**
 * The "AI call" record (ADR-088): every provider call of a run is written to `ai_calls` when it
 * starts (system text, the prompt exactly as sent, copies of the pictures) and completed when it
 * ends (the answer or the error, tokens, time). The editor shows it next to the progress, so the
 * designer can see what was asked and why a run is slow. Keys and headers are never part of it.
 */

export type AiSubjectType = 'design_analysis' | 'tech_pack' | 'design_look' | 'pattern_edit';

export interface TraceTarget {
  prisma: PrismaClient;
  storage: ObjectStorage;
  bucket: string;
  organizationId: string;
  jobId: string;
  subject: { type: AiSubjectType; id: string };
  /** The per-call time limit, shown next to the running call. */
  timeoutMs: number;
  logger?: Logger;
  /** Tells live viewers a call started or ended (ADR-089). */
  notify?: () => Promise<void>;
}

export interface CallTracer {
  start(
    ref: ModelRef,
    kind: 'structured' | 'image',
    req: { task: string; system: string; prompt: string; images: readonly AiImageInput[] },
  ): Promise<string | null>;
  end(
    id: string | null,
    outcome: {
      response?: unknown;
      error?: unknown;
      inputTokens?: number | null;
      outputTokens?: number | null;
    },
  ): Promise<void>;
}

/** Longest answer kept (characters of JSON); longer ones are cut with a note. */
const MAX_RESPONSE_CHARS = 40_000;
/** Pictures are kept as JPEG copies at most this wide/high. */
const COPY_EDGE = 1024;

function responseJson(value: unknown): unknown {
  const text = JSON.stringify(value) ?? 'null';
  if (text.length <= MAX_RESPONSE_CHARS) return value;
  return { truncated: true, chars: text.length, text: text.slice(0, MAX_RESPONSE_CHARS) };
}

function statusOf(err: unknown): 'failed' | 'cancelled' | 'unknown' {
  if (!(err instanceof AiProviderError)) return 'failed';
  if (err.kind === 'cancelled') return 'cancelled';
  // No answer in time: the provider may still have done (and charged) it (ADR-090).
  return err.kind === 'timeout' ? 'unknown' : 'failed';
}

export function callTracer(t: TraceTarget): CallTracer {
  let attempt = 0;
  const warn = (err: unknown, msg: string) =>
    t.logger?.warn({ err: err instanceof Error ? err.message : String(err) }, msg);

  async function keepImage(callId: string, n: number, img: AiImageInput): Promise<string | null> {
    try {
      const jpg = await sharp(Buffer.from(img.data))
        .resize(COPY_EDGE, COPY_EDGE, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 80 })
        .toBuffer();
      const now = new Date();
      const key = `org/${t.organizationId}/ai-calls/${now.getUTCFullYear()}/${String(
        now.getUTCMonth() + 1,
      ).padStart(2, '0')}/${callId}/${n}.jpg`;
      await t.storage.putObject({ bucket: t.bucket, key, body: jpg, contentType: 'image/jpeg' });
      return key;
    } catch (err) {
      warn(err, 'ai call: picture copy failed');
      return null;
    }
  }

  return {
    async start(ref, kind, req) {
      attempt++;
      const id = newId();
      try {
        const keys = await Promise.all(req.images.map((img, i) => keepImage(id, i + 1, img)));
        await t.prisma.aiCall.create({
          data: {
            id,
            organizationId: t.organizationId,
            jobId: t.jobId,
            subjectType: t.subject.type,
            subjectId: t.subject.id,
            task: req.task,
            kind,
            provider: ref.provider,
            model: ref.model,
            attempt,
            status: 'running',
            system: req.system,
            prompt: req.prompt,
            images: req.images.map((img, i) => ({
              label: img.label ?? `Picture ${i + 1}`,
              mediaType: img.mediaType,
              bytes: img.data.byteLength,
              key: keys[i] ?? null,
            })),
            timeoutMs: t.timeoutMs,
          },
        });
        await t.notify?.().catch(() => undefined);
        return id;
      } catch (err) {
        warn(err, 'ai call: could not record the call');
        return null;
      }
    },
    async end(id, outcome) {
      if (!id) return;
      const err = outcome.error;
      try {
        await t.prisma.aiCall.update({
          where: { id },
          data: {
            status: err === undefined ? 'succeeded' : statusOf(err),
            ...(outcome.response !== undefined
              ? { response: responseJson(outcome.response) as object }
              : {}),
            ...(err !== undefined
              ? {
                  errorKind: err instanceof AiProviderError ? err.kind : null,
                  errorMessage: (err instanceof Error ? err.message : String(err)).slice(0, 2000),
                }
              : {}),
            inputTokens: outcome.inputTokens ?? null,
            outputTokens: outcome.outputTokens ?? null,
            endedAt: new Date(),
          },
        });
        await t.notify?.().catch(() => undefined);
      } catch (e) {
        warn(e, 'ai call: could not complete the record');
      }
    },
  };
}

/** Records each call of one model (`ref`) with the tracer. */
export function tracedProvider(inner: AiProvider, ref: ModelRef, tracer: CallTracer): AiProvider {
  return {
    name: inner.name,
    models: inner.models,
    capabilities: inner.capabilities,
    async generateStructured<T>(req: StructuredRequest<T>) {
      const id = await tracer.start(ref, 'structured', {
        task: req.task,
        system: req.system,
        prompt: structuredPrompt(req),
        images: req.images,
      });
      try {
        const out = await inner.generateStructured(req);
        await tracer.end(id, {
          response: out.data,
          inputTokens: out.usage.inputTokens,
          outputTokens: out.usage.outputTokens,
        });
        return out;
      } catch (err) {
        await tracer.end(id, { error: err });
        throw err;
      }
    },
    async generateImage(req: ImageRequest) {
      const id = await tracer.start(ref, 'image', {
        task: req.task,
        system: '',
        prompt: req.prompt,
        images: req.referenceImages,
      });
      try {
        const out = await inner.generateImage(req);
        await tracer.end(id, {
          response: { mediaType: out.image.mediaType, bytes: out.image.data.byteLength },
          inputTokens: out.usage.inputTokens,
          outputTokens: out.usage.outputTokens,
        });
        return out;
      } catch (err) {
        await tracer.end(id, { error: err });
        throw err;
      }
    },
  };
}

/** Passes the run's Stop signal to every request (ADR-088). */
export function withSignal(inner: AiProvider, signal: AbortSignal | undefined): AiProvider {
  if (!signal) return inner;
  return Object.assign(Object.create(inner) as AiProvider, {
    generateStructured: <T>(req: StructuredRequest<T>) =>
      inner.generateStructured({ ...req, signal }),
    generateImage: (req: ImageRequest) => inner.generateImage({ ...req, signal }),
  });
}
