import { type AiProviderName, AiProviderError } from './types.js';

/**
 * Time limits and the Stop button for provider calls (ADR-088). Every HTTP call gets its own time
 * limit combined with the run's signal; a timed-out call is reported as `timeout` (another model
 * is tried, the same one is never asked again) and a stopped one as `cancelled`.
 */
export interface CallSignal {
  signal: AbortSignal;
  /** Maps a fetch failure to `timeout`, `cancelled` or `unavailable`. */
  failure(err: unknown, what: string): AiProviderError;
}

export function callSignal(
  provider: AiProviderName,
  timeoutMs: number,
  outer?: AbortSignal,
): CallSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = outer ? AbortSignal.any([outer, timeout]) : timeout;
  return {
    signal,
    failure(err, what) {
      if (outer?.aborted) return cancelledError(provider);
      if (timeout.aborted)
        return new AiProviderError(
          'timeout',
          `${what} did not answer within ${Math.round(timeoutMs / 1000)} s`,
          provider,
        );
      return new AiProviderError(
        'unavailable',
        `${what} network request failed: ${err instanceof Error ? err.message : String(err)}`,
        provider,
      );
    },
  };
}

export const cancelledError = (provider: AiProviderName) =>
  new AiProviderError('cancelled', 'Stopped by the designer', provider);

export function throwIfCancelled(signal: AbortSignal | undefined, provider: AiProviderName): void {
  if (signal?.aborted) throw cancelledError(provider);
}

/** A wait that ends early (with `cancelled`) when the run is stopped. */
export function abortableSleep(
  ms: number,
  signal: AbortSignal | undefined,
  provider: AiProviderName,
): Promise<void> {
  throwIfCancelled(signal, provider);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(cancelledError(provider));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * The model the vendor says to use instead of a retired one ("… no longer available to new users.
 * Please update your code to use models/gemini-3.8-flash …"), or null.
 */
export function replacementModel(message: string): string | null {
  const m = /use\s+(?:models\/)?([a-z0-9][a-z0-9.-]*[a-z0-9])\b/i.exec(message);
  if (!m || !/no longer available|deprecated|retired|discontinued|shut ?down/i.test(message))
    return null;
  return m[1]!;
}
