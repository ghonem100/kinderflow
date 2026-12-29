/**
 * Feature flags (KF-S1-TENANT-007, KF-S7-PLAT-003): a global value, and a tenant's own that
 * wins, except over a kill switch that is off for everybody.
 *
 * Cached in this process for 30 seconds, so a change made anywhere is seen
 * everywhere within that time. Code that changes a flag also calls `invalidate`,
 * which makes it immediate in its own process.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { resolveFlags, type FlagKey } from '../domain/flags.ts';

export const FLAG_TTL_MS = 30_000;
const MAX_CACHED_TENANTS = 1_000;

type Flags = Readonly<Record<string, boolean>>;

@Injectable()
export class FeatureFlags {
  private readonly cache = new Map<string, { readonly flags: Flags; readonly until: number }>();
  /** Changed by tests only. */
  ttlMs = FLAG_TTL_MS;

  constructor(private readonly prisma: PrismaService) {}

  async all(tenantId: string): Promise<Flags> {
    const cached = this.cache.get(tenantId);
    if (cached && cached.until > Date.now()) return cached.flags;
    // The time is taken before reading: a change made during the read must expire too.
    const until = Date.now() + this.ttlMs;
    const store = getTenantStore();
    // Inside a unit of work of this tenant no second connection is taken.
    const flags =
      store?.tenantId === tenantId
        ? await this.read()
        : await this.prisma.unitOfWork(tenantId, () => this.read());
    this.cache.delete(tenantId);
    if (this.cache.size >= MAX_CACHED_TENANTS) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(tenantId, { flags, until });
    return flags;
  }

  /** A flag nobody has defined is off. */
  async isEnabled(tenantId: string, key: string): Promise<boolean> {
    const flags = await this.all(tenantId);
    return Object.hasOwn(flags, key) && flags[key]!;
  }

  /** Inside a unit of work, one of the flags that the code asks about. */
  isOn(key: FlagKey): Promise<boolean> {
    return this.isEnabled(getTenantStore()!.tenantId!, key);
  }

  /** Without a tenant: a global value changed, so all of them. */
  invalidate(tenantId?: string): void {
    if (tenantId === undefined) this.cache.clear();
    else this.cache.delete(tenantId);
  }

  /** Row-level security returns the global rows and this tenant's own. */
  private async read(): Promise<Flags> {
    const rows = await this.prisma.client.featureFlag.findMany({ orderBy: { key: 'asc' } });
    return resolveFlags(rows);
  }
}
