/**
 * Sliding-window rate limiter over Redis (API Contract §1; ADR-005).
 *
 * Each subject has a sorted set holding the time of every request in the last
 * window. A refused request is not recorded, so a client that keeps trying is let
 * in as soon as its oldest request ages out, as `Retry-After` told it.
 *
 * The clock is Redis's own: API instances may disagree about the time.
 */
import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { AppError } from '../errors/app-error.ts';
import { systemKey } from '../redis/redis-keys.ts';
import { REDIS } from '../redis/redis.module.ts';

export interface RateLimitTier {
  readonly limit: number;
  readonly windowSeconds: number;
  readonly per: 'ip' | 'user' | 'tenant';
  /** What a Redis outage does: refuse, or let through uncounted. */
  readonly onOutage: 'refuse' | 'allow';
}

/**
 * RL-A refuses during an outage: it is what stands between a password list and
 * the sign-in endpoint. The others only smooth load.
 *
 * RL-T is on no endpoint: it counts whatever a nursery does together (`RateLimitGuard`).
 */
export const RATE_LIMIT_TIERS: Readonly<Record<string, RateLimitTier>> = Object.freeze({
  'RL-A': { limit: 10, windowSeconds: 60, per: 'ip', onOutage: 'refuse' },
  'RL-B': { limit: 120, windowSeconds: 60, per: 'user', onOutage: 'allow' },
  'RL-C': { limit: 10, windowSeconds: 60, per: 'user', onOutage: 'allow' },
  'RL-T': { limit: 3_000, windowSeconds: 60, per: 'tenant', onOutage: 'allow' },
});

const HIT = `
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local used = redis.call('ZCARD', KEYS[1])
local allowed = used < tonumber(ARGV[1])
if allowed then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], window)
  used = used + 1
end
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
return { allowed and 1 or 0, used, oldest[2] + window - now }`;

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  /** Seconds until the oldest counted request leaves the window. */
  readonly resetSeconds: number;
}

@Injectable()
export class RateLimiter {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RateLimiter.name);
  }

  /** Counts one request. Null when Redis is unavailable and the tier lets it through. */
  async hit(subject: readonly string[], tier: RateLimitTier): Promise<RateLimitResult | null> {
    try {
      const [allowed, used, resetMs] = (await this.redis.eval(
        HIT,
        1,
        systemKey('ratelimit', ...subject),
        tier.limit,
        tier.windowSeconds * 1000,
        randomUUID(),
      )) as [number, number, number];
      return {
        allowed: allowed === 1,
        remaining: tier.limit - used,
        resetSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
      };
    } catch (cause) {
      if (tier.onOutage === 'refuse')
        throw new AppError('SERVICE_UNAVAILABLE', { status: 503, cause });
      this.logger.warn('rate limiter unavailable; request not counted');
      return null;
    }
  }
}
