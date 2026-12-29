/** What the owner decides about AI (KF-S5-AI-007; RBAC §5). The rest is configuration. */
import { Inject, Injectable } from '@nestjs/common';

import type { TenantSettings } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { FeatureFlags } from '../../tenancy/index.ts';
import type { OutputLanguage } from '../domain/day.ts';

export interface AiSettings {
  /** Whether the platform offers AI at the moment. */
  readonly isAvailable: boolean;
  readonly draftingEnabled: boolean;
  readonly outputLanguage: OutputLanguage;
  /** Of all settings of the nursery, which are one row. */
  readonly version: number;
}
export interface AiSettingsChanges {
  readonly drafting_enabled?: boolean;
  readonly output_language?: OutputLanguage;
}

@Injectable()
export class AiSettingsService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly flags: FeatureFlags,
    private readonly audit: AuditWriter,
  ) {}

  /** Inside a unit of work. */
  async current(): Promise<AiSettings> {
    return this.of(await this.row());
  }

  get(tenantId: string): Promise<AiSettings> {
    return this.prisma.unitOfWork(tenantId, () => this.current());
  }

  update(tenantId: string, version: number, changes: AiSettingsChanges): Promise<AiSettings> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.row();
      requireVersion(before, version);
      const data = present({
        aiDraftingEnabled: changes.drafting_enabled,
        aiOutputLanguage: changes.output_language,
      });
      if (Object.keys(data).length === 0) return this.of(before);
      const { count } = await this.prisma.client.tenantSettings.updateMany({
        where: { id: before.id, version },
        data: { ...data, version: { increment: 1 } },
      });
      requireWritten(count);
      const after = await this.row();
      const trace = (row: TenantSettings) => ({
        drafting_enabled: row.aiDraftingEnabled,
        output_language: row.aiOutputLanguage,
        version: row.version,
      });
      await this.audit.write({
        action: 'AI-SETTINGS-UPDATED',
        entityType: 'tenant_settings',
        entityId: after.id,
        before: trace(before),
        after: trace(after),
        recordValues: ['drafting_enabled', 'output_language', 'version'],
      });
      return this.of(after);
    });
  }

  private row(): Promise<TenantSettings> {
    return this.prisma.client.tenantSettings.findFirstOrThrow();
  }

  private async of(row: TenantSettings): Promise<AiSettings> {
    return {
      isAvailable: this.config.ai.provider !== 'none' && (await this.flags.isOn('ai_drafting')),
      draftingEnabled: row.aiDraftingEnabled,
      outputLanguage: row.aiOutputLanguage as OutputLanguage,
      version: row.version,
    };
  }
}
