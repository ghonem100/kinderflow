/**
 * How many requests of a nursery came in, and how many failed on our side (KF-S7-PLAT-004).
 * A count for each hour, in Redis, for a day. A count that is lost is no harm, so nothing
 * waits for it.
 */
import { Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import type { Redis } from 'ioredis';

import { tenantKey } from '../redis/redis-keys.ts';
import { REDIS } from '../redis/redis.module.ts';

const HOUR_MS = 3_600_000;
const HOURS = 24;

const keyOf = (tenantId: string, hour: number): string =>
  tenantKey(tenantId, 'traffic', String(hour));

export interface Traffic {
  readonly requests: number;
  readonly errors: number;
}

@Injectable()
export class TenantTraffic {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  watch(tenantId: string, res: Response): void {
    res.once('finish', () => {
      this.count(tenantId, res.statusCode).catch(() => undefined);
    });
  }

  private async count(tenantId: string, status: number): Promise<void> {
    const key = keyOf(tenantId, Math.floor(Date.now() / HOUR_MS));
    const count = this.redis.pipeline().hincrby(key, 'requests', 1);
    if (status >= 500) count.hincrby(key, 'errors', 1);
    await count.expire(key, ((HOURS + 1) * HOUR_MS) / 1_000).exec();
  }

  /** Of this hour and the 23 before it. In the order of the tenants. */
  async last24h(tenantIds: readonly string[]): Promise<Traffic[]> {
    const hour = Math.floor(Date.now() / HOUR_MS);
    const read = this.redis.pipeline();
    for (const id of tenantIds)
      for (let back = 0; back < HOURS; back += 1)
        read.hmget(keyOf(id, hour - back), 'requests', 'errors');
    const rows = ((await read.exec()) ?? []).map(([, row]) => row as (string | null)[] | null);
    return tenantIds.map((_, i) => {
      const mine = rows.slice(i * HOURS, (i + 1) * HOURS);
      const sum = (field: 0 | 1) =>
        mine.reduce((total, row) => total + Number(row?.[field] ?? 0), 0);
      return { requests: sum(0), errors: sum(1) };
    });
  }
}
