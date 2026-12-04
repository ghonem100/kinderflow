/**
 * Probes (KF-S0-API-001 requirement 3; SAD §11; `@kf/contracts` paths/health.yaml).
 *
 *   GET /health/live   the process answers. Checks nothing downstream, so a
 *                      database blip never gets a healthy process restarted.
 *   GET /health/ready  PostgreSQL, Redis and S3 are reachable. 503
 *                      `SERVICE_UNAVAILABLE` otherwise, so the orchestrator
 *                      takes the instance out of rotation.
 *
 * The body names dependencies and booleans ONLY — no hosts, versions or error
 * text. These routes are unauthenticated by necessity, and a diagnostics dump
 * on an unauthenticated route is an information leak (health.yaml header).
 * Which dependency failed, and why, goes to the log with the trace id.
 */
import { Controller, Get, HttpCode, Inject } from '@nestjs/common';
import {
  HealthCheckService,
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { ApiTags } from '@nestjs/swagger';
import { OPERATIONS } from '@kf/contracts';
import { PinoLogger } from 'nestjs-pino';

import { ApiContract, fromContract } from '../auth/api-contract.decorator.ts';
import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { AppError } from '../errors/app-error.ts';
import { RedisHealth } from '../redis/redis.module.ts';
import { S3Probe } from '../storage/s3-probe.ts';

/** Dependency names as they appear in `checks`. Stable — monitors key on them. */
export const READINESS_CHECKS = ['database', 'redis', 'storage'] as const;
type CheckName = (typeof READINESS_CHECKS)[number];

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisHealth,
    private readonly s3: S3Probe,
    private readonly logger: PinoLogger,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.logger.setContext(HealthController.name);
  }

  @Get('live')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'healthLive', { summary: 'Liveness probe' }))
  live(): { data: { status: 'ok' } } {
    return { data: { status: 'ok' } };
  }

  @Get('ready')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'healthReady', { summary: 'Readiness probe' }))
  async ready(): Promise<{ data: { status: 'ok'; checks: Record<CheckName, boolean> } }> {
    const failures: Partial<Record<CheckName, string>> = {};
    const probe =
      (name: CheckName, ping: () => Promise<void>) =>
      async (): Promise<HealthIndicatorResult<CheckName>> => {
        const indicator = this.indicators.check(name);
        try {
          await withTimeout(ping(), this.config.health.timeoutMs);
          return indicator.up();
        } catch (err) {
          failures[name] = errorKind(err);
          return indicator.down();
        }
      };

    try {
      await this.health.check([
        probe('database', () => this.prisma.ping()),
        probe('redis', () => this.redis.ping()),
        probe('storage', () => this.s3.ping()),
      ]);
    } catch (err) {
      // Terminus throws 503 when any indicator is down. Replace its body with
      // the contract's ProblemDetails; keep the detail in the log only.
      this.logger.warn({ failed: failures }, 'readiness check failed');
      throw new AppError('SERVICE_UNAVAILABLE', { status: 503, cause: err });
    }

    return {
      data: {
        status: 'ok',
        checks: Object.fromEntries(READINESS_CHECKS.map((name) => [name, true])) as Record<
          CheckName,
          boolean
        >,
      },
    };
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** A short, non-sensitive label for the log: error code or class, never the message. */
function errorKind(err: unknown): string {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    if (err instanceof Error) return err.message.startsWith('timed out') ? 'TIMEOUT' : err.name;
  }
  return 'UNKNOWN';
}
