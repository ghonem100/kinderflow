/**
 * Typed, fail-fast configuration (KF-S0-API-001 requirement 1; Sprint 0 Guide
 * §4 "Config module"; Blueprint §3 "Config").
 *
 * Every environment variable the API process reads is declared here and
 * nowhere else. `loadConfig` parses the whole environment once at boot; a
 * missing or malformed value throws a `ConfigError` that NAMES THE VARIABLE and
 * never echoes its value (a secret printed to a boot log is a leaked secret).
 *
 * FAIL CLOSED ON SECRETS. Connection strings and credentials have no default.
 * Defaults exist only for operational tunables whose absence is harmless (port,
 * log level, pool size, probe timeout).
 *
 * WHAT IS DELIBERATELY ABSENT. `KF_SMTP_*` and the `KF_MINIO_*` compose values
 * exist in `.env.example`, but nothing in this process consumes them yet.
 * Validating a variable nobody reads is validating fiction (`.env.example`'s own
 * rule); each arrives with the task that first reads it. `KF_JWT_*` is the same:
 * real authentication is Sprint 1 (`KF-S1-IAM-*`), and the placeholder guard
 * reads no key.
 */
import { z } from 'zod';

/** Roles that must never be the runtime connection (Blueprint §4 M-000). */
const FORBIDDEN_RUNTIME_DB_ROLES = new Set(['kf_migrator', 'postgres']);

const port = z.coerce.number().int().min(0).max(65_535);

/** `'true'`/`'false'` only. `z.coerce.boolean()` would read `'false'` as true. */
const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const databaseUrl = z
  .url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// or postgresql:// URL' })
  .refine((value) => !FORBIDDEN_RUNTIME_DB_ROLES.has(decodeURIComponent(new URL(value).username)), {
    error:
      'must connect as the runtime role (kf_api), never kf_migrator or the superuser — ' +
      'RLS is only a backstop if the runtime role cannot bypass it (ADR-008, Blueprint §4)',
  });

export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),

  KF_API_PORT: port.default(3000),
  KF_LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),

  KF_DATABASE_URL: databaseUrl,
  /** ADR-010 §6.4: a pool of 20 is ample at 200 rps. */
  KF_DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(20),

  KF_REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' }),

  KF_S3_ENDPOINT: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' }),
  KF_S3_REGION: z.string().min(1),
  KF_S3_ACCESS_KEY_ID: z.string().min(1),
  KF_S3_SECRET_ACCESS_KEY: z.string().min(1),
  KF_S3_BUCKET_MEDIA: z.string().min(1),
  KF_S3_FORCE_PATH_STYLE: booleanString.default(false),

  /** Per-dependency ceiling for `/health/ready`, so a hung dependency cannot hang the probe. */
  KF_HEALTH_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(2_000),
});

type Env = z.infer<typeof configSchema>;

/** Namespaced, frozen view of the environment — what the rest of the app injects. */
export interface AppConfig {
  readonly env: Env['NODE_ENV'];
  readonly http: { readonly port: number };
  readonly log: { readonly level: Env['KF_LOG_LEVEL'] };
  readonly database: { readonly url: string; readonly poolMax: number };
  readonly redis: { readonly url: string };
  readonly s3: {
    readonly endpoint: string;
    readonly region: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
    readonly bucketMedia: string;
    readonly forcePathStyle: boolean;
  };
  readonly health: { readonly timeoutMs: number };
}

/** DI token for `AppConfig`. A symbol, so it cannot collide with a string token. */
export const APP_CONFIG = Symbol('KF_APP_CONFIG');

export class ConfigError extends Error {
  /** One entry per offending variable: `NAME: reason`. Never contains a value. */
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/**
 * Parses the environment. Throws `ConfigError` naming every bad variable at
 * once, so an operator fixes the deployment in one pass rather than one
 * restart per variable.
 */
export function loadConfig(source: NodeJS.ProcessEnv): AppConfig {
  const result = configSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(root)';
      // Zod's "expected X, received undefined" is accurate but unhelpful.
      const missing = issue.code === 'invalid_type' && source[name] === undefined;
      return `${name}: ${missing ? 'is required but not set' : issue.message}`;
    });
    throw new ConfigError(problems);
  }

  const e = result.data;
  return Object.freeze({
    env: e.NODE_ENV,
    http: Object.freeze({ port: e.KF_API_PORT }),
    log: Object.freeze({ level: e.KF_LOG_LEVEL }),
    database: Object.freeze({ url: e.KF_DATABASE_URL, poolMax: e.KF_DATABASE_POOL_MAX }),
    redis: Object.freeze({ url: e.KF_REDIS_URL }),
    s3: Object.freeze({
      endpoint: e.KF_S3_ENDPOINT,
      region: e.KF_S3_REGION,
      accessKeyId: e.KF_S3_ACCESS_KEY_ID,
      secretAccessKey: e.KF_S3_SECRET_ACCESS_KEY,
      bucketMedia: e.KF_S3_BUCKET_MEDIA,
      forcePathStyle: e.KF_S3_FORCE_PATH_STYLE,
    }),
    health: Object.freeze({ timeoutMs: e.KF_HEALTH_TIMEOUT_MS }),
  });
}
