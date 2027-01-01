import { logEnvSchema } from '@ai-designer/logger';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const port = z.coerce.number().int().min(1).max(65535);

/**
 * API environment schema (docs/plan/07-environment-setup.md §3).
 * Every iteration that introduces configuration adds it here and to .env.example.
 */
export const apiEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_VERSION: z.string().default('0.0.0'),
    API_PORT: port.default(4000),
    APP_BASE_URL: z.url().default('http://localhost:3000'),

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),

    S3_ENDPOINT: z.url(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: booleanString.default(true),
    /** Browser-reachable object-store URL used in signed download links (defaults to S3_ENDPOINT). */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_BUCKET_ORIGINALS: z.string().min(3).default('aid-assets-original'),
    S3_BUCKET_DERIVED: z.string().min(3).default('aid-assets-derived'),
    S3_BUCKET_EXPORTS: z.string().min(3).default('aid-exports'),

    SMTP_URL: z.url({ protocol: /^smtps?$/ }).default('smtp://localhost:1025'),
    MAIL_FROM: z.string().min(3).default('AI Designer <no-reply@ai-designer.local>'),

    /** Authentication (I05, ADR-006). Signs session cookies and keys IP hashes — keep secret. */
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, { message: 'must be at least 32 characters (openssl rand -base64 32)' }),
    /**
     * Session cookie `Secure` flag. true → cookie `__Host-aid_session` (works on http://localhost in
     * browsers). Set false only when testing over plain http on a non-localhost host.
     */
    AUTH_COOKIE_SECURE: booleanString.default(true),
    SESSION_IDLE_TIMEOUT_MIN: z.coerce
      .number()
      .int()
      .min(5)
      .default(7 * 24 * 60),
    SESSION_ABSOLUTE_TIMEOUT_H: z.coerce
      .number()
      .int()
      .min(1)
      .default(30 * 24),
    /** How often an active session's idle expiry is extended (throttles writes). */
    SESSION_TOUCH_INTERVAL_MIN: z.coerce.number().int().min(1).default(60),
    AUTH_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).default(15),
    /**
     * Master key for envelope encryption of secrets at rest (ADR-007): TOTP secrets now, provider
     * credentials in I22. 32 random bytes, base64 (`openssl rand -base64 32`). Required in
     * production; outside production a key derived from BETTER_AUTH_SECRET is used when unset.
     */
    SECRETS_MASTER_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, {
        message: 'must be 32 random bytes, base64-encoded (openssl rand -base64 32)',
      })
      .optional(),
    /** Issuer shown in authenticator apps. */
    MFA_ISSUER: z.string().min(1).max(64).default('AI Designer'),
    /** Browser origins allowed to send cookie-authenticated mutations (CSRF). Defaults to APP_BASE_URL. */
    AUTH_TRUSTED_ORIGINS: z.string().optional(),
    /**
     * People who may use the admin panel (ADR-133): account emails, separated by commas. Empty = nobody.
     * Only whoever runs the server can change this; nothing in the app makes someone an operator.
     */
    PLATFORM_ADMIN_EMAILS: z.string().optional(),
    /** Operators need two-step verification (default: on in production). */
    PLATFORM_ADMIN_REQUIRE_MFA: booleanString.optional(),
    /** Express `trust proxy` (who may set X-Forwarded-For): 'loopback', a CIDR list, or a hop count. */
    TRUST_PROXY: z.string().min(1).default('loopback'),

    /** Upload limits (I09, AST-008). Sizes in MB; pixels = width × height of raster images. */
    ASSET_MAX_IMAGE_MB: z.coerce.number().int().min(1).max(200).default(25),
    ASSET_MAX_SVG_MB: z.coerce.number().int().min(1).max(20).default(2),
    ASSET_MAX_DOCUMENT_MB: z.coerce.number().int().min(1).max(500).default(50),
    ASSET_MAX_PIXELS: z.coerce.number().int().min(1_000_000).default(50_000_000),
    /** Lifetime of signed download URLs (≤ 5 minutes, SEC-002). */
    ASSET_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(300).default(300),

    /** How long a stored Idempotency-Key response is replayed (I03). */
    IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    /** Serve /v1/openapi.json and the /v1/_dev/* example routes (default: on outside production). */
    API_DEV_ROUTES: booleanString.optional(),
  })
  // Logging variables (LOG_LEVEL, LOG_PRETTY, LOG_TO_FILE, LOG_DIR, …) are shared with the worker/web.
  .extend(logEnvSchema.omit({ NODE_ENV: true }).shape)
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.SECRETS_MASTER_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['SECRETS_MASTER_KEY'],
        message: 'required in production (openssl rand -base64 32)',
      });
    }
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export class ConfigValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid API configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'ConfigValidationError';
  }
}

/** Parses env vars; throws a readable error listing every invalid/missing key (fail fast). */
export function parseApiEnv(env: NodeJS.ProcessEnv): ApiEnv {
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  return result.data;
}
