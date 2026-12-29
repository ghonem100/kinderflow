/** §2.7 and §2.8 request schemas, and what each type of activity holds. */
import { z } from 'zod';

import type { ActivityType } from '../enums.js';
import { uuidSchema } from './common.js';

const time = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().min(1).max(max);

export const MEALS = ['BREAKFAST', 'LUNCH', 'SNACK'] as const;
export const AMOUNTS_EATEN = ['ALL', 'MOST', 'SOME', 'NONE'] as const;
export const DIAPER_KINDS = ['WET', 'SOILED', 'BOTH', 'DRY'] as const;
export const MOODS = ['HAPPY', 'CALM', 'TIRED', 'UPSET', 'UNWELL'] as const;
export const LEARNING_AREAS = [
  'ART',
  'LANGUAGE',
  'MATH',
  'MOVEMENT',
  'MUSIC',
  'OUTDOOR',
  'PLAY',
] as const;

/**
 * By type, then by version (KF-S4-ACT-002). To change a payload, add a version and raise
 * the current one. Never edit a version that has shipped: entries written with it are
 * read with it for as long as they are kept.
 */
export const ACTIVITY_PAYLOADS = {
  MEAL: {
    1: z.strictObject({
      meal: z.enum(MEALS),
      amount_eaten: z.enum(AMOUNTS_EATEN),
      items: text(200).optional(),
    }),
  },
  NAP: {
    1: z
      .strictObject({ started_at: time, ended_at: time })
      .refine(({ started_at, ended_at }) => Date.parse(ended_at) >= Date.parse(started_at), {
        path: ['ended_at'],
        message: 'must not be before started_at',
      }),
  },
  DIAPER: { 1: z.strictObject({ kind: z.enum(DIAPER_KINDS) }) },
  MOOD: { 1: z.strictObject({ mood: z.enum(MOODS) }) },
  LEARNING: { 1: z.strictObject({ area: z.enum(LEARNING_AREAS), text: text(500).optional() }) },
  NOTE: { 1: z.strictObject({ text: text(500) }) },
  /** Written by the server only. */
  MEDICATION_ADMIN: {
    1: z.strictObject({
      administration_id: uuidSchema,
      medication_name: z.string(),
      dose: z.string(),
      route: z.string(),
    }),
  },
} satisfies Record<ActivityType, Record<number, z.ZodType>>;

/** What a new entry is written with. */
export const ACTIVITY_PAYLOAD_VERSION = {
  MEAL: 1,
  NAP: 1,
  DIAPER: 1,
  MOOD: 1,
  LEARNING: 1,
  NOTE: 1,
  MEDICATION_ADMIN: 1,
} as const satisfies { [T in ActivityType]: keyof (typeof ACTIVITY_PAYLOADS)[T] };

/** The payload of the current version. */
export type ActivityPayload<T extends ActivityType = ActivityType> = {
  [K in T]: z.infer<(typeof ACTIVITY_PAYLOADS)[K][(typeof ACTIVITY_PAYLOAD_VERSION)[K]]>;
}[T];

/** Null for a version that this code does not know. */
export function activityPayloadSchema(type: ActivityType, version: number): z.ZodType | null {
  const versions: Readonly<Record<number, z.ZodType>> = ACTIVITY_PAYLOADS[type];
  return Object.hasOwn(versions, version) ? versions[version]! : null;
}

/** What a teacher logs. A dose has an endpoint of its own. */
export const LOGGED_ACTIVITY_TYPES = [
  'MEAL',
  'NAP',
  'DIAPER',
  'MOOD',
  'LEARNING',
  'NOTE',
] as const satisfies readonly ActivityType[];
export type LoggedActivityType = (typeof LOGGED_ACTIVITY_TYPES)[number];

const activity = {
  type: z.enum(LOGGED_ACTIVITY_TYPES),
  payload: z.record(z.string(), z.unknown()),
  payload_version: z.literal(1).optional(),
  device_recorded_at: time,
  occurred_at: time.optional(),
};

