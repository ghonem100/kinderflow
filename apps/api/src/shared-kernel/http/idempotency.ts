/**
 * `Idempotency-Key` (API Contract §1): a repeated request gets the first response,
 * for 48 hours.
 *
 * Redis can lose what it holds, and the process can stop between the commit and the
 * record. So this saves work, and the use case still needs its own way to notice
 * that it already ran, such as a unique key.
 */
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';

import { canonicalJson, type JsonValue } from '../audit/canonical-json.ts';
import { AppError } from '../errors/app-error.ts';
import { systemKey } from '../redis/redis-keys.ts';
import { REDIS } from '../redis/redis.module.ts';

const RETENTION_SECONDS = 48 * 60 * 60;
/** How long a key stays taken when the process stopped before it finished. */
const RUNNING_SECONDS = 60;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function idempotencyKeyOf(req: Request): string {
  const key = req.header('idempotency-key') ?? '';
  if (!UUID.test(key))
    throw new AppError('REQUEST_MALFORMED', { detail: 'Send Idempotency-Key with a UUID.' });
  return key.toLowerCase();
}

/** For an operation that also works without a key. */
export const hasIdempotencyKey = (req: Request): boolean =>
  req.header('idempotency-key') !== undefined;

export interface KeyedRequest {
  readonly operation: string;
  /** Two people who pick the same key do not share it. */
  readonly callerId: string;
  readonly key: string;
  readonly body: object;
}

/** Names this caller, key and body. The same request always gives the same one. */
export const fingerprintOf = ({ operation, callerId, key, body }: KeyedRequest): string =>
  createHash('sha256')
    .update(
      canonicalJson([operation, callerId, key, JSON.parse(JSON.stringify(body)) as JsonValue]),
    )
    .digest('hex');

/**
 * A UUID that this request always gets: the first 16 bytes of a hash, as a UUIDv8, the
 * version for home-made ones. A unique column of it stops a repeated request for good.
 */
export function requestUuid(kind: string, fingerprint: string): string {
  const bytes = createHash('sha256').update(`${kind}:${fingerprint}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

interface Entry {
  readonly fingerprint: string;
  /** Missing while the first request is still running. */
  readonly reply?: unknown;
}

@Injectable()
export class Idempotency {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async run<T extends object>(
    request: KeyedRequest,
    res: Response,
    handle: () => Promise<T>,
  ): Promise<T> {
    const at = systemKey('idempotency', request.operation, request.callerId, request.key);
    const fingerprint = fingerprintOf(request);
    const running = JSON.stringify({ fingerprint } satisfies Entry);
    const taken = await this.redis.set(at, running, 'EX', RUNNING_SECONDS, 'NX');
    if (taken === null) {
      const found = await this.redis.get(at);
      const entry = found === null ? null : (JSON.parse(found) as Entry);
      if (entry && entry.fingerprint !== fingerprint)
        throw new AppError('DUPLICATE_RESOURCE', {
          detail: 'This Idempotency-Key was used for a different request.',
        });
      if (!entry?.reply)
        throw new AppError('DUPLICATE_RESOURCE', {
          detail: 'The first request with this Idempotency-Key is still running.',
        });
      res.setHeader('Idempotency-Replayed', 'true');
      return entry.reply as T;
    }
    let reply: T;
    try {
      reply = await handle();
    } catch (error) {
      await this.redis.del(at).catch(() => undefined);
      throw error;
    }
    // The work is done. Failing to note it must not turn it into an error.
    await this.redis
      .set(at, JSON.stringify({ fingerprint, reply } satisfies Entry), 'EX', RETENTION_SECONDS)
      .catch(() => undefined);
    return reply;
  }
}
