/**
 * The sessions that may be used right now (KF-S1-AUTH-006; ADR-005).
 *
 * An access token is valid for 15 minutes whatever happens to its user, so every
 * request also asks Redis. A session that is not listed is refused: revoking is
 * one DEL, and losing Redis's data costs each client one refresh, which lists the
 * session again from PostgreSQL. No answer from Redis is a refusal too.
 */
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { systemKey, tenantKey } from '../../../shared-kernel/redis/redis-keys.ts';
import { REDIS } from '../../../shared-kernel/redis/redis.module.ts';
import { ACCESS_TOKEN_SECONDS } from '../domain/session-policy.ts';

const VERSION_TTL_SECONDS = 30;
const DELETE_BATCH = 500;

type TenantId = string | null;

const key = (tenantId: TenantId, ...parts: string[]): string =>
  tenantId === null ? systemKey('session', ...parts) : tenantKey(tenantId, 'session', ...parts);
const versionKey = (tenantId: TenantId, userId: string): string => key(tenantId, 'ver', userId);

export interface SessionLookup {
  /** Whose session it is, or null when it is not listed. */
  readonly userId: string | null;
  /** The user's current permissions version, or null when it is not cached. */
  readonly version: number | null;
}

@Injectable()
export class SessionRegistry {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Lists a session for as long as the access token issued with it can live. */
  async allow(tenantId: TenantId, sessionId: string, userId: string): Promise<void> {
    await this.run(this.redis.set(key(tenantId, sessionId), userId, 'EX', ACCESS_TOKEN_SECONDS));
  }

  async lookup(tenantId: TenantId, sessionId: string, userId: string): Promise<SessionLookup> {
    const [owner, version] = await this.run(
      this.redis.mget(key(tenantId, sessionId), versionKey(tenantId, userId)),
    );
    return { userId: owner ?? null, version: version ? Number(version) : null };
  }

  async remove(tenantId: TenantId, sessionIds: readonly string[]): Promise<void> {
    for (let i = 0; i < sessionIds.length; i += DELETE_BATCH)
      await this.run(
        this.redis.del(
          sessionIds.slice(i, i + DELETE_BATCH).map((sessionId) => key(tenantId, sessionId)),
        ),
      );
  }

  /** After a role change. */
  async setVersion(tenantId: TenantId, userId: string, version: number): Promise<void> {
    await this.run(
      this.redis.set(versionKey(tenantId, userId), version, 'EX', VERSION_TTL_SECONDS),
    );
  }

  /** After a cache miss. NX: a role change that landed meanwhile must win. */
  async cacheVersion(tenantId: TenantId, userId: string, version: number): Promise<void> {
    await this.run(
      this.redis.set(versionKey(tenantId, userId), version, 'EX', VERSION_TTL_SECONDS, 'NX'),
    );
  }

  private async run<T>(command: Promise<T>): Promise<T> {
    try {
      return await command;
    } catch (cause) {
      throw new AppError('SERVICE_UNAVAILABLE', { status: 503, cause });
    }
  }
}
