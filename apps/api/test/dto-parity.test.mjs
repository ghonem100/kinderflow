/**
 * Every body the shared zod schema accepts is accepted by the API's DTO, and the
 * API refuses what the schema refuses (validation.pipe.ts, "parity").
 */
import 'reflect-metadata';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  announcementCreateRequestSchema,
  announcementUpdateRequestSchema,
  branchCreateRequestSchema,
  branchUpdateRequestSchema,
  childCreateRequestSchema,
  childImportRequestSchema,
  childUpdateRequestSchema,
  childWithdrawRequestSchema,
  classroomCreateRequestSchema,
  classroomUpdateRequestSchema,
  consentUpdateRequestSchema,
  importCheckRequestSchema,
  conversationCreateRequestSchema,
  conversationEscalateRequestSchema,
  conversationReadRequestSchema,
  messageCreateRequestSchema,
  guardianLinkRequestSchema,
  guardianLinkUpdateRequestSchema,
  guardianUpdateRequestSchema,
  invitationAcceptRequestSchema,
  discountRuleCreateRequestSchema,
  discountRuleUpdateRequestSchema,
  feeAssignmentCreateRequestSchema,
  feeAssignmentUpdateRequestSchema,
  creditApplyRequestSchema,
  creditNoteCreateRequestSchema,
  creditNoteRejectRequestSchema,
  feePlanCreateRequestSchema,
  paymentCreateRequestSchema,
  paymentReverseRequestSchema,
  invoiceGenerateRequestSchema,
  invoiceIssueBatchRequestSchema,
  invoiceUpdateRequestSchema,
  feePlanUpdateRequestSchema,
  auditExportRequestSchema,
  exportRequestSchema,
  loginRequestSchema,
  mfaEnrollRequestSchema,
  mfaVerifyRequestSchema,
  notificationMarkReadRequestSchema,
  notificationPreferencesUpdateRequestSchema,
  pushSubscriptionCreateRequestSchema,
  incidentCloseRequestSchema,
  incidentContactCreateRequestSchema,
  incidentCreateRequestSchema,
  incidentUpdateRequestSchema,
  medicationAdministrationCreateRequestSchema,
  medicationAuthorizationCreateRequestSchema,
  medicationAuthorizationRevokeRequestSchema,
  medicalRecordCreateRequestSchema,
  medicalRecordUpdateRequestSchema,
  childDocumentCreateRequestSchema,
  mediaUploadRequestSchema,
  attendanceAmendmentCreateRequestSchema,
  attendanceEventCreateRequestSchema,
  attendanceRejectRequestSchema,
  attendanceReviewRequestSchema,
  attendanceSyncRequestSchema,
  activityBatchRequestSchema,
  activityEntryCreateRequestSchema,
  activityEntryUpdateRequestSchema,
  activitySyncRequestSchema,
  aiSettingsUpdateRequestSchema,
  dailyReportRejectRequestSchema,
  dailyReportUpdateRequestSchema,
  pickupCreateRequestSchema,
  pickupUpdateRequestSchema,
  organizationUpdateRequestSchema,
  passwordForgotRequestSchema,
  passwordResetRequestSchema,
  breakGlassRequestSchema,
  platformFlagUpdateRequestSchema,
  platformTenantCreateRequestSchema,
  tenantDeletionRequestSchema,
  tenantExportRequestSchema,
  ownerInviteRequestSchema,
  ownerSecondFactorResetRequestSchema,
  tenantReactivateRequestSchema,
  tenantSuspendRequestSchema,
  roleGrantRequestSchema,
  tenantSettingsUpdateRequestSchema,
  userInviteRequestSchema,
  userUpdateRequestSchema,
} from '@kf/contracts';

import {
  ActivityBatchDto,
  ActivityEntryCreateDto,
  ActivityEntryUpdateDto,
  ActivitySyncDto,
} from '../dist/modules/activities/presentation/activities.dto.js';
import {
  AuditExportRequestDto,
  ExportRequestDto,
} from '../dist/modules/analytics/presentation/analytics.dto.js';
import {
  AnnouncementCreateDto,
  AnnouncementUpdateDto,
} from '../dist/modules/communication/presentation/announcements.dto.js';
import {
  ConversationCreateDto,
  ConversationEscalateDto,
  ConversationReadDto,
  MessageCreateDto,
} from '../dist/modules/communication/presentation/conversations.dto.js';
import {
  IncidentCloseDto,
  IncidentContactCreateDto,
  IncidentCreateDto,
  IncidentUpdateDto,
} from '../dist/modules/communication/presentation/incidents.dto.js';
import {
  MarkReadDto,
  PreferencesUpdateDto,
  PushSubscriptionDto,
} from '../dist/modules/communication/presentation/notifications.dto.js';
import {
  AuthorizationCreateDto,
  AuthorizationRevokeDto,
  DoseCreateDto,
} from '../dist/modules/activities/presentation/medication.dto.js';
import {
  ReportRejectDto,
  ReportUpdateDto,
} from '../dist/modules/activities/presentation/reports.dto.js';
import { AiSettingsUpdateDto } from '../dist/modules/ai/presentation/ai.dto.js';
import {
  AttendanceAmendmentCreateDto,
  AttendanceEventCreateDto,
  AttendanceRejectDto,
  AttendanceReviewDto,
  AttendanceSyncDto,
} from '../dist/modules/attendance/presentation/attendance.dto.js';
import {
  ChildCreateDto,
  ChildUpdateDto,
  ChildWithdrawDto,
  ConsentUpdateDto,
  GuardianLinkDto,
  GuardianLinkUpdateDto,
  GuardianUpdateDto,
  MedicalRecordCreateDto,
  MedicalRecordUpdateDto,
  ChildDocumentCreateDto,
  PickupCreateDto,
  PickupUpdateDto,
} from '../dist/modules/children/presentation/children.dto.js';
import {
  DiscountRuleCreateDto,
  DiscountRuleUpdateDto,
  FeeAssignmentCreateDto,
  FeeAssignmentUpdateDto,
  FeePlanCreateDto,
  FeePlanUpdateDto,
} from '../dist/modules/billing/presentation/plans.dto.js';
import {
  InvoiceGenerateDto,
  InvoiceIssueBatchDto,
  InvoiceUpdateDto,
} from '../dist/modules/billing/presentation/invoices.dto.js';
import {
  CreditApplyDto,
  CreditNoteCreateDto,
  CreditNoteRejectDto,
  PaymentCreateDto,
  PaymentReverseDto,
} from '../dist/modules/billing/presentation/payments.dto.js';
import { MediaUploadRequestDto } from '../dist/modules/media/presentation/media.dto.js';
import {
  InvitationAcceptDto,
  LoginDto,
  MfaEnrollDto,
  MfaVerifyDto,
  PasswordForgotDto,
  PasswordResetDto,
} from '../dist/modules/iam/presentation/auth.dto.js';
import {
  RoleGrantDto,
  UserInviteDto,
  UserUpdateDto,
} from '../dist/modules/iam/presentation/users.dto.js';
import {
  BreakGlassRequestDto,
  FlagUpdateDto,
  TenantCreateDto,
  TenantDeletionDto,
  TenantExportDto,
  OwnerInviteDto,
  OwnerSecondFactorResetDto,
  TenantReactivateDto,
  TenantSuspendDto,
} from '../dist/modules/platform/presentation/tenant.dto.js';
import {
  BranchCreateDto,
  BranchUpdateDto,
  ClassroomCreateDto,
  ClassroomUpdateDto,
  OrganizationUpdateDto,
  SettingsUpdateDto,
} from '../dist/modules/tenancy/presentation/tenancy.dto.js';
import {
  ChildImportDto,
  ImportCheckDto,
} from '../dist/modules/onboarding/presentation/import.dto.js';
import { createValidationPipe } from '../dist/shared-kernel/http/validation.pipe.js';

