/** §2.4 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import { uuidSchema } from './common.js';
import { phoneSchema } from './tenancy.js';

/** The roles that a nursery gives to its staff. Parents are invited from a child's file. */
export const STAFF_ROLES = [
  'OWNER',
  'BRANCH_MANAGER',
  'ACCOUNTANT',
  'RECEPTIONIST',
  'TEACHER',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

const displayName = z.string().min(1).max(120);
const locale = z.string().regex(/^(ar|en)(-[A-Z]{2})?$/);

/** Which of the two ids a role needs is checked by the API (RBAC §2.3). */
export const roleGrantRequestSchema = z.object({
  role: z.enum(STAFF_ROLES),
  branch_id: uuidSchema.optional(),
  classroom_id: uuidSchema.optional(),
});
export type RoleGrantRequestInput = z.infer<typeof roleGrantRequestSchema>;

export const userInviteRequestSchema = roleGrantRequestSchema.extend({
  email: z.email().max(320),
  display_name: displayName,
  locale: locale.optional(),
});
export type UserInviteRequestInput = z.infer<typeof userInviteRequestSchema>;

export const userUpdateRequestSchema = z.object({
  display_name: displayName.optional(),
  phone: phoneSchema.nullable().optional(),
  locale: locale.nullable().optional(),
});
export type UserUpdateRequestInput = z.infer<typeof userUpdateRequestSchema>;
