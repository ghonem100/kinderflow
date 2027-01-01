/** §2.17 request schemas. Provisioning is in `tenancy.ts`. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

export const BREAK_GLASS_STATUSES = ['active', 'expired', 'closed'] as const;
export type BreakGlassStatus = (typeof BREAK_GLASS_STATUSES)[number];
export const FLAG_KINDS = ['kill_switch', 'release'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** The header that names the grant under which platform staff read a nursery. */
export const BREAK_GLASS_HEADER = 'X-Break-Glass';

/** The owners of the nursery can read it. */
export const platformReasonSchema = z.string().min(10).max(500).regex(/\S/);

export const tenantSuspendRequestSchema = z.object({
  reason: platformReasonSchema,
  parent_read_only_days: z.int().min(0).max(90).optional(),
});
export type TenantSuspendRequestInput = z.infer<typeof tenantSuspendRequestSchema>;

export const ownerInviteRequestSchema = z.object({
  email: z.email().max(320),
  display_name: z.string().min(1).max(120),
});
export type OwnerInviteRequestInput = z.infer<typeof ownerInviteRequestSchema>;

export const ownerSecondFactorResetRequestSchema = z.object({ reason: platformReasonSchema });
export type OwnerSecondFactorResetRequestInput = z.infer<
  typeof ownerSecondFactorResetRequestSchema
>;

export const tenantReactivateRequestSchema = z.object({ reason: platformReasonSchema.optional() });
export type TenantReactivateRequestInput = z.infer<typeof tenantReactivateRequestSchema>;

export const tenantDeletionRequestSchema = z.object({
  reason: platformReasonSchema,
  confirm_slug: z.string().min(1).max(63),
});
export type TenantDeletionRequestInput = z.infer<typeof tenantDeletionRequestSchema>;

export const breakGlassRequestSchema = z.object({
  tenant_id: uuidSchema,
  reason: platformReasonSchema,
  duration_minutes: z.int().min(15).max(240),
});
export type BreakGlassRequestInput = z.infer<typeof breakGlassRequestSchema>;

export const platformFlagUpdateRequestSchema = z.object({
  enabled: z.boolean(),
  reason: platformReasonSchema,
});
export type PlatformFlagUpdateRequestInput = z.infer<typeof platformFlagUpdateRequestSchema>;

export const tenantExportRequestSchema = z.object({ reason: platformReasonSchema });
export type TenantExportRequestInput = z.infer<typeof tenantExportRequestSchema>;
