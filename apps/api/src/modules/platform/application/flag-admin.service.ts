/**
 * Setting the feature flags (KF-S7-PLAT-003). Only flags that the code knows, and only by
 * platform staff: the database lets nobody else write them.
 */
import { Injectable } from '@nestjs/common';

import type { FeatureFlag } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { rawSql } from '../../../shared-kernel/database/raw.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import {
  FeatureFlags,
  FLAGS,
  flagOf,
  TenantRegistry,
  type FlagDefinition,
  type Tenant,
} from '../../tenancy/index.ts';

export interface AdminFlag {
  readonly key: string;
  readonly definition: FlagDefinition;
  readonly enabled: boolean;
  readonly updatedAt: Date | null;
  readonly overrides: readonly {
    readonly tenant: Tenant;
    readonly enabled: boolean;
    readonly updatedAt: Date;
  }[];
}
export interface FlagChange {
  readonly enabled: boolean;
  readonly reason: string;
}

@Injectable()
export class FlagAdmin {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: TenantRegistry,
    private readonly flags: FeatureFlags,
    private readonly audit: AuditWriter,
  ) {}

  list(): Promise<AdminFlag[]> {
    return this.prisma.unitOfWork(null, () => this.read(Object.keys(FLAGS)));
  }

  /** `tenantId` null: for everybody. */
  async set(key: string, tenantId: string | null, change: FlagChange): Promise<AdminFlag> {
    return this.changing(key, tenantId, change.reason, async () => {
      const { enabled } = change;
      await (tenantId === null
        ? rawSql().$executeRaw`
            INSERT INTO feature_flags (key, is_enabled, updated_at) VALUES (${key}, ${enabled}, now())
            ON CONFLICT (key) WHERE tenant_id IS NULL
            DO UPDATE SET is_enabled = EXCLUDED.is_enabled, updated_at = now()`
        : rawSql().$executeRaw`
            INSERT INTO feature_flags (key, tenant_id, is_enabled, updated_at)
            VALUES (${key}, ${tenantId}::uuid, ${enabled}, now())
            ON CONFLICT (key, tenant_id)
            DO UPDATE SET is_enabled = EXCLUDED.is_enabled, updated_at = now()`);
      return change.enabled;
    });
  }

  /** Removing one that is not there changes nothing. */
  async removeOverride(key: string, tenantId: string): Promise<AdminFlag> {
    return this.changing(key, tenantId, null, async () => {
      await this.prisma.client.featureFlag.deleteMany({ where: { key, tenantId } });
      return null;
    });
  }

  private async changing(
    key: string,
    tenantId: string | null,
    reason: string | null,
    write: () => Promise<boolean | null>,
  ): Promise<AdminFlag> {
    if (flagOf(key) === null) throw new AppError('RESOURCE_NOT_FOUND');
    const flag = await this.prisma.unitOfWork(null, async () => {
      if (tenantId !== null && !(await this.registry.find(tenantId)))
        throw new AppError('RESOURCE_NOT_FOUND');
      const before = await this.prisma.client.featureFlag.findFirst({ where: { key, tenantId } });
      const after = await write();
      const [current] = await this.read([key]);
      if (before?.isEnabled !== (after ?? undefined))
        await this.audit.write({
          action: 'FLAG-CHANGED',
          entityType: 'feature_flags',
          before: { enabled: before?.isEnabled ?? null },
          after: { key, tenant: tenantId, enabled: after, reason },
          recordValues: ['key', 'tenant', 'enabled', 'reason'],
        });
      return current!;
    });
    this.flags.invalidate(tenantId ?? undefined);
    return flag;
  }

  private async read(keys: readonly string[]): Promise<AdminFlag[]> {
    const rows = await this.prisma.client.featureFlag.findMany({
      where: { key: { in: [...keys] } },
      orderBy: { updatedAt: 'desc' },
    });
    const own = rows.filter((row): row is FeatureFlag & { tenantId: string } => !!row.tenantId);
    const tenants = await this.registry.named(own.map(({ tenantId }) => tenantId));
    return keys.map((key) => {
      const definition = flagOf(key)!;
      const everywhere = rows.find((row) => row.key === key && row.tenantId === null);
      return {
        key,
        definition,
        enabled: everywhere?.isEnabled ?? definition.enabled,
        updatedAt: everywhere?.updatedAt ?? null,
        overrides: own.flatMap((row) => {
          const tenant = tenants.get(row.tenantId);
          return row.key === key && tenant
            ? [{ tenant, enabled: row.isEnabled, updatedAt: row.updatedAt }]
            : [];
        }),
      };
    });
  }
}
