/**
 * Domain enums — the closed string enums the API and the database share.
 *
 * KF-S0-CONTRACT-001. Domain Model Part 8 names sixteen PostgreSQL enums, and
 * all sixteen are here. Part 8 names them and stops: it lists no members. The
 * members below come from the lifecycle state machines in Domain Model Part 2
 * and the exemplar DTOs in API Contract §3.2 — cited per enum, so every member
 * traces to a document line.
 *
 * ---------------------------------------------------------------------------
 * `MediaStatus` — Part 8 writes "Media Status", with a space, which is not a
 * valid identifier in TypeScript, Prisma or PostgreSQL. Corrected to
 * `MediaStatus` here and registered as DISC-018; the approved document is not
 * patched.
 * ---------------------------------------------------------------------------
 * Forward compatibility is a client obligation, not an enum property. API
 * Contract §3.1 requires clients to render a fallback for unknown enum values,
 * and §10 makes new members an additive, non-breaking change. So these unions
 * describe what the server may send TODAY; code that switches on one needs a
 * default branch regardless of how complete the list looks.
 */

/** Organization lifecycle. Domain Model §2.1 L; SAD §4.3. */
export const LIFECYCLE_STATUS = [
  'PROVISIONING',
  'ACTIVE',
  'PAST_DUE',
  'SUSPENDED',
  'PENDING_DELETION',
  'DELETED',
] as const;
export type LifecycleStatus = (typeof LIFECYCLE_STATUS)[number];

/** Child lifecycle. Domain Model §2.3 L — retention/purge per D8, BR-20. */
export const CHILD_STATUS = [
  'ADMITTED',
  'ENROLLED',
  'PAUSED',
  'WITHDRAWN',
  'ARCHIVED_RETENTION',
  'PURGED',
] as const;
export type ChildStatus = (typeof CHILD_STATUS)[number];

/** Invoice lifecycle. Domain Model §2.7 L; `ISSUED` confirmed by API §3.2. */
export const INVOICE_STATUS = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CREDIT_ADJUSTED',
  'CLOSED',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUS)[number];

/** API Contract §3.2 PaymentCreateRequest. */
export const PAYMENT_METHOD = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHOD)[number];

/**
 * Domain Model §2.5 A — the ActivityEntry aggregate's own type list.
 *
 * Seven members, including `MEDICATION_ADMIN`. API Contract §2.7 describes the
 * endpoint with six, omitting it; the two documents disagree and Part 8 points
 * at the Domain Model for enums, so the Domain Model's list ships (founder
 * decision, 2026-08-31). The §2.7 omission is registered as DISC-019.
 */
export const ACTIVITY_TYPE = [
  'MEAL',
  'NAP',
  'DIAPER',
  'MOOD',
  'LEARNING',
  'NOTE',
  'MEDICATION_ADMIN',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPE)[number];

/**
 * Domain Model §2.6 R — the two branches of the BR-14 severity workflow:
 * MINOR auto-notifies, SERIOUS requires manager approval and a logged phone
 * contact. BRD BR-14 calls severity "configurable", so a third level may be
 * added later; that is an additive change (§10) and needs no placeholder now.
 */
export const INCIDENT_SEVERITY = ['MINOR', 'SERIOUS'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITY)[number];

/** What happened. API Contract §2.9. */
export const INCIDENT_TYPE = [
  'FALL',
  'INJURY',
  'BITE',
  'ALLERGY',
  'ILLNESS',
  'BEHAVIOR',
  'OTHER',
] as const;
export type IncidentType = (typeof INCIDENT_TYPE)[number];

/** BR-14: whether a phone call reached the family. */
export const INCIDENT_CONTACT_OUTCOME = ['REACHED', 'MISSED'] as const;
export type IncidentContactOutcome = (typeof INCIDENT_CONTACT_OUTCOME)[number];

/** DISC-047: with one teacher, or with whoever answers for the office of the branch. */
export const CONVERSATION_KIND = ['TEACHER', 'OFFICE'] as const;
export type ConversationKind = (typeof CONVERSATION_KIND)[number];

/** Incident lifecycle. Domain Model §2.6 L. */
export const INCIDENT_STATUS = [
  'FILED',
  'UNDER_REVIEW',
  'APPROVED',
  'NOTIFIED',
  'ACKNOWLEDGED',
  'CLOSED',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUS)[number];

