/** Rows to the bodies `@kf/contracts` describes. */
import type { components } from '@kf/contracts';

import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { NamedAmendment } from '../application/amendments.service.ts';
import type { AmendmentRead, DayDetail, DayRead, EventRead } from '../application/days.service.ts';
import type { EntryRow } from '../application/entries.ts';
import { stateOf } from '../domain/day.ts';
import type { Presence } from '../application/presence.service.ts';
import type { SyncOutcome } from '../application/sync.service.ts';
import type { SyncState } from '../application/sync-state.service.ts';
import { inTheWay } from '../application/entries.ts';
import { fromTimeColumn } from '../../../shared-kernel/time/calendar.ts';
import type { Receipt } from '../application/gate.service.ts';

type Schemas = components['schemas'];

const nameOf = (row: { nameAr: string; nameEn: string }) => ({ ar: row.nameAr, en: row.nameEn });
const person = (id: string | null, name: string | null): Schemas['AttendancePerson'] | null =>
  name === null ? null : { id, full_name: name };

export const receiptView = ({
  child,
  event,
  personName,
}: Receipt): Schemas['AttendanceReceipt'] => ({
  id: event.id,
  client_event_id: event.clientEventId,
  attendance_day_id: event.attendanceDayId,
  child: { id: child.id, name: nameOf(child) },
  direction: event.direction,
  occurred_at: event.occurredAt.toISOString(),
  pickup_person: person(event.pickupPersonId, personName),
  is_late_pickup: event.lateByMinutes !== null,
  late_by_minutes: event.lateByMinutes,
  alerts:
    event.direction === 'CHECK_IN'
      ? child.medicalRecords.map(({ id, category, summary }) => ({
          id,
          category,
          summary,
          acknowledged: event.acknowledgedAlertIds.includes(id),
        }))
      : [],
});

const entryView = (entry: EntryRow, showsPeople: boolean): Schemas['AttendanceEntry'] => ({
  id: entry.id,
  direction: entry.direction,
  occurred_at: entry.occurredAt.toISOString(),
  pickup_person: showsPeople ? person(entry.pickupPersonId, entry.personName) : null,
  late_by_minutes: entry.lateByMinutes,
  is_amended: entry.amendmentId !== null,
});

export const dayView = ({ day, entries, showsPeople }: DayRead): Schemas['AttendanceDay'] => ({
  id: day.id,
  child: { id: day.child.id, name: nameOf(day.child) },
  branch_id: day.branchId,
  classroom_id: day.classroomId,
  date: isoDay(day.date),
  status: day.status,
  needs_review: day.needsReview,
  state: stateOf(entries),
  entries: entries.map((entry) => entryView(entry, showsPeople)),
});

type Names = ReadonlyMap<string, string>;
type Collected = {
  readonly pickupPersonId: string | null;
  readonly presentedPerson: string | null;
  readonly pickup: { readonly fullName: string } | null;
};
const collector = (row: Collected) =>
  person(row.pickupPersonId, row.pickup?.fullName ?? row.presentedPerson);
const staff = (id: string, names: Names): Schemas['AttendanceStaff'] => ({
  id,
  display_name: names.get(id) ?? '',
});

export const eventView = (event: EventRead, names: Names): Schemas['AttendanceEventRecord'] => ({
  id: event.id,
  client_event_id: event.clientEventId,
  direction: event.direction,
  occurred_at: event.occurredAt.toISOString(),
  device_recorded_at: event.deviceRecordedAt.toISOString(),
  device_id: event.deviceId,
  sync_status: event.syncStatus,
  review_code: event.reviewCode,
  duplicate_of: event.duplicateOf,
  pickup_person: collector(event),
  blocked_at_gate: event.blockedAtGate,
  late_by_minutes: event.lateByMinutes,
  note: event.note,
  recorded_by: staff(event.recordedBy, names),
  submitted_by: event.submittedBy === null ? null : staff(event.submittedBy, names),
  is_decided: event.isDecided,
  created_at: event.createdAt.toISOString(),
});

