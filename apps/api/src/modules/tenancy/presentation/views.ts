/** Rows to the bodies `@kf/contracts` describes. A field missing here does not compile. */
import type { AlertRule, components, OVERDUE_ALERT_DAYS } from '@kf/contracts';

import type {
  Branch,
  Classroom,
  Organization,
  TenantSettings,
} from '../../../generated/prisma/client.ts';
import type { ActivePlan } from '../application/plan.service.ts';
import { fromTimeColumn } from '../../../shared-kernel/time/calendar.ts';

type Schemas = components['schemas'];

const stamps = (row: { version: number; createdAt: Date; updatedAt: Date }) => ({
  version: row.version,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

export const organizationView = (row: Organization): Schemas['Organization'] => ({
  id: row.id,
  slug: row.slug,
  name: { ar: row.nameAr, en: row.nameEn },
  status: row.status,
  contact_email: row.contactEmail,
  contact_phone: row.contactPhone,
  ...stamps(row),
});

export const settingsView = (row: TenantSettings): Schemas['TenantSettings'] => ({
  locale: row.locale,
  timezone: row.timezone,
  quiet_hours: {
    start: fromTimeColumn(row.quietHoursStart),
    end: fromTimeColumn(row.quietHoursEnd),
  },
  billing_cycle_day: row.billingCycleDay,
  retention_years: row.retentionYears,
  require_report_open: row.requireReportOpen,
  billing: {
    currency: 'EGP',
    due_days: row.billingDueDays,
    reminder_days: row.billingReminderDays,
    late_fee:
      row.lateFeeType === null
        ? null
        : {
            type: row.lateFeeType,
            amount_minor: row.lateFeeAmountMinor,
            rate_bp: row.lateFeeRateBp,
            grace_days: row.lateFeeGraceDays!,
          },
    payment_instructions:
      row.paymentInstructionsAr === null || row.paymentInstructionsEn === null
        ? null
        : { ar: row.paymentInstructionsAr, en: row.paymentInstructionsEn },
  },
  analytics: {
    occupancy_target_bp: row.occupancyTargetBp,
    collection_target_bp: row.collectionTargetBp,
    engagement_target_bp: row.engagementTargetBp,
    occupancy_drop_bp: row.alertOccupancyDropBp,
    overdue_days: row.alertOverdueDays as (typeof OVERDUE_ALERT_DAYS)[number],
    overdue_count: row.alertOverdueCount,
    incident_hours: row.alertIncidentHours,
    alerts_off: row.alertsOff as AlertRule[],
  },
  version: row.version,
  updated_at: row.updatedAt.toISOString(),
});

export const branchView = (row: Branch): Schemas['Branch'] => ({
  id: row.id,
  name: { ar: row.nameAr, en: row.nameEn },
  status: row.status,
  address: row.address,
  phone: row.phone,
  location:
    row.latitude === null || row.longitude === null
      ? null
      : { latitude: row.latitude.toNumber(), longitude: row.longitude.toNumber() },
  timezone: row.timezone,
  closing_time: fromTimeColumn(row.closingTime),
  late_pickup_grace_minutes: row.latePickupGraceMinutes,
  ...stamps(row),
});

export const classroomView = (row: Classroom): Schemas['Classroom'] => ({
  id: row.id,
  branch_id: row.branchId,
  name: { ar: row.nameAr, en: row.nameEn },
  status: row.status,
  capacity: row.capacity,
  age_range: { min_months: row.ageMinMonths, max_months: row.ageMaxMonths },
  ...stamps(row),
});

/** AI usage stays null until something counts it, in Sprint 5. */
export const subscriptionView = (
  active: ActivePlan,
  usage: { readonly children: number; readonly storage_bytes: number },
): Schemas['Subscription'] => ({
  plan: active.plan,
  starts_at: active.startsAt.toISOString(),
  ends_at: active.endsAt?.toISOString() ?? null,
  limits: { ...active.limits },
  usage: { ...usage, ai_tokens_today: null },
});
