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
import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { withTenancy } from '../tenancy/prisma-tenancy.ts';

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

  /** Readiness: one round trip as `kf_api`. */
  async ping(): Promise<void> {
    await this.base.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.base.$disconnect();
  }
}