const amendment = (row: AmendmentRead, names: Names): Schemas['AttendanceAmendment'] => ({
  id: row.id,
  attendance_day_id: row.attendanceDayId,
  kind: row.kind,
  entry_id: row.replacesId ?? row.eventId,
  direction: row.direction,
  occurred_at: row.occurredAt?.toISOString() ?? null,
  pickup_person: collector(row),
  reason: row.reason,
  status: row.status,
  requested_by: staff(row.requestedBy, names),
  decided_by: row.decidedBy === null ? null : staff(row.decidedBy, names),
  decided_at: row.decidedAt?.toISOString() ?? null,
  decision_note: row.decisionNote,
  created_at: row.createdAt.toISOString(),
});
export const amendmentView = ({ row, names }: NamedAmendment) => amendment(row, names);

/** An accountant sees that there was an event, not who came for the child. */
export const dayDetailView = (detail: DayDetail): Schemas['AttendanceDayDetail'] => {
  const shown = <T extends { pickup_person: unknown }>(view: T): T =>
    detail.showsPeople ? view : { ...view, pickup_person: null };
  return {
    day: dayView(detail),
    events: detail.events.map((event) => shown(eventView(event, detail.names))),
    amendments: detail.amendments.map((row) => shown(amendment(row, detail.names))),
  };
};

export const presenceView = (presence: Presence): Schemas['BranchPresence'] => ({
  branch_id: presence.branchId,
  generated_at: presence.at.toISOString(),
  children_present: presence.rooms.reduce((sum, { present }) => sum + present.length, 0),
  late_pickups_today: presence.latePickups,
  classrooms: presence.rooms.map(({ classroom, enrolled, staff: assigned, present }) => ({
    classroom_id: classroom?.id ?? null,
    name: classroom && nameOf(classroom),
    children_enrolled: enrolled,
    children_present: present.length,
    staff_assigned: assigned,
    children_per_staff: assigned === 0 ? null : Math.round((present.length / assigned) * 100) / 100,
    children: present.map(({ child, since }) => ({
      id: child.id,
      name: nameOf(child),
      photo_thumb_url: child.photoThumbUrl,
      since: since.toISOString(),
    })),
  })),
});

export const outcomeView = (outcome: SyncOutcome): Schemas['AttendanceSyncResult'] => ({
  client_event_id: outcome.clientEventId,
  result: outcome.result,
  ...(outcome.eventId !== undefined && { server_event_id: outcome.eventId }),
  ...(outcome.code !== undefined && { code: outcome.code }),
  ...(outcome.firstResult !== undefined && { first_result: outcome.firstResult }),
});

export const syncStateView = (state: SyncState): Schemas['SyncState'] => ({
  sync_token: state.token,
  full: state.isFull,
  generated_at: state.at.toISOString(),
  pickup_stale_after_minutes: state.staleAfterMinutes,
  branch: {
    id: state.branch.id,
    name: nameOf(state.branch),
    timezone: state.branch.timezone,
    closing_time: fromTimeColumn(state.branch.closingTime),
    late_pickup_grace_minutes: state.branch.latePickupGraceMinutes,
    phone: state.branch.phone,
  },
  classrooms: state.classrooms.map((room) => ({ id: room.id, name: nameOf(room) })),
  children: state.children.map(({ child, pickups, today }) => ({
    id: child.id,
    name: nameOf(child),
    classroom_id: child.classroomId,
    alerts: child.medicalRecords.map(({ id, category, summary }) => ({ id, category, summary })),
    photo_media_id: child.photoMediaId,
    photo_thumb_url: child.photoThumbUrl,
    today: { state: today.state, last_event: inTheWay(today.last) ?? null },
    pickups: pickups.map((row) => ({
      id: row.id,
      full_name: row.fullName,
      relationship: row.relationship,
      national_id_masked: row.nationalIdMasked,
      identity_descriptor: row.identityDescriptor,
      photo_media_id: row.photoMediaId,
      photo_thumb_url: row.photoThumbUrl,
      status: row.status,
      valid_until: row.validUntil && isoDay(row.validUntil),
    })),
  })),
  removed_child_ids: [...state.gone],
});
