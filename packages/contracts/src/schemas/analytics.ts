/** §2.13 and §2.15 lists and request schemas. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

export const KPI_CODES = [
  'occupancy',
  'attendance',
  'revenue',
  'collection',
  'outstanding',
  'engagement',
] as const;
export type KpiCode = (typeof KPI_CODES)[number];

export const ALERT_RULES = [
  'collection_below_target',
  'occupancy_drop',
  'overdue_beyond_threshold',
  'incident_unacknowledged',
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

/** What `POST /analytics/exports` takes. */
export const EXPORT_KINDS = [
  'daily_reports',
  'attendance',
  'children',
  'invoices',
  'payments',
  'kpis',
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_FORMATS = ['csv', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_STATUSES = ['pending', 'ready', 'failed', 'expired'] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/** That `to` is not before `from`, and at most 92 days in all, is checked by the API. */
export const exportRequestSchema = z.object({
  kind: z.enum(EXPORT_KINDS),
  format: z.enum(EXPORT_FORMATS).optional(),
  from: z.iso.date(),
  to: z.iso.date(),
  branch_id: uuidSchema.optional(),
});
export type ExportRequestInput = z.infer<typeof exportRequestSchema>;

export const auditExportRequestSchema = z.object({
  format: z.enum(EXPORT_FORMATS).optional(),
  from: z.iso.date(),
  to: z.iso.date(),
  entity_type: z
    .string()
    .regex(/^[a-z][a-z_]{0,62}$/)
    .optional(),
  actor_id: uuidSchema.optional(),
});
export type AuditExportRequestInput = z.infer<typeof auditExportRequestSchema>;

const share = z.int().min(1).max(10_000);
export const OVERDUE_ALERT_DAYS = [30, 60, 90] as const;
export const analyticsSettingsInputSchema = z.object({
  occupancy_target_bp: share.optional(),
  collection_target_bp: share.optional(),
  engagement_target_bp: share.optional(),
  occupancy_drop_bp: share.optional(),
  overdue_days: z.literal([...OVERDUE_ALERT_DAYS]).optional(),
  overdue_count: z.int().min(1).max(1000).optional(),
  incident_hours: z.int().min(1).max(168).optional(),
  alerts_off: z
    .array(z.enum(ALERT_RULES))
    .refine((rules) => new Set(rules).size === rules.length, 'each rule once')
    .optional(),
});
export type AnalyticsSettingsInput = z.infer<typeof analyticsSettingsInputSchema>;