const EMAILS = {
  valid: ['a@b.co', 'First.Last+tag@sub.example.com', 'x_y-z@example.org'],
  invalid: ['', 'plain', 'a@b', 'a b@example.com', `${'a'.repeat(320)}@example.com`, 5, null],
};
const text = (min, max) => ({
  valid: ['x'.repeat(Math.max(min, 1)), 'ك'.repeat(max), 'x'.repeat(max)],
  invalid: ['x'.repeat(max + 1), 7, null, ...(min > 0 ? ['x'.repeat(min - 1)] : [])],
});

const integer = (min, max) => ({
  valid: [min, max],
  invalid: [min - 1, max + 1, min + 0.5, String(min), null],
});
const BASE64 = {
  valid: ['A', 'UEsDBBQ+/w=='],
  invalid: ['', 'a b', 'data:x;base64,AA==', 'A===', 'A'.repeat(2_800_001), 5, null],
};
const nullable = ({ valid, invalid }) => ({
  valid: [...valid, null],
  invalid: invalid.filter((value) => value !== null),
});
const TIMES = ['00:00', '23:59'];
const NOT_TIMES = ['24:00', '9:00', '09:60', '09:00:00', '', 900, null];
const REASON = {
  valid: ['The contract ended', 'م'.repeat(500)],
  invalid: ['too short', ' '.repeat(12), 'a'.repeat(501), null, 5],
};
const NAME = {
  valid: [{ ar: 'ف', en: 'x'.repeat(200) }],
  invalid: [
    { ar: 'ف' },
    { ar: '', en: 'x' },
    { ar: 'ف', en: 'x'.repeat(201) },
    [{ ar: 'ف', en: 'x' }],
    [],
    'x',
    null,
  ],
};
const PHONE = {
  valid: ['+20 100 123 4567', '19123', '02 (1234) 56'],
  invalid: ['', '+', 'phone', '1'.repeat(21), 19123, null],
};
const ZONE = {
  valid: ['Africa/Cairo', 'UTC'],
  invalid: ['', 'Mars/Base', 'x'.repeat(65), 2, null],
};
const TIME = { valid: TIMES, invalid: NOT_TIMES };
const POINT = {
  valid: [{ latitude: -90, longitude: 180 }],
  invalid: [{ latitude: 91, longitude: 0 }, { latitude: 0 }, { latitude: '0', longitude: 0 }, 'x'],
};
const AGES = {
  valid: [{ min_months: 0, max_months: 216 }],
  invalid: [
    { min_months: 0 },
    { min_months: -1, max_months: 5 },
    { min_months: 1.5, max_months: 5 },
    null,
  ],
};
const BRANCH = {
  name: NAME,
  address: nullable(text(0, 500)),
  phone: nullable(PHONE),
  location: nullable(POINT),
  timezone: ZONE,
  closing_time: TIME,
  late_pickup_grace_minutes: integer(0, 240),
};
const CLASSROOM = { name: NAME, capacity: integer(1, 500), age_range: AGES };
const BRANCH_ID = '01890a5d-ac96-774b-bcce-b302099a8057';

const LOCALE = { valid: ['ar', 'en', 'ar-EG'], invalid: ['fr', 'ar-eg', '', 1, null] };
const ID = { valid: [BRANCH_ID], invalid: ['x', '', 1, null] };
const GRANT = {
  role: { valid: ['OWNER', 'TEACHER'], invalid: ['PARENT', 'SUPER_ADMIN', '', null] },
  branch_id: ID,
  classroom_id: ID,
};

const ID_OR_NULL = { valid: [BRANCH_ID, null], invalid: ['x', '', 1] };
const FLAG = { valid: [true, false], invalid: ['true', 1, null] };
const DAY = {
  valid: ['2024-02-29'],
  invalid: ['2023-02-29', '2024-2-9', '2024-01-01T00:00:00Z', '', 20240101, null],
};
const MOBILE = {
  valid: ['+201001234567', '+20223456789', '+966501234567', '+97450123456', '+4915112345678'],
  invalid: ['01001234567', '+201301234567', '+20100123456', '+9665', '+0100', '', 1, null],
};
const NATIONAL_ID = {
  valid: ['29001011234567', 'A-12345'],
  invalid: ['1234', 'x'.repeat(21), '٢٩٠٠١٠١', 'a b c d', 5],
};
const RELATIONSHIP = { valid: ['MOTHER', 'OTHER'], invalid: ['AUNT', '', null] };
const PROFILE = { full_name: 'Mona', phone: '+201001234567' };
const LINK = { guardian_id: BRANCH_ID, relationship: 'MOTHER', is_primary: true };
const RECORD = { category: 'ALLERGY', summary: 'Peanuts' };
const MEDICAL = {
  category: { valid: ['DIET'], invalid: ['FEVER', '', null] },
  summary: text(1, 200),
  notes: nullable(text(0, 4000)),
  is_alert: FLAG,
};
const GUARDIAN = {
  full_name: text(1, 200),
  phone: MOBILE,
  email: nullable(EMAILS),
  national_id: nullable(NATIONAL_ID),
};
const PICKUP = {
  full_name: text(1, 200),
  relationship: text(1, 100),
  phone: MOBILE,
  national_id: nullable(NATIONAL_ID),
  identity_descriptor: nullable(text(0, 300)),
  photo_media_id: ID_OR_NULL,
  valid_until: nullable(DAY),
};
const ANSWERS = {
  valid: [[{ type: 'PHOTO_GROUP', granted: false }]],
  invalid: [
    [{ type: 'PHOTO', granted: false }],
    [{ type: 'PHOTO_GROUP' }],
    Array(4).fill({ type: 'PHOTO_GROUP', granted: true }),
    'x',
    null,
  ],
};
const OVERRIDE = {
  valid: [{ reason: 'x' }],
  invalid: [{}, { reason: '' }, { reason: 'x'.repeat(501) }, [], null],
};
const CHILD = {
  name: NAME,
  date_of_birth: DAY,
  branch_id: ID,
  classroom_id: ID_OR_NULL,
  placement_override: OVERRIDE,
};

