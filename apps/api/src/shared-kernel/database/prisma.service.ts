/**
 * Runtime Prisma client (KF-S0-API-001; ADR-002 as amended by ADR-010 finding 1).
 *
 * Prisma 7 has no `url` in the datasource and no Rust connection pool: a driver
 * adapter is mandatory, so THE POOL IS `pg`'s. ADR-002 predates that; this is
 * where it is configured, explicitly:
 *
 *   · connection string = `KF_DATABASE_URL`, the `kf_api` role (no BYPASSRLS —
 *     the config schema refuses `kf_migrator`/`postgres` at boot);
 *   · pool `max` = `KF_DATABASE_POOL_MAX` (default 20, ADR-010 §6.4);
 *   · `connectionTimeoutMillis` = the readiness timeout, so a dead database
 *     fails a probe quickly instead of hanging it.
 *
 * `client` is the base client wrapped in the ADR-010 tenancy extension; it is
 * what repositories get. `withTenant(prisma.base, tenantId, fn)` opens a tenant
 * unit of work. Connections are opened lazily — constructing this service
 * touches no socket, so the app (and the OpenAPI emitter) can boot without a
 * database and only `/health/ready` reports it missing.
 */
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuditContext } from '../audit/audit-context.ts';
import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { AppError } from '../errors/app-error.ts';
import { BreakGlassEndedError } from '../tenancy/tenancy-errors.ts';
import { withPlatform, withTenancy, withTenant } from '../tenancy/prisma-tenancy.ts';

const SNAPSHOT_MS = 10 * 60_000;

@Injectable()
export class PrismaService implements OnModuleDestroy {
  /** Unwrapped client — for `withTenant`, health and global reference data. */
  readonly base: PrismaClient;
  /** Tenancy-enforcing client (ADR-010 layers 1–2). Repositories use this. */
  readonly client: PrismaClient;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const adapter = new PrismaPg({
      connectionString: config.database.url,
      max: config.database.poolMax,
      connectionTimeoutMillis: config.health.timeoutMs,
    });
    this.base = new PrismaClient({ adapter });
    this.client = withTenancy(
      this.base as unknown as PrismaClient & { $extends: (ext: unknown) => unknown },
    );
  }

  /**
   * Opens a unit of work for the tenant a VERIFIED token names, or the platform
   * plane for platform staff (`tid` null). Never call it with an id that came from
   * the request.
   *
   * In a request of platform staff under a grant it opens only while the grant does.
   */
  unitOfWork<T>(tenantId: string | null, fn: () => Promise<T>): Promise<T> {
    const options = { origin: 'http' } as const;
    // The kernel's tenancy layer is typed without the generated client.
    const base = this.base as unknown as Parameters<typeof withPlatform>[0];
    if (tenantId === null) return withPlatform(base, fn, options);
    const context = getAuditContext();
    const grant = context?.breakGlassId &&
      context.actorId && { id: context.breakGlassId, userId: context.actorId };
    if (!grant) return withTenant(base, tenantId, fn, options);
    return withTenant(base, tenantId, fn, { ...options, grant }).catch((error: unknown) => {
      if (error instanceof BreakGlassEndedError) throw new AppError('RESOURCE_NOT_FOUND');
      throw error;
    });
  }

  /** For the worker: a long look at a tenant or the platform, as it was at one moment. */
  snapshot<T>(tenantId: string | null, fn: () => Promise<T>): Promise<T> {
    const base = this.base as unknown as Parameters<typeof withTenant>[0];
    const options = { origin: 'worker', snapshot: true, timeout: SNAPSHOT_MS } as const;
    return tenantId === null
      ? withPlatform(base, fn, options)
      : withTenant(base, tenantId, fn, options);
  }

  /** Readiness: one round trip as `kf_api`. */
  async ping(): Promise<void> {
    await this.base.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.base.$disconnect();
  }
}
