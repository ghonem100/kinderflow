/** Rows to the bodies `@kf/contracts` describes. */
import type { components } from '@kf/contracts';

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