const FLAT = { type: 'FLAT', amount_minor: 5000, rate_bp: null, grace_days: 0 };
const BILLING = {
  valid: [
    {},
    { due_days: 0, reminder_days: [], late_fee: null, payment_instructions: null },
    { due_days: 90, reminder_days: [1, 180], late_fee: FLAT },
    { late_fee: { type: 'PERCENTAGE', amount_minor: null, rate_bp: 10_000, grace_days: 90 } },
    { payment_instructions: { ar: 'x', en: 'x'.repeat(1000) } },
  ],
  invalid: [
    { due_days: 91 },
    { due_days: null },
    { reminder_days: [0] },
    { reminder_days: [181] },
    { reminder_days: [3, 3] },
    { reminder_days: [1.5] },
    { reminder_days: Array.from({ length: 11 }, (_, i) => i + 1) },
    { reminder_days: null },
    { late_fee: { ...FLAT, rate_bp: 5 } },
    { late_fee: { ...FLAT, amount_minor: null } },
    { late_fee: { ...FLAT, amount_minor: 0 } },
    { late_fee: { ...FLAT, type: 'PERCENTAGE' } },
    { late_fee: { ...FLAT, grace_days: 91 } },
    { late_fee: { type: 'FLAT', amount_minor: 5000, grace_days: 1 } },
    { late_fee: { ...FLAT, type: 'DAILY' } },
    { payment_instructions: { ar: 'x' } },
    { payment_instructions: { ar: ' ', en: 'x' } },
    null,
  ],
};

