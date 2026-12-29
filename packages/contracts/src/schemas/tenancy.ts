/** §2.2, §2.3 and §2.17 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import { PLAN_CODE } from '../enums.js';
import { analyticsSettingsInputSchema } from './analytics.js';
import { billingSettingsInputSchema } from './billing.js';
import { uuidSchema } from './common.js';

const name = z.object({ ar: z.string().min(1).max(200), en: z.string().min(1).max(200) });
export const phoneSchema = z.string().regex(/^\+?[0-9][0-9 ()-]{3,18}$/);
const timeOfDay = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const timezone = z
  .string()
  .min(1)
  .max(64)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, 'unknown time zone');

export const organizationUpdateRequestSchema = z.object({
  name: name.optional(),
  contact_email: z.email().max(320).nullable().optional(),
  contact_phone: phoneSchema.nullable().optional(),
});
export type OrganizationUpdateRequestInput = z.infer<typeof organizationUpdateRequestSchema>;

export const tenantSettingsUpdateRequestSchema = z.object({
  locale: z
    .string()
    .regex(/^(ar|en)(-[A-Z]{2})?$/)
    .optional(),
  timezone: timezone.optional(),
  quiet_hours: z.object({ start: timeOfDay, end: timeOfDay }).optional(),
  billing_cycle_day: z.int().min(1).max(28).optional(),
  require_report_open: z.boolean().optional(),
  billing: billingSettingsInputSchema.optional(),
  analytics: analyticsSettingsInputSchema.optional(),
});
export type TenantSettingsUpdateRequestInput = z.infer<typeof tenantSettingsUpdateRequestSchema>;

const location = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const branchCreateRequestSchema = z.object({
  name,
  address: z.string().max(500).nullable().optional(),
  phone: phoneSchema.nullable().optional(),
  location: location.nullable().optional(),
  timezone: timezone.optional(),
  closing_time: timeOfDay,
  late_pickup_grace_minutes: z.int().min(0).max(240).optional(),
});
export type BranchCreateRequestInput = z.infer<typeof branchCreateRequestSchema>;

export const branchUpdateRequestSchema = branchCreateRequestSchema.partial();
export type BranchUpdateRequestInput = z.infer<typeof branchUpdateRequestSchema>;

/** That `max_months` is above `min_months` is checked by the API, and by the form. */
const ageRange = z.object({
  min_months: z.int().min(0).max(215),
  max_months: z.int().min(1).max(216),
});
const capacity = z.int().min(1).max(500);

export const classroomCreateRequestSchema = z.object({
  branch_id: uuidSchema,
  name,
  capacity,
  age_range: ageRange,
  status: z.enum(['DRAFT', 'ACTIVE']).optional(),
});
export type ClassroomCreateRequestInput = z.infer<typeof classroomCreateRequestSchema>;

export const classroomUpdateRequestSchema = z.object({
  name: name.optional(),
  capacity: capacity.optional(),
  age_range: ageRange.optional(),
  status: z.enum(['ACTIVE']).optional(),
});
export type ClassroomUpdateRequestInput = z.infer<typeof classroomUpdateRequestSchema>;

export const platformTenantCreateRequestSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(63)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name,
  plan: z.enum(PLAN_CODE),
  owner: z.object({ email: z.email().max(320), display_name: z.string().min(1).max(120) }),
  contact_phone: phoneSchema.optional(),
});
export type PlatformTenantCreateRequestInput = z.infer<typeof platformTenantCreateRequestSchema>;
