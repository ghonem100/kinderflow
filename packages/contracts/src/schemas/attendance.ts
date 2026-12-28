/** §2.6 and §5 request schemas. Each mirrors its YAML component. */
import { z } from 'zod';

import { ATTENDANCE_DIRECTION } from '../enums.js';
import { uuidSchema } from './common.js';

const time = z.iso.datetime({ offset: true });
const reason = z.string().min(1).max(500);
const presentedPerson = z.string().max(200).nullable().optional();

const attendanceEvent = z.object({
  client_event_id: uuidSchema,
  child_id: uuidSchema,
  direction: z.enum(ATTENDANCE_DIRECTION),
  device_recorded_at: time,
  pickup_person_id: uuidSchema.nullable().optional(),
  presented_person: presentedPerson,
  blocked_at_gate: z.boolean().optional(),
  acknowledged_alert_ids: z.array(uuidSchema).max(50).optional(),
  note: z.string().max(500).nullable().optional(),
});

export const attendanceEventCreateRequestSchema = attendanceEvent.extend({
  device_id: uuidSchema.nullable().optional(),
});
export type AttendanceEventCreateRequestInput = z.infer<typeof attendanceEventCreateRequestSchema>;

export const attendanceSyncEventSchema = attendanceEvent.extend({
  recorded_by: uuidSchema.optional(),
});
export type AttendanceSyncEventInput = z.infer<typeof attendanceSyncEventSchema>;

/**
 * The envelope. The events are checked one by one with `attendanceSyncEventSchema`, so
 * that a malformed one does not hold up the rest.
 */
export const attendanceSyncRequestSchema = z.object({
  device_id: uuidSchema,
  device_time: time,
  events: z
    .array(z.looseObject({ client_event_id: uuidSchema }))
    .min(1)
    .max(200),
});
export type AttendanceSyncRequestInput = z.infer<typeof attendanceSyncRequestSchema>;

const values = {
  direction: z.enum(ATTENDANCE_DIRECTION).optional(),
  occurred_at: time.optional(),
  pickup_person_id: uuidSchema.nullable().optional(),
  presented_person: presentedPerson,
};
export const attendanceAmendmentCreateRequestSchema = z.object({
  kind: z.enum(['ADD', 'CORRECT', 'VOID']),
  entry_id: uuidSchema.optional(),
  ...values,
  reason,
});
export type AttendanceAmendmentCreateRequestInput = z.infer<
  typeof attendanceAmendmentCreateRequestSchema
>;

export const attendanceReviewRequestSchema = z.object({
  decision: z.enum(['accept', 'amend', 'reject']),
  ...values,
  reason,
});
export type AttendanceReviewRequestInput = z.infer<typeof attendanceReviewRequestSchema>;

export const attendanceRejectRequestSchema = z.object({ reason });
export type AttendanceRejectRequestInput = z.infer<typeof attendanceRejectRequestSchema>;