/** One valid body per DTO; each field is then replaced by each of its values. */
const CASES = [
  {
    dto: LoginDto,
    schema: loginRequestSchema,
    body: { email: 'a@b.co', password: 'secret' },
    fields: { email: EMAILS, password: text(1, 256), tenant: text(1, 63) },
    optional: ['tenant'],
  },
  {
    dto: MfaEnrollDto,
    schema: mfaEnrollRequestSchema,
    body: { mfa_token: 't' },
    fields: { mfa_token: { valid: ['x'], invalid: ['', 1, null] } },
    optional: [],
  },
  {
    dto: MfaVerifyDto,
    schema: mfaVerifyRequestSchema,
    body: { mfa_token: 't', code: '123456' },
    fields: { mfa_token: { valid: ['x'], invalid: ['', 1, null] }, code: text(6, 32) },
    optional: [],
  },
  {
    dto: PasswordForgotDto,
    schema: passwordForgotRequestSchema,
    body: { email: 'a@b.co' },
    fields: { email: EMAILS },
    optional: [],
  },
  {
    dto: PasswordResetDto,
    schema: passwordResetRequestSchema,
    body: { token: 't', password: 'long enough' },
    fields: { token: { valid: ['x'], invalid: ['', 1, null] }, password: text(10, 256) },
    optional: [],
  },
  {
    dto: InvitationAcceptDto,
    schema: invitationAcceptRequestSchema,
    body: { token: 't', password: 'long enough' },
    fields: {
      token: { valid: ['x'], invalid: ['', 1, null] },
      password: text(10, 256),
      display_name: text(1, 120),
    },
    optional: [],
  },
  {
    dto: RoleGrantDto,
    schema: roleGrantRequestSchema,
    body: { role: 'OWNER' },
    fields: GRANT,
    optional: [],
  },
  {
    dto: UserInviteDto,
    schema: userInviteRequestSchema,
    body: { role: 'OWNER', email: 'a@b.co', display_name: 'Mona' },
    fields: { ...GRANT, email: EMAILS, display_name: text(1, 120), locale: LOCALE },
    optional: [],
  },
  {
    dto: UserUpdateDto,
    schema: userUpdateRequestSchema,
    body: {},
    fields: { display_name: text(1, 120), phone: nullable(PHONE), locale: nullable(LOCALE) },
    optional: [],
  },
  {
    dto: OrganizationUpdateDto,
    schema: organizationUpdateRequestSchema,
    body: {},
    fields: { name: NAME, contact_email: nullable(EMAILS), contact_phone: nullable(PHONE) },
    optional: [],
  },
  {
    dto: SettingsUpdateDto,
    schema: tenantSettingsUpdateRequestSchema,
    body: {},
    fields: {
      locale: LOCALE,
      timezone: ZONE,
      quiet_hours: {
        valid: [{ start: '20:00', end: '08:00' }],
        invalid: [{ start: '20:00' }, { start: '20:00', end: '8' }, null],
      },
      billing_cycle_day: integer(1, 28),
      require_report_open: FLAG,
      billing: BILLING,
      analytics: {
        valid: [
          {},
          {
            occupancy_target_bp: 1,
            collection_target_bp: 10_000,
            engagement_target_bp: 7_000,
            occupancy_drop_bp: 500,
            overdue_days: 90,
            overdue_count: 1_000,
            incident_hours: 168,
            alerts_off: ['occupancy_drop', 'incident_unacknowledged'],
          },
          { alerts_off: [] },
        ],
        invalid: [
          { occupancy_target_bp: 0 },
          { collection_target_bp: 10_001 },
          { engagement_target_bp: null },
          { occupancy_drop_bp: 1.5 },
          { overdue_days: 45 },
          { overdue_count: 0 },
          { incident_hours: 169 },
          { alerts_off: ['x'] },
          { alerts_off: ['occupancy_drop', 'occupancy_drop'] },
          null,
        ],
      },
    },
    optional: [],
  },
  {
    dto: BranchCreateDto,
    schema: branchCreateRequestSchema,
    body: { name: NAME.valid[0], closing_time: '16:00' },
    fields: BRANCH,
    optional: [],
  },
  {
    dto: BranchUpdateDto,
    schema: branchUpdateRequestSchema,
    body: {},
    fields: BRANCH,
    optional: [],
  },
  {
    dto: ClassroomCreateDto,
    schema: classroomCreateRequestSchema,
    body: { branch_id: BRANCH_ID, name: NAME.valid[0], capacity: 5, age_range: AGES.valid[0] },
    fields: {
      ...CLASSROOM,
      branch_id: ID,
      status: { valid: ['DRAFT', 'ACTIVE'], invalid: ['ARCHIVED', '', null] },
    },
    optional: [],
  },
  {
    dto: ClassroomUpdateDto,
    schema: classroomUpdateRequestSchema,
    body: {},
    fields: { ...CLASSROOM, status: { valid: ['ACTIVE'], invalid: ['DRAFT', 'ARCHIVED', null] } },
    optional: [],
  },
  {
    dto: TenantSuspendDto,
    schema: tenantSuspendRequestSchema,
    body: { reason: REASON.valid[0] },
    fields: {
      reason: REASON,
      parent_read_only_days: { valid: [0, 90], invalid: [-1, 91, 1.5, '1', null] },
    },
    optional: [],
  },
  {
    dto: OwnerInviteDto,
    schema: ownerInviteRequestSchema,
    body: { email: 'mona@example.test', display_name: 'Mona' },
    fields: {
      email: { valid: ['a@example.test'], invalid: ['nobody', '', null] },
      display_name: { valid: ['م'.repeat(120)], invalid: ['', 'a'.repeat(121), null] },
    },
    optional: [],
  },
  {
    dto: OwnerSecondFactorResetDto,
    schema: ownerSecondFactorResetRequestSchema,
    body: { reason: REASON.valid[0] },
    fields: { reason: REASON },
    optional: [],
  },
  {
    dto: TenantReactivateDto,
    schema: tenantReactivateRequestSchema,
    body: {},
    fields: { reason: REASON },
    optional: [],
  },
  {
    dto: TenantDeletionDto,
    schema: tenantDeletionRequestSchema,
    body: { reason: REASON.valid[0], confirm_slug: 'al-nour' },
    fields: {
      reason: REASON,
      confirm_slug: { valid: ['a', 'a'.repeat(63)], invalid: ['', 'a'.repeat(64), null] },
    },
    optional: [],
  },
  {
    dto: BreakGlassRequestDto,
    schema: breakGlassRequestSchema,
    body: { tenant_id: BRANCH_ID, reason: REASON.valid[0], duration_minutes: 30 },
    fields: {
      reason: REASON,
      tenant_id: ID,
      duration_minutes: { valid: [15, 240], invalid: [14, 241, 15.5, '30', null] },
    },
    optional: [],
  },
  {
    dto: TenantExportDto,
    schema: tenantExportRequestSchema,
    body: { reason: REASON.valid[0] },
    fields: { reason: REASON },
    optional: [],
  },
  {
    dto: ImportCheckDto,
    schema: importCheckRequestSchema,
    body: { file: 'UEsDBA==' },
    fields: { file: BASE64 },
    optional: [],
  },
  {
    dto: ChildImportDto,
    schema: childImportRequestSchema,
    body: { file: 'UEsDBA==' },
    fields: { file: BASE64, confirm: { valid: [true, false], invalid: ['true', 1, null] } },
    optional: ['confirm'],
  },
  {
    dto: FlagUpdateDto,
    schema: platformFlagUpdateRequestSchema,
    body: { enabled: true, reason: REASON.valid[0] },
    fields: { reason: REASON, enabled: { valid: [false], invalid: ['true', 1, null] } },
    optional: [],
  },
  {
    dto: TenantCreateDto,
    schema: platformTenantCreateRequestSchema,
    body: {
      slug: 'al-nour',
      name: NAME.valid[0],
      plan: 'SMALL',
      owner: { email: 'mona@example.test', display_name: 'Mona' },
    },
    fields: {
      slug: {
        valid: ['ab', 'al-nour-2', 'a'.repeat(63)],
        invalid: ['a', 'a'.repeat(64), 'Al', 'a-', '-a', 'a--b', 'a b', '', null, 5],
      },
      name: NAME,
      plan: { valid: ['SMALL', 'LARGE'], invalid: ['small', '', null] },
      owner: {
        valid: [{ email: 'a@example.test', display_name: 'م'.repeat(120) }],
        invalid: [
          { email: 'nobody', display_name: 'Mona' },
          { email: 'a@example.test', display_name: '' },
          { email: 'a@example.test', display_name: 'a'.repeat(121) },
          { email: 'a@example.test' },
          {},
          [],
          null,
        ],
      },
      contact_phone: { valid: ['+20 100 000 0000'], invalid: ['x', '', null] },
    },
    optional: [],
  },
  {
    dto: ChildCreateDto,
    schema: childCreateRequestSchema,
    body: {
      name: { ar: 'س', en: 'x' },
      date_of_birth: '2024-01-01',
      branch_id: BRANCH_ID,
      guardians: [LINK],
    },
    fields: {
      ...CHILD,
      guardians: {
        valid: [[], [LINK, { profile: PROFILE, relationship: 'FATHER', is_primary: false }]],
        invalid: [
          [{ ...LINK, relationship: 'AUNT' }],
          [{ ...LINK, is_primary: undefined }],
          [{ ...LINK, profile: { full_name: 'Mona' } }],
          Array(11).fill(LINK),
          LINK,
          null,
        ],
      },
      medical_records: { valid: [[], [RECORD]], invalid: [[{}], Array(31).fill(RECORD), null] },
      consents: { ...ANSWERS, valid: [[], ...ANSWERS.valid] },
    },
    optional: [],
  },
  {
    dto: ChildUpdateDto,
    schema: childUpdateRequestSchema,
    body: {},
    fields: { ...CHILD, photo_media_id: ID_OR_NULL },
    optional: [],
  },
  {
    dto: ChildWithdrawDto,
    schema: childWithdrawRequestSchema,
    body: { reason: 'moved' },
    fields: { reason: text(1, 500), withdrawn_on: DAY },
    optional: [],
  },
  {
    dto: GuardianLinkDto,
    schema: guardianLinkRequestSchema,
    body: LINK,
    fields: {
      guardian_id: ID,
      profile: {
        valid: [PROFILE],
        invalid: [{}, { ...PROFILE, phone: '1' }, { ...PROFILE, email: 'x' }, [], null],
      },
      relationship: RELATIONSHIP,
      is_primary: FLAG,
    },
    optional: [],
  },
  {
    dto: GuardianLinkUpdateDto,
    schema: guardianLinkUpdateRequestSchema,
    body: {},
    fields: { relationship: RELATIONSHIP, is_primary: FLAG },
    optional: [],
  },
  {
    dto: GuardianUpdateDto,
    schema: guardianUpdateRequestSchema,
    body: {},
    fields: GUARDIAN,
    optional: [],
  },
  {
    dto: MedicalRecordCreateDto,
    schema: medicalRecordCreateRequestSchema,
    body: RECORD,
    fields: MEDICAL,
    optional: [],
  },
  {
    dto: MedicalRecordUpdateDto,
    schema: medicalRecordUpdateRequestSchema,
    body: {},
    fields: MEDICAL,
    optional: [],
  },
  {
    dto: ChildDocumentCreateDto,
    schema: childDocumentCreateRequestSchema,
    body: { type: 'OTHER', title: 'x', media_id: ID.valid[0] },
    fields: {
      type: { valid: ['CONTRACT'], invalid: ['x', null] },
      title: text(1, 200),
      expires_on: nullable(DAY),
      media_id: ID,
    },
    optional: [],
  },
  {
    dto: MediaUploadRequestDto,
    schema: mediaUploadRequestSchema,
    body: {
      filename: 'a.jpg',
      mime: 'image/jpeg',
      size: 1,
      owner_type: 'child_photo',
      owner_id: ID.valid[0],
    },
    fields: {
      filename: text(1, 255),
      mime: text(1, 100),
      size: { valid: [1, 30_000_000], invalid: [0, 1.5, '1', null] },
      owner_type: { valid: ['classroom_photo'], invalid: ['activity', null] },
      owner_id: ID,
      child_ids: {
        valid: [[ID.valid[0]]],
        invalid: [[], ['x'], Array(61).fill(ID.valid[0]), null],
      },
    },
    optional: [],
  },
  {
    dto: PickupCreateDto,
    schema: pickupCreateRequestSchema,
    body: { full_name: 'x', relationship: 'x', phone: '+201001234567' },
    fields: PICKUP,
    optional: [],
  },
  {
    dto: PickupUpdateDto,
    schema: pickupUpdateRequestSchema,
    body: {},
    fields: { ...PICKUP, is_active: FLAG },
    optional: [],
  },
  {
    dto: ConsentUpdateDto,
    schema: consentUpdateRequestSchema,
    body: { consents: ANSWERS.valid[0] },
    fields: { guardian_id: ID, consents: { ...ANSWERS, invalid: [[], ...ANSWERS.invalid] } },
    optional: [],
  },
];

