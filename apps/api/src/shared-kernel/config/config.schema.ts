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
 * WHAT IS DELIBERATELY ABSENT. The `KF_MINIO_*` compose values (now the SeaweedFS storage service)
 * exist in `.env.example`, but nothing in this process consumes them yet.
 * Validating a variable nobody reads is validating fiction (`.env.example`'s own
 * rule); each arrives with the task that first reads it.
 */
import { createPrivateKey, createPublicKey } from 'node:crypto';

import { z } from 'zod';

import type { S3Target } from '../storage/presign.ts';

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

/** One line of base64 around a PEM file, because a PEM does not survive every env store. */
const pem = (load: (value: string) => { asymmetricKeyType?: string | undefined }, what: string) =>
  z
    .string()
    .transform((value) => Buffer.from(value, 'base64').toString('utf8'))
    .refine(
      (value) => {
        try {
          return load(value).asymmetricKeyType === 'rsa';
        } catch {
          return false;
        }
      },
      { error: `must be base64 of ${what}` },
    );
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),

  KF_API_PORT: port.default(3000),
  /**
   * Proxies in front of the API. Each appends to `X-Forwarded-For`, and the client
   * address is read that many entries from the right. Too low, and every client
   * shares the proxy's rate limit; too high, and a client can forge its address.
   */
  KF_TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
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

  // --- Tokens (KF-S1-AUTH-004; SAD §5.1) -----------------------------------
  /** Signs every token. Required in staging and production; see `loadConfig`. */
  KF_JWT_PRIVATE_KEY: optional(pem(createPrivateKey, 'an RSA private key in PEM')),
  /** Public halves of rotated-out keys, comma separated. Verify only. */
  KF_JWT_RETIRED_PUBLIC_KEYS: z
    .string()
    .default('')
    .transform((value) => value.split(',').filter((part) => part.trim() !== ''))
    .pipe(z.array(pem(createPublicKey, 'an RSA public key in PEM'))),

  // --- Field encryption (KF-S2-CHILD-004; SAD §5.3) --------------------------
  /**
   * `id:key` pairs, comma separated, each key 32 bytes in base64. The first one
   * encrypts, all of them decrypt. Losing a key loses what it encrypted: national
   * ids and medical notes. Required in staging and production.
   */
  KF_FIELD_KEYS: optional(
    z
      .string()
      .transform((value) => value.split(',').map((pair) => pair.trim().split(':')))
      .refine(
        (pairs) =>
          new Set(pairs.map(([id]) => id)).size === pairs.length &&
          pairs.every(
            ([id, key, ...rest]) =>
              /^[a-z0-9]{1,16}$/.test(id ?? '') &&
              rest.length === 0 &&
              Buffer.from(key ?? '', 'base64').length === 32,
          ),
        { error: 'must be id:key pairs, each key 32 bytes in base64' },
      )
      .transform((pairs) => pairs.map(([id, key]) => ({ id: id!, key: key! }))),
  ),

  // --- Children (KF-S2-CHILD-010) --------------------------------------------
  /** Days a parent still sees a child after withdrawal. RBAC §2.3 says none. */
  KF_PARENT_WITHDRAWN_DAYS: z.coerce.number().int().min(0).max(3_650).default(0),

  // --- Attendance (KF-S3-SYNC-006) -------------------------------------------
  /** Minutes after which an offline gate warns that its pickup lists are old. */
  KF_PICKUP_STALE_MINUTES: z.coerce.number().int().min(1).max(1_440).default(120),

  // --- Daily reports (KF-S4-RPT-006) -----------------------------------------
  /** Minutes before the branch closes at which the drafts of the day are written. */
  KF_REPORT_DRAFT_LEAD_MINUTES: z.coerce.number().int().min(0).max(720).default(60),

  // --- AI drafts (KF-S5-AI-001, -006; SAD §7) ---------------------------------
  /**
   * `none` turns AI off for every nursery, and the standard template writes the drafts.
   * `fake` answers without a network, and is refused in production.
   */
  KF_AI_PROVIDER: z.enum(['none', 'fake', 'anthropic']).default('none'),
  KF_AI_MODEL: z.string().min(1).max(100).default('claude-opus-5-5'),
  KF_AI_API_KEY: optional(z.string().min(1)),
  /**
   * True once an agreement says that the provider keeps no request and trains on none.
   * Without it no day of a child is sent to one.
   */
  KF_AI_ZERO_RETENTION_CONFIRMED: booleanString.default(false),
  /** For one answer. A malformed or missing answer is asked for once more. */
  KF_AI_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(10_000),
  /** What the model costs, in US dollars for a million tokens. For estimates only. */
  KF_AI_INPUT_USD_PER_MTOK: z.coerce.number().min(0).default(4),
  KF_AI_OUTPUT_USD_PER_MTOK: z.coerce.number().min(0).default(20),
  /** The nightly report raises an alert for a nursery whose day cost more, in US dollars. */
  KF_AI_COST_ALERT_USD: z.coerce.number().min(0).default(1),

  // --- Files (KF-S2-MEDIA-005) -----------------------------------------------
  /** Days until the storage of a deleted file is freed. Until then it can be restored. */
  KF_MEDIA_PURGE_AFTER_DAYS: z.coerce.number().int().min(0).max(3_650).default(30),

  // --- Anchors of the audit log (KF-S7-PLAT-006; RBAC §6) ----------------------
  /**
   * Where the heads of the audit chains are kept, outside the database and its backups. All
   * six together or none; required in staging and production. Give it credentials and a
   * provider of its own, and versions or an object lock.
   */
  KF_ANCHOR_S3_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
  KF_ANCHOR_S3_REGION: optional(z.string().min(1)),
  KF_ANCHOR_S3_ACCESS_KEY_ID: optional(z.string().min(1)),
  KF_ANCHOR_S3_SECRET_ACCESS_KEY: optional(z.string().min(1)),
  KF_ANCHOR_S3_BUCKET: optional(z.string().min(1)),
  KF_ANCHOR_S3_FORCE_PATH_STYLE: booleanString.default(false),
  /** Known here only to refuse it as the place of the anchors. */
  KF_S3_BUCKET_BACKUPS: optional(z.string().min(1)),
  /** Who is woken when the audit log was tampered with. */
  KF_ONCALL_EMAIL: optional(z.email()),

  // --- Email (KF-S1-AUTH-009) ------------------------------------------------
  /** Where the web app is served. Emailed links start with it. */
  KF_WEB_ORIGIN: z
    .url({ protocol: /^https?$/, error: 'must be an http(s) origin' })
    .refine((value) => new URL(value).origin === value, {
      error: 'must be an origin only, with no path or trailing slash',
    })
    .default('http://localhost:3001'),
  KF_SMTP_HOST: z.string().min(1).default('localhost'),
  KF_SMTP_PORT: port.default(1025),
  /** TLS from the first byte (port 465). Otherwise STARTTLS, required when deployed. */
  KF_SMTP_SECURE: booleanString.default(false),
  KF_SMTP_USER: optional(z.string().min(1)),
  KF_SMTP_PASSWORD: optional(z.string().min(1)),
  KF_SMTP_FROM: z.email().default('no-reply@kinderflow.local'),
  /** What the provider allows. Both mail queues keep to it, each by itself. */
  KF_SMTP_PER_SECOND: z.coerce.number().int().min(1).max(1_000).default(10),

  // --- Notifications (KF-S5-NOTIF-001) ---------------------------------------
  /** The key pair that push services know this installation by. Without it there is no push. */
  KF_VAPID_PUBLIC_KEY: optional(z.string().regex(/^[A-Za-z0-9_-]{87}$/)),
  KF_VAPID_PRIVATE_KEY: optional(z.string().regex(/^[A-Za-z0-9_-]{43}$/)),
  /** Whom a push service writes to when something is wrong: `mailto:` or `https:`. */
  KF_VAPID_SUBJECT: optional(z.string().regex(/^(mailto:|https:\/\/)\S+$/)),
  KF_PUSH_PER_SECOND: z.coerce.number().int().min(1).max(10_000).default(50),
  /** Days until a notification is deleted. A safety alert waits for its acknowledgment. */
  KF_NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(3_650).default(90),

  // --- Queues (KF-S0-API-002; SAD §10.2) -----------------------------------
  /**
   * Namespace for every BullMQ key (ADR-005: namespaced keyspaces). Colons
   * separate segments; a test run sets its own prefix so it never touches the
   * dev stack's queues.
   */
  KF_QUEUE_PREFIX: z
    .string()
    .regex(/^[a-z0-9_-]+(:[a-z0-9_-]+)*$/, {
      error: 'must be lowercase segments of [a-z0-9_-] separated by ":"',
    })
    .default('kf:q'),
  /** Base delay of the exponential retry backoff (SAD §10.2), ms. */
  KF_QUEUE_BACKOFF_MS: z.coerce.number().int().min(1).max(600_000).default(1_000),
  /** Jobs one worker process runs at once, per queue. */
  KF_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  /**
   * How long a job's lock lives without renewal. A worker that dies mid-job
   * stops renewing; once the lock lapses the job is redelivered (stalled-job
   * recovery), so this bounds how late a killed worker's job restarts.
   */
  KF_WORKER_LOCK_DURATION_MS: z.coerce.number().int().min(500).max(600_000).default(30_000),
  /** How often a worker sweeps for stalled jobs, ms. */
  KF_WORKER_STALLED_INTERVAL_MS: z.coerce.number().int().min(250).max(600_000).default(30_000),
  /**
   * SIGTERM drain ceiling. In-flight jobs get this long to finish; past it the
   * worker exits without them and they are redelivered (not lost) once their
   * lock lapses. Keep it below the orchestrator's stop grace period.
   */
  KF_WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(0).max(600_000).default(25_000),
  /** `system-heartbeat` repeat interval, ms. */
  KF_HEARTBEAT_EVERY_MS: z.coerce.number().int().min(100).max(86_400_000).default(60_000),
  /** How often the worker looks for domain events to send, ms. */
  KF_OUTBOX_EVERY_MS: z.coerce.number().int().min(100).max(600_000).default(2_000),
});

