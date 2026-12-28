/**
 * Redis connection (KF-S0-API-001 readiness; ADR-005).
 *
 * One ioredis client for the API process, exported as a token. BullMQ does NOT
 * share it: its connections need the opposite failure semantics (wait out a
 * blip rather than fail fast), so `queue/queue.registry.ts` constructs its own
 * (KF-S0-API-002; ADR-010 finding 2). Build keys with `redis-keys.ts`.
 *
 *   · `lazyConnect` — constructing the app opens no socket. Start-up tries once and does not
 *     require Redis; readiness reports it.
 *   · `enableOfflineQueue: false` — while disconnected, a command fails at once
 *     instead of queueing. That is what makes `/health/ready` flip to 503 the
 *     moment Redis goes away rather than hanging until the probe times out.
 *   · Connection errors are logged WITHOUT the URL, which may hold a password.
 */
import {
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';

export const REDIS = Symbol('KF_REDIS');

@Injectable()
export class RedisHealth implements OnApplicationBootstrap, OnModuleDestroy {
  private lastErrorLog = 0;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext('Redis');
    this.redis.on('error', (err: Error & { code?: string }) => {
      // ioredis emits on every reconnect attempt; one line per 10 s is plenty.
      const now = Date.now();
      if (now - this.lastErrorLog < 10_000) return;
      this.lastErrorLog = now;
      this.logger.warn({ code: err.code }, 'redis connection error');
    });
  }

  /**
   * The first command would otherwise fail: it only starts the connection. Redis
   * being down is not fatal here, and ioredis keeps retrying.
   */
  async onApplicationBootstrap(): Promise<void> {
    if (this.redis.status === 'wait') await this.redis.connect().catch(() => undefined);
  }

  async ping(): Promise<void> {
    if (this.redis.status === 'wait' || this.redis.status === 'end') {
      await this.redis.connect().catch(() => undefined);
    }
    const reply = await this.redis.ping();
    if (reply !== 'PONG') throw new Error('unexpected PING reply');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis.status !== 'end') this.redis.disconnect();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new Redis(config.redis.url, {
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: config.health.timeoutMs,
          retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
        }),
    },
    RedisHealth,
  ],
  exports: [REDIS, RedisHealth],
})
export class RedisModule {}
