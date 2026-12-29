/**
 * Namespaced Redis keys (KF-S0-API-002; ADR-005 "namespaced keyspaces").
 *
 * One Redis instance serves cache, sessions, rate limits and queues, so every
 * key carries the concern it belongs to. Nothing in the app may build a key by
 * string concatenation: it goes through `systemKey` or `tenantKey`, which is
 * what makes "list everything tenant X owns" (`kf:t:{id}:*`) and "flush the
 * cache without touching queues" possible later.
 *
 *   kf:{namespace}:{...parts}          platform / system keys
 *   kf:t:{tenantId}:{namespace}:{...}  tenant-owned keys (ADR-005 `t:{tenant}`)
 *
 * BullMQ keys are NOT built here. BullMQ namespaces its own keys with the
 * queue `prefix` (config `KF_QUEUE_PREFIX`, default `kf:q`); ioredis's
 * `keyPrefix` must never be used on a BullMQ connection, because BullMQ's Lua
 * scripts compute key names themselves and would miss the prefix.
 *
 * A segment may not contain ':' — otherwise `tenantKey('a:b', ...)` and
 * `tenantKey('a', 'b:...')` could name the same key, and a namespace boundary
 * that can be forged by a value is not a boundary.
 */

export const KEY_ROOT = 'kf';

/** Namespaces in use. Add one here before using it, so they stay discoverable. */
export const KEY_NAMESPACES = [
  'system',
  'cache',
  'session',
  'ratelimit',
  'idempotency',
  'traffic',
] as const;
export type KeyNamespace = (typeof KEY_NAMESPACES)[number];

const SEGMENT = /^[A-Za-z0-9_.@-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InvalidRedisKeyError extends Error {
  readonly code = 'REDIS_KEY_INVALID';
  constructor(reason: string) {
    super(`Invalid Redis key: ${reason}`);
    this.name = 'InvalidRedisKeyError';
  }
}

function checkParts(parts: readonly string[]): void {
  for (const part of parts) {
    if (!SEGMENT.test(part)) {
      throw new InvalidRedisKeyError(
        `segment ${JSON.stringify(part)} must match ${SEGMENT} (no ':' or whitespace)`,
      );
    }
  }
}

function checkNamespace(ns: string): void {
  if (!(KEY_NAMESPACES as readonly string[]).includes(ns)) {
    throw new InvalidRedisKeyError(`unknown namespace ${JSON.stringify(ns)}`);
  }
}

/** A platform-level key: `kf:{namespace}:{...parts}`. */
export function systemKey(namespace: KeyNamespace, ...parts: string[]): string {
  checkNamespace(namespace);
  checkParts(parts);
  return [KEY_ROOT, namespace, ...parts].join(':');
}

/** A tenant-owned key: `kf:t:{tenantId}:{namespace}:{...parts}`. */
export function tenantKey(tenantId: string, namespace: KeyNamespace, ...parts: string[]): string {
  if (!UUID.test(tenantId)) throw new InvalidRedisKeyError('tenantId must be a UUID');
  checkNamespace(namespace);
  checkParts(parts);
  return [KEY_ROOT, 't', tenantId.toLowerCase(), namespace, ...parts].join(':');
}