const ATTENDANCE_EVENT = {
  client_event_id: BRANCH_ID,
  child_id: BRANCH_ID,
  direction: 'CHECK_IN',
  device_recorded_at: '2026-09-01T06:00:00Z',
};
const INSTANT = {
  valid: ['2026-09-01T06:00:00Z', '2026-09-01T06:00:00.123+02:00'],
  invalid: ['2026-09-01', '2026-09-01T06:00:00', '2026-02-30T06:00:00Z', '', 1, null],
};
const EVENT_FIELDS = {
  client_event_id: ID,
  child_id: ID,
  direction: { valid: ['CHECK_OUT'], invalid: ['OUT', '', null] },
  device_recorded_at: INSTANT,
  pickup_person_id: ID_OR_NULL,
  presented_person: nullable(text(0, 200)),
  blocked_at_gate: FLAG,
  acknowledged_alert_ids: { valid: [[], [BRANCH_ID]], invalid: [['x'], 'x', null] },
  note: nullable(text(0, 500)),
};
CASES.push({
  dto: AttendanceEventCreateDto,
  schema: attendanceEventCreateRequestSchema,
  body: ATTENDANCE_EVENT,
  fields: { ...EVENT_FIELDS, device_id: ID_OR_NULL },
  optional: [],
});
const AMENDED = {
  direction: { valid: ['CHECK_OUT'], invalid: ['OUT', '', null] },
  occurred_at: INSTANT,
  pickup_person_id: ID_OR_NULL,
  presented_person: nullable(text(0, 200)),
  reason: text(1, 500),
};
CASES.push(
  {
    dto: AiSettingsUpdateDto,
    schema: aiSettingsUpdateRequestSchema,
    body: { drafting_enabled: true, output_language: 'BOTH' },
    fields: {
      drafting_enabled: { valid: [true, false], invalid: ['true', 1, null] },
      output_language: { valid: ['BOTH', 'AR', 'EN'], invalid: ['both', 'FR', null] },
    },
    optional: ['drafting_enabled', 'output_language'],
  },
  {
    dto: AttendanceAmendmentCreateDto,
    schema: attendanceAmendmentCreateRequestSchema,
    body: { kind: 'ADD', reason: 'x' },
    fields: {
      ...AMENDED,
      kind: { valid: ['CORRECT', 'VOID'], invalid: ['REVIEW', '', null] },
      entry_id: ID,
    },
    optional: [],
  },
  {
    dto: AttendanceReviewDto,
    schema: attendanceReviewRequestSchema,
    body: { decision: 'accept', reason: 'x' },
    fields: { ...AMENDED, decision: { valid: ['amend', 'reject'], invalid: ['ok', '', null] } },
    optional: [],
  },
  {
    dto: AttendanceSyncDto,
    schema: attendanceSyncRequestSchema,
    body: { device_id: BRANCH_ID, device_time: INSTANT.valid[0], events: [ATTENDANCE_EVENT] },
    fields: {
      device_id: ID,
      device_time: INSTANT,
      events: {
        // What else is wrong with an event is an answer about that event.
        valid: [[{ client_event_id: BRANCH_ID, child_id: 1, what: 'ever' }]],
        invalid: [[], [{}], [null], [{ client_event_id: 'x' }], {}, null],
      },
    },
    optional: [],
  },
  {
    dto: AttendanceRejectDto,
    schema: attendanceRejectRequestSchema,
    body: { reason: 'x' },
    fields: { reason: text(1, 500) },
    optional: [],
  },
);

