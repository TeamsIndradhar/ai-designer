import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { AppConfig } from './platform/config/app-config.js';

/**
 * HTTP settings shared by main.ts and the integration-test app factory.
 * `trust proxy`: only the configured proxies (default loopback = the Next.js dev proxy / local
 * reverse proxy) may set X-Forwarded-For, so `req.ip` (rate limits, session IP hash) is the real
 * client and cannot be spoofed by remote callers.
 * JSON body limit (ADR-122): express defaults to 100 kB, which a whole-pattern change
 * (`set_pattern_draft`, sent when a fabric is put on a part) of a detailed design exceeds.
 * 8 MB stays under the Next.js proxy's 10 MB limit; files never travel this way (signed uploads).
 */
export const JSON_BODY_LIMIT = '8mb';

export function configureHttpApp(app: INestApplication, config: AppConfig): void {
  (app as NestExpressApplication).set('trust proxy', config.env.TRUST_PROXY);
  (app as NestExpressApplication).useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.setGlobalPrefix('v1');
}