/** DailyReport lifecycle. Domain Model §2.5 L; BR-13 gate. */
export const REPORT_STATUS = [
  'EMPTY',
  'DRAFTING',
  'PENDING_REVIEW',
  'APPROVED',
  'PUBLISHED',
] as const;
export type ReportStatus = (typeof REPORT_STATUS)[number];

/**
 * Who wrote the text of a report (DISC-045). A draft is by a template or by AI; EDITED is
 * a text that a person changed since.
 */
export const REPORT_SOURCE = ['TEMPLATE', 'AI', 'EDITED'] as const;
export type ReportSource = (typeof REPORT_SOURCE)[number];

/** API Contract §3.2 AttendanceEventCreateRequest. */
export const ATTENDANCE_DIRECTION = ['CHECK_IN', 'CHECK_OUT'] as const;
export type AttendanceDirection = (typeof ATTENDANCE_DIRECTION)[number];

/** Staff employment lifecycle. Domain Model §2.8 L. */
export const EMPLOYMENT_STATUS = ['ONBOARDED', 'ACTIVE', 'SUSPENDED', 'TERMINATED'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUS)[number];

/**
 * Media pipeline lifecycle. Domain Model §2.10 L.
 * Part 8 spells this enum "Media Status" — see the header note and DISC-018.
 */
export const MEDIA_STATUS = ['UPLOADING', 'PROCESSING', 'READY', 'QUARANTINED', 'PURGED'] as const;
export type MediaStatus = (typeof MEDIA_STATUS)[number];

/**
 * Notification dispatch lifecycle. Domain Model §2.9 L:
 * `Pending→Sent→Delivered/Failed(→DLQ)`.
 *
 * `DLQ` is not included. The state machine writes it in parentheses after
 * Failed, and SAD §10 treats the dead-letter queue as a destination for failed
 * dispatch records rather than a status a record holds — a row is Failed and
 * then sits in the DLQ. Reading the parenthetical as a fifth member would put
 * infrastructure into a domain enum. Registered with DISC-017 as the one
 * judgement call in this file's member sets.
 */