// What a payload holds is checked after the DTO, by the schema of its type.
const ACTIVITY = {
  type: 'MEAL',
  payload: { meal: 'LUNCH', amount_eaten: 'ALL' },
  device_recorded_at: INSTANT.valid[0],
};
const ACTIVITY_FIELDS = {
  type: { valid: ['MEAL'], invalid: ['MEDICATION_ADMIN', 'x', null] },
  payload: { valid: [ACTIVITY.payload], invalid: [[], 'x', null] },
  payload_version: { valid: [1], invalid: [2, '1', null] },
  device_recorded_at: INSTANT,
  occurred_at: INSTANT,
};
const ITEM = { client_event_id: BRANCH_ID, child_id: BRANCH_ID };
CASES.push(
  {
    dto: ActivityEntryCreateDto,
    schema: activityEntryCreateRequestSchema,
    body: { ...ITEM, ...ACTIVITY },
    fields: { client_event_id: ID, child_id: ID, ...ACTIVITY_FIELDS },
    optional: [],
  },
  {
    dto: ActivityBatchDto,
    schema: activityBatchRequestSchema,
    body: { ...ACTIVITY, items: [ITEM] },
    fields: {
      ...ACTIVITY_FIELDS,
      items: {
        valid: [Array(60).fill(ITEM)],
        invalid: [[], Array(61).fill(ITEM), [{}], [null], ['x'], [[ITEM]], {}, null],
      },
    },
    optional: [],
  },
  {
    dto: ActivitySyncDto,
    schema: activitySyncRequestSchema,
    body: { device_id: BRANCH_ID, device_time: INSTANT.valid[0], events: [ITEM] },
    fields: {
      device_id: ID,
      device_time: INSTANT,
      events: { valid: [[ITEM]], invalid: [[], [{}], [null], Array(201).fill(ITEM), {}, null] },
    },
    optional: [],
  },
  {
    dto: ActivityEntryUpdateDto,
    schema: activityEntryUpdateRequestSchema,
    body: {},
    fields: { payload: ACTIVITY_FIELDS.payload, occurred_at: INSTANT },
    optional: [],
  },
);
CASES.push(
  {
    dto: ReportUpdateDto,
    schema: dailyReportUpdateRequestSchema,
    body: { content: { ar: 'x', en: 'x' } },
    fields: {
      content: {
        valid: [
          { ar: null, en: 'x' },
          { ar: 'x'.repeat(4000), en: null },
        ],
        invalid: [
          { ar: null, en: null },
          { ar: 'x' },
          { en: 'x' },
          { ar: '', en: 'x' },
          { ar: 'x', en: 'x'.repeat(4001) },
          { ar: 1, en: 'x' },
          {},
          [],
          'x',
          null,
        ],
      },
    },
    optional: [],
  },
  {
    dto: ReportRejectDto,
    schema: dailyReportRejectRequestSchema,
    body: { note: 'x' },
    fields: { note: text(1, 500) },
    optional: [],
  },
);
CASES.push(
  {
    dto: AuthorizationCreateDto,
    schema: medicationAuthorizationCreateRequestSchema,
    body: {
      medication_name: 'x',
      dose: 'x',
      route: 'x',
      window_start: '12:00',
      window_end: '14:00',
      valid_from: '2026-09-01',
      valid_until: '2026-09-02',
      signature: { signed_name: 'x' },
    },
    fields: {
      medication_name: text(1, 200),
      dose: text(1, 200),
      route: text(1, 100),
      window_start: TIME,
      window_end: TIME,
      valid_from: DAY,
      valid_until: DAY,
      instructions: nullable(text(0, 500)),
      signature: {
        valid: [{ signed_name: 'x'.repeat(200) }, { signed_name: 'x', guardian_id: BRANCH_ID }],
        invalid: [
          { signed_name: '' },
          { signed_name: 'x'.repeat(201) },
          { signed_name: 'x', guardian_id: 'x' },
          { signed_name: 'x', guardian_id: null },
          {},
          [],
          'x',
          null,
        ],
      },
    },
    optional: ['instructions'],
  },
  {
    dto: AuthorizationRevokeDto,
    schema: medicationAuthorizationRevokeRequestSchema,
    body: { reason: 'x' },
    fields: { reason: text(1, 500) },
    optional: [],
  },
  {
    dto: DoseCreateDto,
    schema: medicationAdministrationCreateRequestSchema,
    body: { client_event_id: BRANCH_ID, authorization_id: BRANCH_ID },
    fields: { client_event_id: ID, authorization_id: ID, note: nullable(text(0, 500)) },
    optional: ['note'],
  },
);
CASES.push({
  dto: MarkReadDto,
  schema: notificationMarkReadRequestSchema,
  body: { ids: [BRANCH_ID] },
  fields: {
    ids: {
      valid: [Array(100).fill(BRANCH_ID)],
      invalid: [[], Array(101).fill(BRANCH_ID), ['x'], [null], BRANCH_ID, null],
    },
  },
  optional: [],
});
CASES.push({
  dto: ExportRequestDto,
  schema: exportRequestSchema,
  body: { kind: 'daily_reports', from: '2026-09-01', to: '2026-09-30' },
  fields: {
    kind: { valid: ['daily_reports', 'kpis'], invalid: ['PAYMENTS', 'audit_log', '', 1, null] },
    format: { valid: ['csv', 'xlsx'], invalid: ['CSV', 'pdf', '', null] },
    from: DAY,
    to: DAY,
    branch_id: ID,
  },
  optional: ['format', 'branch_id'],
});
CASES.push({
  dto: AuditExportRequestDto,
  schema: auditExportRequestSchema,
  body: { from: '2026-09-01', to: '2026-09-30' },
  fields: {
    format: { valid: ['csv', 'xlsx'], invalid: ['CSV', '', null] },
    from: DAY,
    to: DAY,
    entity_type: { valid: ['invoices'], invalid: ['Invoices', '', '1x', null] },
    actor_id: ID,
  },
  optional: ['format', 'entity_type', 'actor_id'],
});

const readable = (max) => {
  const { valid, invalid } = text(1, max);
  return { valid, invalid: [...invalid, '   ', '\n'] };
};
const HURT_CHILD = { child_id: BRANCH_ID, description: 'x' };
const INCIDENT = {
  type: { valid: ['FALL', 'BITE'], invalid: ['fall', '', 1, null] },
  severity: { valid: ['MINOR', 'SERIOUS'], invalid: ['HIGH', '', null] },
  occurred_at: INSTANT,
};
CASES.push(
  {
    dto: IncidentCreateDto,
    schema: incidentCreateRequestSchema,
    body: {
      children: [HURT_CHILD],
      type: 'FALL',
      severity: 'MINOR',
      occurred_at: INSTANT.valid[0],
    },
    fields: {
      ...INCIDENT,
      children: {
        valid: [[{ ...HURT_CHILD, actions_taken: null }], [{ ...HURT_CHILD, actions_taken: 'x' }]],
        invalid: [
          [],
          [HURT_CHILD, HURT_CHILD],
          [{ child_id: BRANCH_ID }],
          [{ ...HURT_CHILD, description: ' ' }],
          [{ ...HURT_CHILD, description: 'x'.repeat(2001) }],
          [{ ...HURT_CHILD, actions_taken: '' }],
          [null],
          HURT_CHILD,
          null,
        ],
      },
    },
    optional: [],
  },
  {
    dto: IncidentUpdateDto,
    schema: incidentUpdateRequestSchema,
    body: {},
    fields: {
      ...INCIDENT,
      description: readable(2000),
      actions_taken: nullable(readable(2000)),
    },
    optional: [],
  },
  {
    dto: IncidentContactCreateDto,
    schema: incidentContactCreateRequestSchema,
    body: { guardian_id: BRANCH_ID, outcome: 'REACHED', contacted_at: INSTANT.valid[0] },
    fields: {
      guardian_id: ID,
      outcome: { valid: ['MISSED'], invalid: ['CALLED', '', null] },
      contacted_at: INSTANT,
      note: nullable(readable(500)),
    },
    optional: [],
  },
  {
    dto: IncidentCloseDto,
    schema: incidentCloseRequestSchema,
    body: { note: 'x' },
    fields: { note: readable(500) },
    optional: [],
  },
);
CASES.push(
  {
    dto: ConversationCreateDto,
    schema: conversationCreateRequestSchema,
    body: { child_id: BRANCH_ID, kind: 'OFFICE' },
    fields: {
      child_id: ID,
      kind: { valid: ['TEACHER'], invalid: ['ADMIN', '', null] },
      person_id: ID,
    },
    optional: [],
  },
  {
    dto: MessageCreateDto,
    schema: messageCreateRequestSchema,
    body: { client_message_id: BRANCH_ID, body: 'x' },
    fields: { client_message_id: ID, body: readable(4000) },
    optional: [],
  },
  {
    dto: ConversationReadDto,
    schema: conversationReadRequestSchema,
    body: { message_id: BRANCH_ID },
    fields: { message_id: ID },
    optional: [],
  },
  {
    dto: ConversationEscalateDto,
    schema: conversationEscalateRequestSchema,
    body: { incident_id: BRANCH_ID, reason: 'x' },
    fields: { incident_id: ID, reason: readable(500) },
    optional: [],
  },
);
const TITLED = { title: 'x', body: 'x' };
const EVERYONE = { branch_id: null, classroom_id: null };
const ANNOUNCEMENT = {
  content: {
    valid: [
      { ar: TITLED, en: TITLED },
      { ar: null, en: TITLED },
      { ar: { title: 'x'.repeat(200), body: 'x'.repeat(4000) }, en: null },
    ],
    invalid: [
      { ar: null, en: null },
      { ar: TITLED },
      { en: TITLED },
      { ar: { title: 'x' }, en: null },
      { ar: { title: ' ', body: 'x' }, en: null },
      { ar: null, en: { title: 'x', body: 'x'.repeat(4001) } },
      { ar: 'x', en: null },
      {},
      'x',
      null,
    ],
  },
  audience: {
    valid: [
      { branch_id: BRANCH_ID, classroom_id: null },
      { branch_id: BRANCH_ID, classroom_id: BRANCH_ID },
    ],
    invalid: [
      { branch_id: null, classroom_id: BRANCH_ID },
      { branch_id: BRANCH_ID },
      { classroom_id: null },
      { branch_id: 'x', classroom_id: null },
      {},
      null,
    ],
  },
};
CASES.push(
  {
    dto: AnnouncementCreateDto,
    schema: announcementCreateRequestSchema,
    body: { content: { ar: TITLED, en: null }, audience: EVERYONE },
    fields: { ...ANNOUNCEMENT, follows_id: ID_OR_NULL },
    optional: [],
  },
  {
    dto: AnnouncementUpdateDto,
    schema: announcementUpdateRequestSchema,
    body: {},
    fields: ANNOUNCEMENT,
    optional: [],
  },
);