/** The defaults of these suit a developer's machine and nothing else. */
const REQUIRED_WHEN_DEPLOYED = [
  'KF_JWT_PRIVATE_KEY',
  'KF_FIELD_KEYS',
  'KF_WEB_ORIGIN',
  'KF_SMTP_HOST',
  'KF_SMTP_FROM',
  'KF_ANCHOR_S3_ENDPOINT',
  'KF_ONCALL_EMAIL',
] as const;

type Env = z.infer<typeof configSchema>;

/** Namespaced, frozen view of the environment — what the rest of the app injects. */
export interface AppConfig {
  readonly env: Env['NODE_ENV'];
  readonly http: { readonly port: number; readonly trustedProxyHops: number };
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
  /** Null only in development and test. */
  readonly anchors: S3Target | null;
  readonly oncallEmail: string | undefined;
  readonly health: { readonly timeoutMs: number };
  /** Staging or production, as opposed to a developer's machine or a test. */
  readonly isDeployed: boolean;
  readonly web: { readonly origin: string };
  readonly smtp: {
    readonly host: string;
    readonly port: number;
    readonly secure: boolean;
    readonly user: string | undefined;
    readonly password: string | undefined;
    readonly from: string;
    readonly perSecond: number;
  };
  readonly notifications: { readonly retentionDays: number };
  /** Null without a key pair: there is no push then. */
  readonly push: {
    readonly publicKey: string;
    readonly privateKey: string;
    readonly subject: string;
    readonly perSecond: number;
  } | null;
  readonly jwt: {
    /** Undefined only in development and test, where a throwaway key is generated. */
    readonly privateKeyPem: string | undefined;
    readonly retiredPublicKeyPems: readonly string[];
  };
  /** Undefined only in development and test, where a fixed key is used. */
  readonly fieldKeys: readonly { readonly id: string; readonly key: string }[] | undefined;
  readonly children: { readonly parentWithdrawnDays: number };
  readonly attendance: { readonly pickupStaleMinutes: number };
  readonly reports: { readonly draftLeadMinutes: number };
  readonly ai: {
    readonly provider: Env['KF_AI_PROVIDER'];
    readonly model: string;
    readonly apiKey: string | undefined;
    readonly timeoutMs: number;
    readonly inputUsdPerMtok: number;
    readonly outputUsdPerMtok: number;
    readonly costAlertUsd: number;
  };
  readonly media: { readonly purgeAfterDays: number };
  readonly queue: {
    readonly prefix: string;
    readonly backoffMs: number;
    readonly heartbeatEveryMs: number;
    readonly outboxEveryMs: number;
  };
  readonly worker: {
    readonly concurrency: number;
    readonly lockDurationMs: number;
    readonly stalledIntervalMs: number;
    readonly shutdownTimeoutMs: number;
  };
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

function anchorsOf(e: Env): S3Target | null {
  const names = [
    'KF_ANCHOR_S3_ENDPOINT',
    'KF_ANCHOR_S3_REGION',
    'KF_ANCHOR_S3_ACCESS_KEY_ID',
    'KF_ANCHOR_S3_SECRET_ACCESS_KEY',
    'KF_ANCHOR_S3_BUCKET',
  ] as const;
  const [endpoint, region, accessKeyId, secretAccessKey, bucket] = names.map((name) => e[name]);
  if (endpoint && region && accessKeyId && secretAccessKey && bucket) {
    // Whoever can change the backups must not find the anchors beside them.
    if (bucket === e.KF_S3_BUCKET_MEDIA || bucket === e.KF_S3_BUCKET_BACKUPS)
      throw new ConfigError(['KF_ANCHOR_S3_BUCKET: must not be the bucket of media or backups']);
    const forcePathStyle = e.KF_ANCHOR_S3_FORCE_PATH_STYLE;
    return Object.freeze({
      endpoint,
      region,
      accessKeyId,
      secretAccessKey,
      bucket,
      forcePathStyle,
    });
  }
  const missing = names.filter((name) => !e[name]);
  if (missing.length < names.length)
    throw new ConfigError(
      missing.map((name) => `${name}: is required with the other KF_ANCHOR_S3_*`),
    );
  return null;
}

type Push = NonNullable<AppConfig['push']>;

function pushOf(e: Env): Push | null {
  const names = ['KF_VAPID_PUBLIC_KEY', 'KF_VAPID_PRIVATE_KEY', 'KF_VAPID_SUBJECT'] as const;
  const [publicKey, privateKey, subject] = names.map((name) => e[name]);
  if (publicKey && privateKey && subject)
    return Object.freeze({ publicKey, privateKey, subject, perSecond: e.KF_PUSH_PER_SECOND });
  const missing = names.filter((name) => !e[name]);
  if (missing.length < names.length)
    throw new ConfigError(missing.map((name) => `${name}: is required with the other KF_VAPID_*`));
  return null;
}

/** In every environment: a laptop with real data is no exception. */
function aiProblemsOf(e: Env): string[] {
  if (e.KF_AI_PROVIDER === 'fake' && e.NODE_ENV === 'production')
    return ['KF_AI_PROVIDER: fake is refused when NODE_ENV is production'];
  if (e.KF_AI_PROVIDER !== 'anthropic') return [];
  return [
    ...(e.KF_AI_API_KEY === undefined
      ? ['KF_AI_API_KEY: is required when KF_AI_PROVIDER is anthropic']
      : []),
    ...(e.KF_AI_ZERO_RETENTION_CONFIRMED
      ? []
      : [
          'KF_AI_ZERO_RETENTION_CONFIRMED: must be true when KF_AI_PROVIDER is anthropic, ' +
            'and is only once the zero-retention agreement is signed',
        ]),
  ];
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
  const isDeployed = e.NODE_ENV === 'staging' || e.NODE_ENV === 'production';
  const missing = isDeployed ? REQUIRED_WHEN_DEPLOYED.filter((name) => !source[name]) : [];
  if (missing.length > 0)
    throw new ConfigError(
      missing.map((name) => `${name}: is required when NODE_ENV is ${e.NODE_ENV}`),
    );
  const aiProblems = aiProblemsOf(e);
  if (aiProblems.length > 0) throw new ConfigError(aiProblems);
  return Object.freeze({
    env: e.NODE_ENV,
    http: Object.freeze({ port: e.KF_API_PORT, trustedProxyHops: e.KF_TRUSTED_PROXY_HOPS }),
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
    anchors: anchorsOf(e),
    oncallEmail: e.KF_ONCALL_EMAIL,
    isDeployed,
    web: Object.freeze({ origin: e.KF_WEB_ORIGIN }),
    smtp: Object.freeze({
      host: e.KF_SMTP_HOST,
      port: e.KF_SMTP_PORT,
      secure: e.KF_SMTP_SECURE,
      user: e.KF_SMTP_USER,
      password: e.KF_SMTP_PASSWORD,
      from: e.KF_SMTP_FROM,
      perSecond: e.KF_SMTP_PER_SECOND,
    }),
    notifications: Object.freeze({ retentionDays: e.KF_NOTIFICATION_RETENTION_DAYS }),
    push: pushOf(e),
    health: Object.freeze({ timeoutMs: e.KF_HEALTH_TIMEOUT_MS }),
    jwt: Object.freeze({
      privateKeyPem: e.KF_JWT_PRIVATE_KEY,
      retiredPublicKeyPems: Object.freeze(e.KF_JWT_RETIRED_PUBLIC_KEYS),
    }),
    fieldKeys: e.KF_FIELD_KEYS,
    children: Object.freeze({ parentWithdrawnDays: e.KF_PARENT_WITHDRAWN_DAYS }),
    attendance: Object.freeze({ pickupStaleMinutes: e.KF_PICKUP_STALE_MINUTES }),
    reports: Object.freeze({ draftLeadMinutes: e.KF_REPORT_DRAFT_LEAD_MINUTES }),
    ai: Object.freeze({
      provider: e.KF_AI_PROVIDER,
      model: e.KF_AI_PROVIDER === 'fake' ? 'fake' : e.KF_AI_MODEL,
      apiKey: e.KF_AI_API_KEY,
      timeoutMs: e.KF_AI_TIMEOUT_MS,
      inputUsdPerMtok: e.KF_AI_INPUT_USD_PER_MTOK,
      outputUsdPerMtok: e.KF_AI_OUTPUT_USD_PER_MTOK,
      costAlertUsd: e.KF_AI_COST_ALERT_USD,
    }),
    media: Object.freeze({ purgeAfterDays: e.KF_MEDIA_PURGE_AFTER_DAYS }),
    queue: Object.freeze({
      prefix: e.KF_QUEUE_PREFIX,
      backoffMs: e.KF_QUEUE_BACKOFF_MS,
      heartbeatEveryMs: e.KF_HEARTBEAT_EVERY_MS,
      outboxEveryMs: e.KF_OUTBOX_EVERY_MS,
    }),
    worker: Object.freeze({
      concurrency: e.KF_WORKER_CONCURRENCY,
      lockDurationMs: e.KF_WORKER_LOCK_DURATION_MS,
      stalledIntervalMs: e.KF_WORKER_STALLED_INTERVAL_MS,
      shutdownTimeoutMs: e.KF_WORKER_SHUTDOWN_TIMEOUT_MS,
    }),
  });
}