export const NOTIFICATION_STATUS = ['PENDING', 'SENT', 'DELIVERED', 'FAILED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUS)[number];

// ---------------------------------------------------------------------------
// Statuses Domain Part 3 requires without listing them in Part 8 (DISC-029).
// ---------------------------------------------------------------------------

/** Branch lifecycle. Domain Part 3 row 2; `archive` is API Contract §2.3's only transition. */
export const BRANCH_STATUS = ['ACTIVE', 'ARCHIVED'] as const;
export type BranchStatus = (typeof BRANCH_STATUS)[number];

/** Classroom lifecycle. Domain Model §2.1 L: Draft→Active→Archived. */
export const CLASSROOM_STATUS = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type ClassroomStatus = (typeof CLASSROOM_STATUS)[number];

/** Domain Part 3 row 5: "unique(tenant_id) where active". Past-due lives on the organization. */
export const SUBSCRIPTION_STATUS = ['ACTIVE', 'ENDED'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUS)[number];

/** User lifecycle. Domain Model §2.2 L. */
export const USER_STATUS = ['INVITED', 'ACTIVE', 'LOCKED', 'DEACTIVATED'] as const;
export type UserStatus = (typeof USER_STATUS)[number];

/** Domain Part 3 row 10. TOTP is the only method RBAC §1.1 designs. */
export const MFA_TYPE = ['TOTP'] as const;
export type MfaType = (typeof MFA_TYPE)[number];

// ---------------------------------------------------------------------------
// Categories the child record needs and no document lists (DISC-032).
// ---------------------------------------------------------------------------

/** How a guardian is related to a child. */
export const GUARDIAN_RELATIONSHIP = [
  'MOTHER',
  'FATHER',
  'GRANDPARENT',
  'SIBLING',
  'RELATIVE',
  'LEGAL_GUARDIAN',
  'OTHER',
] as const;
export type GuardianRelationship = (typeof GUARDIAN_RELATIONSHIP)[number];

/** What a medical record is about. BR-05 names allergies and conditions. */
export const MEDICAL_RECORD_CATEGORY = ['ALLERGY', 'CONDITION', 'DIET', 'OTHER'] as const;
export type MedicalRecordCategory = (typeof MEDICAL_RECORD_CATEGORY)[number];

/**
 * Domain Part 3 row 20; approval is API Contract §2.8. There is no EXPIRED: the window
 * on the row says so, and a stored copy could disagree with it.
 */
export const MEDICATION_AUTHORIZATION_STATUS = ['PENDING', 'APPROVED', 'REVOKED'] as const;
export type MedicationAuthorizationStatus = (typeof MEDICATION_AUTHORIZATION_STATUS)[number];

/** Papers a nursery keeps about a child. Domain Part 3 row 23. */
export const CHILD_DOCUMENT_TYPE = [
  'BIRTH_CERTIFICATE',
  'VACCINATION_RECORD',
  'IDENTITY',
  'MEDICAL_REPORT',
  'CONTRACT',
  'OTHER',
] as const;
export type ChildDocumentType = (typeof CHILD_DOCUMENT_TYPE)[number];

// ---------------------------------------------------------------------------
// Settled on 2026-12-28 (DISC-017), and what attendance needs besides (DISC-038).
// ---------------------------------------------------------------------------

/**
 * What became of an attendance event (API Contract §5; Domain Part 3 row 25). The first
 * three are stored. REJECTED is only ever an answer to the device: an event for a child
 * it may not touch leaves no row, and what a manager refused is an amendment.
 */
export const SYNC_STATUS = ['APPLIED', 'DUPLICATE', 'PENDING_REVIEW', 'REJECTED'] as const;
export type SyncStatus = (typeof SYNC_STATUS)[number];

/** `notifications.channel` (Domain Part 3 row 47): SAD §10 names three, SAD §2 in-app. */
export const NOTIFICATION_CHANNEL = ['IN_APP', 'PUSH', 'EMAIL', 'SMS'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNEL)[number];

/**
 * What a notification is about (DISC-041). Nobody can switch SAFETY off (API Contract
 * §2.12).
 */
export const NOTIFICATION_CATEGORY = [
  'SAFETY',
  'ATTENDANCE',
  'REPORTS',
  'INCIDENTS',
  'MESSAGES',
  'ANNOUNCEMENTS',
  'BILLING',
  'SECURITY',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORY)[number];

/** Domain Model §2.4 L. Whether a day needs review is a flag beside it. */
export const ATTENDANCE_DAY_STATUS = ['OPEN', 'CLOSED'] as const;
export type AttendanceDayStatus = (typeof ATTENDANCE_DAY_STATUS)[number];

/**
 * BR-12: a missing entry, a wrong one, one that never happened. REVIEW is a manager's
 * decision on an event that waited (API Contract §5.3).
 */
export const ATTENDANCE_AMENDMENT_KIND = ['ADD', 'CORRECT', 'VOID', 'REVIEW'] as const;
export type AttendanceAmendmentKind = (typeof ATTENDANCE_AMENDMENT_KIND)[number];

export const ATTENDANCE_AMENDMENT_STATUS = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type AttendanceAmendmentStatus = (typeof ATTENDANCE_AMENDMENT_STATUS)[number];

/**
 * Domain Model §1.4 value objects: `ConsentSet {photo_internal, photo_group,
 * data_processing}`. That is the member set, upper-cased to match every other
 * enum here — BR-19 explains why the two photo facets are separate (a group
 * photo needs per-child consent from every child in it, which is not the same
 * decision as consenting to your own child's photo).
 */
export const CONSENT_TYPE = ['PHOTO_INTERNAL', 'PHOTO_GROUP', 'DATA_PROCESSING'] as const;
export type ConsentType = (typeof CONSENT_TYPE)[number];

/**
 * Subscription plan codes. BRD D2 fixes "exactly three plans"; the three codes
 * were named by the founder on 2026-09-06, closing that third of DISC-017.
 *
 * The codes are capacity tiers, which is what D2 makes them — pricing is
 * capacity-based. Prices and per-plan limits remain open (F1, DISC-006) and the
 * tier-1 seed carries them as `TODO-F1`; a plan row exists and its commercial
 * terms do not, which is the correct shape while F1 is unanswered.
 */
export const PLAN_CODE = ['SMALL', 'MEDIUM', 'LARGE'] as const;
export type PlanCode = (typeof PLAN_CODE)[number];

/** What a component of a fee plan is for (§2.11). */
export const FEE_COMPONENT_TYPE = [
  'TUITION',
  'REGISTRATION',
  'MEALS',
  'TRANSPORT',
  'ACTIVITIES',
  'OTHER',
] as const;
export type FeeComponentType = (typeof FEE_COMPONENT_TYPE)[number];

/** How often a component is billed. */
export const FEE_PERIOD = ['MONTHLY', 'YEARLY', 'ONCE'] as const;
export type FeePeriod = (typeof FEE_PERIOD)[number];

/** BR-07. */
export const DISCOUNT_RULE_TYPE = ['SIBLING', 'PERCENTAGE', 'FIXED'] as const;
export type DiscountRuleType = (typeof DISCOUNT_RULE_TYPE)[number];

/** `PENALTY` is the late fee of another invoice (BR-10). */
export const INVOICE_KIND = ['CYCLE', 'PENALTY'] as const;
export type InvoiceKind = (typeof INVOICE_KIND)[number];

export const INVOICE_LINE_TYPE = [
  ...FEE_COMPONENT_TYPE,
  'DISCOUNT',
  'ADJUSTMENT',
  'PENALTY',
] as const;
export type InvoiceLineType = (typeof INVOICE_LINE_TYPE)[number];

export const INVOICE_RUN_STATUS = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED'] as const;
export type InvoiceRunStatus = (typeof INVOICE_RUN_STATUS)[number];

export const CREDIT_NOTE_STATUS = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type CreditNoteStatus = (typeof CREDIT_NOTE_STATUS)[number];

/** BR-10. */
export const LATE_FEE_TYPE = ['FLAT', 'PERCENTAGE'] as const;
export type LateFeeType = (typeof LATE_FEE_TYPE)[number];

/** What to look at before an invoice is issued. */
export const INVOICE_FLAG = ['prorated', 'unusual_amount', 'zero_total'] as const;
export type InvoiceFlag = (typeof INVOICE_FLAG)[number];

/** Age of an open balance, in days since the due date. */
export const OVERDUE_BUCKET = [
  'not_due',
  'days_1_30',
  'days_31_60',
  'days_61_90',
  'days_over_90',
] as const;
export type OverdueBucket = (typeof OVERDUE_BUCKET)[number];

// ---------------------------------------------------------------------------

/**
 * Every Part 8 enum by its Part 8 name, for the parity test KF-S0-API-003 runs
 * against the PostgreSQL enums it creates.
 */
export const ENUMS = Object.freeze({
  LifecycleStatus: LIFECYCLE_STATUS,
  ChildStatus: CHILD_STATUS,
  InvoiceStatus: INVOICE_STATUS,
  PaymentMethod: PAYMENT_METHOD,
  FeeComponentType: FEE_COMPONENT_TYPE,
  FeePeriod: FEE_PERIOD,
  DiscountRuleType: DISCOUNT_RULE_TYPE,
  InvoiceKind: INVOICE_KIND,
  InvoiceLineType: INVOICE_LINE_TYPE,
  InvoiceRunStatus: INVOICE_RUN_STATUS,
  CreditNoteStatus: CREDIT_NOTE_STATUS,
  LateFeeType: LATE_FEE_TYPE,
  ActivityType: ACTIVITY_TYPE,
  IncidentSeverity: INCIDENT_SEVERITY,
  IncidentStatus: INCIDENT_STATUS,
  IncidentType: INCIDENT_TYPE,
  IncidentContactOutcome: INCIDENT_CONTACT_OUTCOME,
  ConversationKind: CONVERSATION_KIND,
  ReportStatus: REPORT_STATUS,
  ReportSource: REPORT_SOURCE,
  AttendanceDirection: ATTENDANCE_DIRECTION,
  SyncStatus: SYNC_STATUS,
  NotificationChannel: NOTIFICATION_CHANNEL,
  NotificationStatus: NOTIFICATION_STATUS,
  ConsentType: CONSENT_TYPE,
  EmploymentStatus: EMPLOYMENT_STATUS,
  MediaStatus: MEDIA_STATUS,
  PlanCode: PLAN_CODE,
  BranchStatus: BRANCH_STATUS,
  ClassroomStatus: CLASSROOM_STATUS,
  SubscriptionStatus: SUBSCRIPTION_STATUS,
  UserStatus: USER_STATUS,
  MfaType: MFA_TYPE,
  GuardianRelationship: GUARDIAN_RELATIONSHIP,
  MedicalRecordCategory: MEDICAL_RECORD_CATEGORY,
  MedicationAuthorizationStatus: MEDICATION_AUTHORIZATION_STATUS,
  ChildDocumentType: CHILD_DOCUMENT_TYPE,
  AttendanceDayStatus: ATTENDANCE_DAY_STATUS,
  AttendanceAmendmentKind: ATTENDANCE_AMENDMENT_KIND,
  AttendanceAmendmentStatus: ATTENDANCE_AMENDMENT_STATUS,
  NotificationCategory: NOTIFICATION_CATEGORY,
}) satisfies Record<string, readonly string[]>;