const CHOICE = { category: 'MESSAGES', channel: 'PUSH', enabled: false };
const KEYS = { p256dh: 'x'.repeat(87), auth: 'x'.repeat(22) };
CASES.push(
  {
    dto: PreferencesUpdateDto,
    schema: notificationPreferencesUpdateRequestSchema,
    body: { preferences: [CHOICE] },
    fields: {
      preferences: {
        valid: [Array(50).fill(CHOICE)],
        invalid: [
          [],
          Array(51).fill(CHOICE),
          [{ ...CHOICE, category: 'OTHER' }],
          [{ ...CHOICE, channel: 'FAX' }],
          [{ ...CHOICE, enabled: 'false' }],
          [{ category: 'MESSAGES', channel: 'PUSH' }],
          [null],
          CHOICE,
          null,
        ],
      },
    },
    optional: [],
  },
  {
    dto: PushSubscriptionDto,
    schema: pushSubscriptionCreateRequestSchema,
    body: { endpoint: 'https://fcm.googleapis.com/fcm/send/x:y', keys: KEYS },
    fields: {
      endpoint: {
        valid: ['https://web.push.apple.com/QGh?x=1'],
        invalid: ['http://fcm.googleapis.com/x', 'x', `https://a.co/${'x'.repeat(1000)}`, 1, null],
      },
      expirationTime: { valid: [null, 1_800_000_000_000], invalid: ['1'] },
      keys: {
        valid: [KEYS],
        invalid: [{ ...KEYS, auth: 'x' }, { ...KEYS, p256dh: 'x' }, { auth: KEYS.auth }, 'x', null],
      },
    },
    optional: ['expirationTime'],
  },
);

const BILLED_NAME = {
  valid: [{ ar: 'ف', en: 'x'.repeat(200) }],
  invalid: [{ ar: 'ف' }, { ar: ' ', en: 'x' }, { ar: 'ف', en: 'x'.repeat(201) }, 'x', null],
};
const FEE = { name: NAME.valid[0], type: 'MEALS', amount_minor: 100, period: 'ONCE' };
const COMPONENTS = {
  valid: [Array(20).fill(FEE), [{ ...FEE, id: BRANCH_ID, discountable: false }]],
  invalid: [
    [],
    Array(21).fill(FEE),
    [{ ...FEE, amount_minor: 0 }],
    [{ ...FEE, amount_minor: 1.5 }],
    [{ ...FEE, amount_minor: '100' }],
    [{ ...FEE, amount_minor: 100_000_001 }],
    [{ ...FEE, type: 'PENALTY' }],
    [{ ...FEE, period: 'WEEKLY' }],
    [{ ...FEE, id: 'x' }],
    [{ ...FEE, discountable: null }],
    [{ ...FEE, name: 'x' }],
    [null],
    FEE,
    null,
  ],
};
const AMOUNT = integer(1, 100_000_000);
const TIERS = {
  valid: [[{ from_child: 2, rate_bp: 1 }], [{ from_child: 20, rate_bp: 10_000 }]],
  invalid: [
    [],
    [
      { from_child: 2, rate_bp: 1 },
      { from_child: 2, rate_bp: 2 },
    ],
    [{ from_child: 0, rate_bp: 1 }],
    [{ from_child: 21, rate_bp: 1 }],
    [{ from_child: 2, rate_bp: 10_001 }],
    [{ from_child: 2 }],
    [null],
    'x',
    null,
  ],
};
/** Not with this type of rule. */
const never = ({ valid, invalid }) => ({ valid: [], invalid: [...valid, ...invalid] });
const RULE = { name: BILLED_NAME, position: integer(1, 1000), fee_plan_id: ID_OR_NULL };
const ruleOf = (type, terms, fields) => ({
  dto: DiscountRuleCreateDto,
  schema: discountRuleCreateRequestSchema,
  body: { name: NAME.valid[0], position: 1, type, ...terms },
  fields: {
    ...RULE,
    type: {
      valid: [type],
      invalid: ['OTHER', 'SIBLING', 'PERCENTAGE', '', null].filter((it) => it !== type),
    },
    ...fields,
  },
  optional: [],
});
CASES.push(
  ...[
    [FeePlanCreateDto, feePlanCreateRequestSchema, { name: NAME.valid[0], components: [FEE] }],
    [FeePlanUpdateDto, feePlanUpdateRequestSchema, {}],
  ].map(([dto, schema, body]) => ({
    dto,
    schema,
    body,
    fields: { name: BILLED_NAME, components: COMPONENTS },
    optional: [],
  })),
  ruleOf(
    'FIXED',
    { amount_minor: 1 },
    { amount_minor: AMOUNT, rate_bp: never(integer(1, 10_000)), tiers: never(TIERS) },
  ),
  ruleOf(
    'SIBLING',
    { tiers: TIERS.valid[0] },
    { amount_minor: never(AMOUNT), rate_bp: never(integer(1, 10_000)), tiers: TIERS },
  ),
  {
    dto: DiscountRuleUpdateDto,
    schema: discountRuleUpdateRequestSchema,
    body: {},
    fields: { ...RULE, amount_minor: AMOUNT, rate_bp: integer(1, 10_000), tiers: TIERS },
    optional: [],
  },
  {
    dto: FeeAssignmentCreateDto,
    schema: feeAssignmentCreateRequestSchema,
    body: { fee_plan_id: BRANCH_ID, starts_on: '2024-01-01' },
    fields: { fee_plan_id: ID, starts_on: DAY, ends_on: nullable(DAY) },
    optional: [],
  },
  {
    dto: FeeAssignmentUpdateDto,
    schema: feeAssignmentUpdateRequestSchema,
    body: {},
    fields: { starts_on: DAY, ends_on: nullable(DAY) },
    optional: [],
  },
);

