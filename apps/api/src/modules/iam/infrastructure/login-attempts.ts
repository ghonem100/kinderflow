/**
 * Failed sign-ins per address, in Redis (KF-S1-AUTH-003).
 *
 * Counted by the address as typed, whether or not it has an account: a lock that
 * only existing accounts could get would say which ones exist.
 *
 * An attempt is counted BEFORE the password is checked, and a success clears the
 * count. Counting afterwards would let a burst of parallel guesses through.
 */
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { systemKey } from '../../../shared-kernel/redis/redis-keys.ts';
import { REDIS } from '../../../shared-kernel/redis/redis.module.ts';
import { FAILURE_MEMORY_SECONDS, lockSeconds } from '../domain/lockout-policy.ts';

const key = (kind: 'count' | 'lock', email: string): string =>
  systemKey('session', 'login', kind, createHash('sha256').update(email).digest('hex'));

export interface Attempt {
  /** Seconds left of a lock that was already in place, or 0. */
  readonly lockedFor: number;
  /** Seconds this address is locked for if this attempt fails, or 0. */
  readonly locksFor: number;
}

@Injectable()
export class LoginAttempts {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async begin(email: string): Promise<Attempt> {
    try {
      const lockedFor = await this.redis.ttl(key('lock', email));
      if (lockedFor > 0) return { lockedFor, locksFor: 0 };

      const results = await this.redis
        .multi()
        .incr(key('count', email))
        .expire(key('count', email), FAILURE_MEMORY_SECONDS)
        .exec();
      const [error, count] = results?.[0] ?? [new Error('transaction aborted')];
      if (error) throw error;
      const locksFor = lockSeconds(Number(count));
      // Set now and lifted by a success. Of parallel guesses only the one that sets
      // the lock goes on.
      if (locksFor > 0 && !(await this.redis.set(key('lock', email), 1, 'EX', locksFor, 'NX')))
        return { lockedFor: locksFor, locksFor: 0 };
      return { lockedFor: 0, locksFor };
    } catch (cause) {
      throw new AppError('SERVICE_UNAVAILABLE', { status: 503, cause });
    }
  }

  async clear(email: string): Promise<void> {
    try {
      await this.redis.del(key('count', email), key('lock', email));
    } catch (cause) {
      throw new AppError('SERVICE_UNAVAILABLE', { status: 503, cause });
    }
  }
}
