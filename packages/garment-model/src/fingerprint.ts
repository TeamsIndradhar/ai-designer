import { z } from 'zod';

import { garmentDesignStateSchema } from './schema/design-state.js';

let cached: string | null = null;

/**
 * A short hash of the design-state schema this build was compiled with (ADR-081). The API reports
 * its own on `/v1/health`; the editor compares it with the one it was built with and warns when
 * the server runs older (or newer) code — instead of changes being silently refused.
 */
export function modelFingerprint(): string {
  if (cached) return cached;
  let text: string;
  try {
    text = JSON.stringify(
      z.toJSONSchema(garmentDesignStateSchema, { unrepresentable: 'any', io: 'input' }),
    );
  } catch {
    text = 'unrepresentable';
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  cached = (h >>> 0).toString(36);
  return cached;
}
