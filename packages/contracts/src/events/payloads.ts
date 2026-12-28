/**
 * What each event carries, for the events that something emits already. Version 1 of
 * every one. Ids and states only: a consumer reads the rest under its own tenant
 * context, and personal data does not spread into queues and logs.
 */
import type { ConsentType, PlanCode } from '../enums.js';

export interface DomainEventPayloads {
  readonly TenantProvisioned: { readonly plan: PlanCode };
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
  readonly MediaUploaded: { readonly media_id: string };
  readonly MediaQuarantined: { readonly media_id: string };
  readonly StorageQuotaWarning: { readonly used_bytes: number; readonly limit_bytes: number };
}

/** The events that are emitted today. */
export type EmittedEventName = keyof DomainEventPayloads;