const ADJUSTMENT = { description: NAME.valid[0], amount_minor: -100, reason: 'x' };
const TO_ISSUE = { id: BRANCH_ID, version: 1 };
CASES.push(
  {
    dto: InvoiceGenerateDto,
    schema: invoiceGenerateRequestSchema,
    body: { cycle_month: '2026-07' },
    fields: {
      cycle_month: {
        valid: ['2026-01', '2099-12'],
        invalid: ['2026-13', '2026-00', '2026-7', '1999-07', '2026-07-01', 202607, null],
      },
      branch_id: ID,
      refresh_drafts: { valid: [true, false], invalid: ['true', 1, null] },
    },
    optional: [],
  },
  {
    dto: InvoiceUpdateDto,
    schema: invoiceUpdateRequestSchema,
    body: { adjustments: [] },
    fields: {
      adjustments: {
        valid: [[], [ADJUSTMENT], [{ ...ADJUSTMENT, amount_minor: 100_000_000 }]],
        invalid: [
          [{ ...ADJUSTMENT, amount_minor: 0 }],
          [{ ...ADJUSTMENT, amount_minor: 1.5 }],
          [{ ...ADJUSTMENT, amount_minor: 100_000_001 }],
          [{ ...ADJUSTMENT, reason: ' ' }],
          [{ description: ADJUSTMENT.description, amount_minor: 1 }],
          [{ ...ADJUSTMENT, description: 'x' }],
          Array.from({ length: 21 }, () => ADJUSTMENT),
          [null],
          'x',
          null,
        ],
      },
    },
    optional: [],
  },
  {
    dto: InvoiceIssueBatchDto,
    schema: invoiceIssueBatchRequestSchema,
    body: { invoices: [TO_ISSUE] },
    fields: {
      invoices: {
        valid: [[TO_ISSUE]],
        invalid: [
          [],
          [TO_ISSUE, TO_ISSUE],
          [{ id: BRANCH_ID }],
          [{ ...TO_ISSUE, version: 0 }],
          [{ ...TO_ISSUE, id: 'x' }],
          [null],
          'x',
          null,
        ],
      },
    },
    optional: [],
  },
);

const PART = { invoice_id: BRANCH_ID, amount_minor: 1 };
const PARTS = {
  valid: [[PART]],
  invalid: [
    [],
    [PART, PART],
    [{ ...PART, amount_minor: 0 }],
    [{ ...PART, amount_minor: 1.5 }],
    [{ invoice_id: BRANCH_ID }],
    [null],
    'x',
    null,
  ],
};
const WHY = { valid: ['x', 'x'.repeat(500)], invalid: ['', ' ', 'x'.repeat(501), 1, null] };
CASES.push(
  {
    dto: PaymentCreateDto,
    schema: paymentCreateRequestSchema,
    body: {
      guardian_id: BRANCH_ID,
      amount_minor: 1,
      currency: 'EGP',
      method: 'CASH',
      received_at: '2026-06-01T10:00:00Z',
    },
    fields: {
      guardian_id: ID,
      amount_minor: AMOUNT,
      currency: { valid: ['EGP'], invalid: ['', 'EG', 'EGPP', 1, null] },
      method: {
        valid: ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'],
        invalid: ['cash', 'CARD', '', null],
      },
      received_at: {
        valid: ['2026-06-01T10:00:00Z', '2026-06-01T10:00:00.123+03:00'],
        invalid: ['2026-06-01', '2026-06-01T10:00:00', '2026-13-01T10:00:00Z', '', 1, null],
      },
      reference: { valid: ['x'], invalid: ['', ' ', 'x'.repeat(101), 1, null] },
      allocations: PARTS,
    },
    optional: [],
  },
  {
    dto: CreditApplyDto,
    schema: creditApplyRequestSchema,
    body: {},
    fields: { allocations: PARTS },
    optional: [],
  },
  {
    dto: CreditNoteCreateDto,
    schema: creditNoteCreateRequestSchema,
    body: { invoice_id: BRANCH_ID, amount_minor: 1, reason: 'x' },
    fields: { invoice_id: ID, amount_minor: AMOUNT, reason: WHY },
    optional: [],
  },
  {
    dto: PaymentReverseDto,
    schema: paymentReverseRequestSchema,
    body: { reason: 'x' },
    fields: { reason: WHY },
    optional: [],
  },
  {
    dto: CreditNoteRejectDto,
    schema: creditNoteRejectRequestSchema,
    body: { note: 'x' },
    fields: { note: WHY },
    optional: [],
  },
);

const pipe = createValidationPipe();
const accepts = (metatype, body) =>
  pipe.transform(body, { type: 'body', metatype }).then(
    () => true,
    () => false,
  );

for (const { dto, schema, body, fields, optional } of CASES)
  describe(dto.name, () => {
    test('has the schema’s fields', () => {
      assert.deepEqual(Object.keys(schema.shape).sort(), Object.keys(fields).sort());
    });
    test('accepts and refuses what the schema does', async () => {
      const bodies = [body];
      for (const [field, { valid, invalid }] of Object.entries(fields)) {
        for (const value of valid) {
          assert.ok(schema.safeParse({ ...body, [field]: value }).success, `${field}: ${value}`);
          bodies.push({ ...body, [field]: value });
        }
        // class-validator's IsOptional also lets null through; the schema does not.
        for (const value of invalid.filter((v) => v !== null || !optional.includes(field)))
          bodies.push({ ...body, [field]: value });
        const without = { ...body };
        delete without[field];
        bodies.push(without);
      }
      for (const candidate of bodies)
        assert.equal(
          await accepts(dto, candidate),
          schema.safeParse(candidate).success,
          JSON.stringify(candidate).slice(0, 120),
        );
    });
  });
