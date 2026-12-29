/** The nursery's own profile and settings (KF-S1-TENANT-002, KF-S1-TENANT-005). */
import { Injectable } from '@nestjs/common';

import type { Organization, TenantSettings } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { checkQuietHours } from '../domain/rules.ts';
import { analyticsData, type AnalyticsChanges } from './analytics-settings.ts';
import { billingData, type BillingChanges } from './billing-settings.ts';
import { fromTimeColumn, toTimeColumn } from '../../../shared-kernel/time/calendar.ts';

export interface OrganizationChanges {
  readonly name?: { readonly ar: string; readonly en: string };
  readonly contact_email?: string | null;
  readonly contact_phone?: string | null;
}

export interface SettingsChanges {
  readonly locale?: string;
  readonly timezone?: string;
  readonly quiet_hours?: { readonly start: string; readonly end: string };
  readonly billing_cycle_day?: number;
  readonly require_report_open?: boolean;
  readonly billing?: BillingChanges;
  readonly analytics?: AnalyticsChanges;
}

/** Times as text, so that the audit entry reads "20:00" and not a date in 1970. */
const auditable = (settings: TenantSettings): Record<string, unknown> => ({
  locale: settings.locale,
  timezone: settings.timezone,
  quiet_hours_start: fromTimeColumn(settings.quietHoursStart),
  quiet_hours_end: fromTimeColumn(settings.quietHoursEnd),
  billing_cycle_day: settings.billingCycleDay,
  require_report_open: settings.requireReportOpen,
  billing_due_days: settings.billingDueDays,
  billing_reminder_days: settings.billingReminderDays,
  late_fee_type: settings.lateFeeType,
  late_fee_amount_minor: settings.lateFeeAmountMinor,
  late_fee_rate_bp: settings.lateFeeRateBp,
  late_fee_grace_days: settings.lateFeeGraceDays,
  payment_instructions_ar: settings.paymentInstructionsAr,
  payment_instructions_en: settings.paymentInstructionsEn,
  occupancy_target_bp: settings.occupancyTargetBp,
  collection_target_bp: settings.collectionTargetBp,
  engagement_target_bp: settings.engagementTargetBp,
  alert_occupancy_drop_bp: settings.alertOccupancyDropBp,
  alert_overdue_days: settings.alertOverdueDays,
  alert_overdue_count: settings.alertOverdueCount,
  alert_incident_hours: settings.alertIncidentHours,
  alerts_off: settings.alertsOff,
  version: settings.version,
});

@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditWriter,
  ) {}

  get(tenantId: string): Promise<Organization> {
    return this.prisma.unitOfWork(tenantId, () => this.organization(tenantId));
  }

  update(tenantId: string, version: number, changes: OrganizationChanges): Promise<Organization> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.organization(tenantId);
      requireVersion(before, version);
      const data = present({
        nameAr: changes.name?.ar,
        nameEn: changes.name?.en,
        contactEmail: changes.contact_email,
        contactPhone: changes.contact_phone,
      });
      if (Object.keys(data).length === 0) return before;
      const { count } = await this.prisma.client.organization.updateMany({
        where: { id: tenantId, version },
        data: { ...data, version: { increment: 1 } },
      });
      requireWritten(count);
      const after = await this.organization(tenantId);
      await this.audit.write({
        action: 'ORGANIZATION-UPDATED',
        entityType: 'organizations',
        entityId: tenantId,
        before: { ...before, updatedAt: null },
        after: { ...after, updatedAt: null },
        recordValues: ['version'],
      });
      return after;
    });
  }

  settings(tenantId: string): Promise<TenantSettings> {
    return this.prisma.unitOfWork(tenantId, () => this.currentSettings());
  }

  updateSettings(
    tenantId: string,
    version: number,
    changes: SettingsChanges,
  ): Promise<TenantSettings> {
    if (changes.quiet_hours) requireValid(checkQuietHours(changes.quiet_hours));
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.currentSettings();
      requireVersion(before, version);
      const data = present({
        locale: changes.locale,
        timezone: changes.timezone,
        quietHoursStart: changes.quiet_hours && toTimeColumn(changes.quiet_hours.start),
        quietHoursEnd: changes.quiet_hours && toTimeColumn(changes.quiet_hours.end),
        billingCycleDay: changes.billing_cycle_day,
        requireReportOpen: changes.require_report_open,
        ...billingData(changes.billing),
        ...analyticsData(changes.analytics),
      });
      if (Object.keys(data).length === 0) return before;
      const { count } = await this.prisma.client.tenantSettings.updateMany({
        where: { id: before.id, version },
        data: { ...data, version: { increment: 1 } },
      });
      requireWritten(count);
      const after = await this.currentSettings();
      const [was, is] = [auditable(before), auditable(after)];
      await this.audit.write({
        action: 'SETTINGS-UPDATED',
        entityType: 'tenant_settings',
        entityId: after.id,
        before: was,
        after: is,
        recordValues: Object.keys(is),
      });
      return after;
    });
  }

  /** Row-level security shows a tenant its own row only, so a missing one is a fault. */
  private organization(tenantId: string): Promise<Organization> {
    return this.prisma.client.organization.findFirstOrThrow({ where: { id: tenantId } });
  }

  private currentSettings(): Promise<TenantSettings> {
    return this.prisma.client.tenantSettings.findFirstOrThrow();
  }
}
