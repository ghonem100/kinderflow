/** §2.5 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import {
  CHILD_DOCUMENT_TYPE,
  CONSENT_TYPE,
  GUARDIAN_RELATIONSHIP,
  MEDICAL_RECORD_CATEGORY,
} from '../enums.js';
import { uuidSchema } from './common.js';

const name = z.object({ ar: z.string().min(1).max(200), en: z.string().min(1).max(200) });
const fullName = z.string().min(1).max(200);
const day = z.iso.date();

/** E.164. The length is checked for Egyptian and Gulf numbers. */
export const mobilePhoneSchema = z
  .string()
  .regex(
    /^\+(20(1[0125][0-9]{8}|[2-9][0-9]{7,8})|(966|971)[0-9]{8,9}|(965|968|973|974)[0-9]{8}|(?!20|96[568]|97[134])[1-9][0-9]{6,14})$/,
  );
export const nationalIdSchema = z.string().regex(/^[0-9A-Za-z-]{5,20}$/);

const guardianProfile = z.object({
  full_name: fullName,
  phone: mobilePhoneSchema,
  email: z.email().max(320).nullable().optional(),
  national_id: nationalIdSchema.nullable().optional(),
});
export const guardianUpdateRequestSchema = guardianProfile.partial();
export type GuardianUpdateRequestInput = z.infer<typeof guardianUpdateRequestSchema>;

const link = z.object({
  relationship: z.enum(GUARDIAN_RELATIONSHIP),
  is_primary: z.boolean(),
});
export const guardianLinkUpdateRequestSchema = link.partial();
export type GuardianLinkUpdateRequestInput = z.infer<typeof guardianLinkUpdateRequestSchema>;

/** That exactly one of `guardian_id` and `profile` is sent is checked by the API. */
export const guardianLinkRequestSchema = link.extend({
  guardian_id: uuidSchema.optional(),
  profile: guardianProfile.optional(),
});
export type GuardianLinkRequestInput = z.infer<typeof guardianLinkRequestSchema>;

export const medicalRecordCreateRequestSchema = z.object({
  category: z.enum(MEDICAL_RECORD_CATEGORY),
  summary: z.string().min(1).max(200),
  notes: z.string().max(4000).nullable().optional(),
  is_alert: z.boolean().optional(),
});
export type MedicalRecordCreateRequestInput = z.infer<typeof medicalRecordCreateRequestSchema>;

export const medicalRecordUpdateRequestSchema = medicalRecordCreateRequestSchema.partial();
export type MedicalRecordUpdateRequestInput = z.infer<typeof medicalRecordUpdateRequestSchema>;

const consentAnswer = z.object({ type: z.enum(CONSENT_TYPE), granted: z.boolean() });
export const consentUpdateRequestSchema = z.object({
  guardian_id: uuidSchema.optional(),
  consents: z.array(consentAnswer).min(1).max(3),
});
export type ConsentUpdateRequestInput = z.infer<typeof consentUpdateRequestSchema>;

const placementOverride = z.object({ reason: z.string().min(1).max(500) });

/** That one guardian is primary is checked by the API, and by the form. */
export const childCreateRequestSchema = z.object({
  name,
  date_of_birth: day,
  branch_id: uuidSchema,
  classroom_id: uuidSchema.nullable().optional(),
  guardians: z.array(guardianLinkRequestSchema).max(10),
  medical_records: z.array(medicalRecordCreateRequestSchema).max(30).optional(),
  consents: z.array(consentAnswer).max(3).optional(),
  placement_override: placementOverride.optional(),
});
export type ChildCreateRequestInput = z.infer<typeof childCreateRequestSchema>;

export const childUpdateRequestSchema = z.object({
  name: name.optional(),
  date_of_birth: day.optional(),
  branch_id: uuidSchema.optional(),
  classroom_id: uuidSchema.nullable().optional(),
  photo_media_id: uuidSchema.nullable().optional(),
  placement_override: placementOverride.optional(),
});
export type ChildUpdateRequestInput = z.infer<typeof childUpdateRequestSchema>;

export const childWithdrawRequestSchema = z.object({
  reason: z.string().min(1).max(500),
  withdrawn_on: day.optional(),
});
export type ChildWithdrawRequestInput = z.infer<typeof childWithdrawRequestSchema>;

export const pickupCreateRequestSchema = z.object({
  full_name: fullName,
  relationship: z.string().min(1).max(100),
  phone: mobilePhoneSchema,
  national_id: nationalIdSchema.nullable().optional(),
  identity_descriptor: z.string().max(300).nullable().optional(),
  photo_media_id: uuidSchema.nullable().optional(),
  valid_until: day.nullable().optional(),
});
export type PickupCreateRequestInput = z.infer<typeof pickupCreateRequestSchema>;

export const pickupUpdateRequestSchema = pickupCreateRequestSchema
  .partial()
  .extend({ is_active: z.boolean().optional() });
export type PickupUpdateRequestInput = z.infer<typeof pickupUpdateRequestSchema>;

export const childDocumentCreateRequestSchema = z.object({
  type: z.enum(CHILD_DOCUMENT_TYPE),
  title: z.string().min(1).max(200),
  expires_on: day.nullable().optional(),
  media_id: uuidSchema,
});
export type ChildDocumentCreateRequestInput = z.infer<typeof childDocumentCreateRequestSchema>;