/** Reports what is wrong inside the payload at its own path. */
function checkPayload(
  value: { type: LoggedActivityType; payload: unknown; payload_version?: number | undefined },
  ctx: z.RefinementCtx,
): void {
  const version = value.payload_version ?? ACTIVITY_PAYLOAD_VERSION[value.type];
  const result = activityPayloadSchema(value.type, version)?.safeParse(value.payload);
  for (const issue of result?.error?.issues ?? [])
    ctx.addIssue({
      code: 'custom',
      message: issue.message,
      path: ['payload', ...issue.path],
    });
}

export const activityEntryCreateRequestSchema = z
  .object({ client_event_id: uuidSchema, child_id: uuidSchema, ...activity })
  .superRefine(checkPayload);
export type ActivityEntryCreateRequestInput = z.infer<typeof activityEntryCreateRequestSchema>;

export const activitySyncEventSchema = z
  .object({
    client_event_id: uuidSchema,
    child_id: uuidSchema,
    ...activity,
    recorded_by: uuidSchema.optional(),
  })
  .superRefine(checkPayload);
export type ActivitySyncEventInput = z.infer<typeof activitySyncEventSchema>;

/**
 * The envelope. The events are checked one by one with `activitySyncEventSchema`, so that
 * a malformed one does not hold up the rest.
 */
export const activitySyncRequestSchema = z.object({
  device_id: uuidSchema,
  device_time: time,
  events: z
    .array(z.looseObject({ client_event_id: uuidSchema }))
    .min(1)
    .max(200),
});
export type ActivitySyncRequestInput = z.infer<typeof activitySyncRequestSchema>;

export const activityBatchRequestSchema = z
  .object({
    ...activity,
    items: z
      .array(z.object({ client_event_id: uuidSchema, child_id: uuidSchema }))
      .min(1)
      .max(60),
  })
  .superRefine(checkPayload);
export type ActivityBatchRequestInput = z.infer<typeof activityBatchRequestSchema>;

/** The payload is checked against the type of the stored entry. */
export const activityEntryUpdateRequestSchema = z.object({
  payload: z.record(z.string(), z.unknown()).optional(),
  occurred_at: time.optional(),
});
export type ActivityEntryUpdateRequestInput = z.infer<typeof activityEntryUpdateRequestSchema>;

const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const day = z.iso.date();
const reason = z.string().min(1).max(500);

export const medicationAuthorizationCreateRequestSchema = z.object({
  medication_name: z.string().min(1).max(200),
  dose: z.string().min(1).max(200),
  route: z.string().min(1).max(100),
  window_start: clock,
  window_end: clock,
  valid_from: day,
  valid_until: day,
  instructions: z.string().max(500).nullable().optional(),
  signature: z.object({
    signed_name: z.string().min(1).max(200),
    guardian_id: uuidSchema.optional(),
  }),
});
export type MedicationAuthorizationCreateRequestInput = z.infer<
  typeof medicationAuthorizationCreateRequestSchema
>;

export const medicationAuthorizationRevokeRequestSchema = z.object({ reason });
export type MedicationAuthorizationRevokeRequestInput = z.infer<
  typeof medicationAuthorizationRevokeRequestSchema
>;

export const medicationAdministrationCreateRequestSchema = z.object({
  client_event_id: uuidSchema,
  authorization_id: uuidSchema,
  note: z.string().max(500).nullable().optional(),
});
export type MedicationAdministrationCreateRequestInput = z.infer<
  typeof medicationAdministrationCreateRequestSchema
>;

const reportText = z.string().min(1).max(4000).nullable();
export const dailyReportUpdateRequestSchema = z.object({
  content: z
    .object({ ar: reportText, en: reportText })
    .refine(({ ar, en }) => ar !== null || en !== null, 'must not be null in both languages'),
});
export type DailyReportUpdateRequestInput = z.infer<typeof dailyReportUpdateRequestSchema>;

export const dailyReportRejectRequestSchema = z.object({ note: reason });
export type DailyReportRejectRequestInput = z.infer<typeof dailyReportRejectRequestSchema>;
