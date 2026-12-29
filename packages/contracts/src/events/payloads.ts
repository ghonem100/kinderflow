/**
 * What each event carries, for the events that something emits already. Version 1 of
 * every one. Ids and states only: a consumer reads the rest under its own tenant
 * context, and personal data does not spread into queues and logs.
 */
import type { ActivityType, ConsentType, IncidentSeverity, PlanCode } from '../enums.js';
import type { ExportKind } from '../schemas/analytics.js';

type AttendanceRecorded = {
  readonly child_id: string;
  readonly branch_id: string;
  /** The entry that counts: an event, or the amendment in its place. */
  readonly entry_id: string;
  readonly occurred_at: string;
};

type AboutReport = {
  readonly child_id: string;
  readonly branch_id: string;
  readonly report_id: string;
  /** An ISO date at the branch. */
  readonly date: string;
};

type AboutIncident = {
  readonly child_id: string;
  readonly branch_id: string;
  readonly incident_id: string;
  readonly severity: IncidentSeverity;
};

type AboutInvoice = {
  readonly invoice_id: string;
  readonly child_id: string;
  readonly branch_id: string;
};

export interface DomainEventPayloads {
  readonly TenantProvisioned: { readonly plan: PlanCode };
  /** ISO times. */
  readonly TenantSuspended: { readonly parents_read_until: string | null };
  readonly TenantDeletionRequested: { readonly purge_after: string };
  /** Platform staff may read the nursery until then (BR-17). Why is in the grant. */
  /** `KF-S7-PLAT-005`. Everything the nursery has is in a file. */
  readonly TenantExportCompleted: { readonly export_id: string };
  readonly BreakGlassAccessed: { readonly grant_id: string; readonly expires_at: string };
  readonly ChildEnrolled: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly classroom_id: string;
  };
  readonly ChildWithdrawn: {
    readonly child_id: string;
    readonly branch_id: string;
    /** ISO dates. */
    readonly withdrawn_on: string;
    readonly retention_until: string;
  };
  readonly GuardianLinked: {
    readonly child_id: string;
    readonly guardian_id: string;
    readonly is_primary: boolean;
  };
  readonly PickupListChanged: {
    readonly child_id: string;
    readonly pickup_id: string;
    readonly change: 'added' | 'changed' | 'approved' | 'removed';
  };
  readonly ConsentChanged: {
    readonly child_id: string;
    readonly consent_type: ConsentType;
    readonly granted: boolean;
  };
  readonly MedicalRecordUpdated: {
    readonly child_id: string;
    readonly medical_record_id: string;
    readonly is_alert: boolean;
  };
  /** `occurred_at`, here and below, is an ISO time. */
  readonly ChildCheckedIn: AttendanceRecorded;
  readonly ChildCheckedOut: AttendanceRecorded;
  readonly LatePickupFlagged: AttendanceRecorded & { readonly late_by_minutes: number };
  /** SEC-SAFE-001. `offline`: found later, when the device sent it. */
  readonly UnauthorizedPickupAttempted: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly client_event_id: string;
    readonly occurred_at: string;
    readonly pickup_person_id: string | null;
    readonly offline: boolean;
    /** The child stayed. False: the child may have left with this person. */
    readonly blocked: boolean;
  };
  readonly AttendanceAmended: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly attendance_day_id: string;
    readonly amendment_id: string;
  };
  readonly AttendanceDayClosed: {
    readonly branch_id: string;
    /** An ISO date at the branch. */
    readonly date: string;
    readonly closed_count: number;
    readonly needs_review_count: number;
  };
  readonly ActivityLogged: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly classroom_id: string;
    readonly activity_id: string;
    readonly activity_type: ActivityType;
    readonly occurred_at: string;
  };
  readonly MedicationAdministered: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly authorization_id: string;
    readonly administration_id: string;
    readonly occurred_at: string;
  };
  readonly ReportApproved: AboutReport;
  readonly ReportPublished: AboutReport;
  /** `KF-S7-ANLY-005`. The file is there. */
  readonly DataExported: {
    readonly export_id: string;
    readonly kind: ExportKind | 'audit_log';
    readonly requested_by: string;
  };
  readonly IncidentFiled: AboutIncident;
  /** The family is told of it. */
  readonly IncidentApproved: AboutIncident;
  readonly IncidentAcknowledged: AboutIncident & { readonly guardian_id: string };
  /** When the message arrives, which can be later than it was written (BR-18). */
  readonly MessageSent: {
    readonly child_id: string;
    readonly branch_id: string;
    readonly conversation_id: string;
    readonly message_id: string;
  };
  readonly AnnouncementPublished: {
    readonly announcement_id: string;
    /** Null for the whole nursery. */
    readonly branch_id: string | null;
    readonly classroom_id: string | null;
  };
  readonly MediaUploaded: { readonly media_id: string };
  readonly MediaQuarantined: { readonly media_id: string };
  readonly StorageQuotaWarning: { readonly used_bytes: number; readonly limit_bytes: number };
  readonly FeePlanChanged: {
    readonly fee_plan_id: string;
    readonly change: 'created' | 'changed' | 'archived';
  };
  readonly InvoiceIssued: AboutInvoice;
  /** The day after the due date, and again after the reminder days of the nursery. */
  readonly InvoiceOverdue: AboutInvoice & {
    readonly days_overdue: number;
    readonly is_reminder: boolean;
  };
  /** Not for a counter-entry: nobody is thanked for a payment that was taken back. */
  readonly PaymentRecorded: { readonly payment_id: string; readonly guardian_id: string };
  /** A credit note that an owner approved. */
  readonly CreditIssued: AboutInvoice & { readonly credit_note_id: string };
}

/** The events that are emitted today. */
export type EmittedEventName = keyof DomainEventPayloads;
