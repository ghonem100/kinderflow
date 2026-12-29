/** §2.12 request schemas. */
import { z } from 'zod';

import { uuidSchema } from './common.js';

export const notificationMarkReadRequestSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(100),
});
export type NotificationMarkReadRequestInput = z.infer<typeof notificationMarkReadRequestSchema>;

/** The enums join `ENUMS` with the tables that store them. */
const category = z.enum([
  'SAFETY',
  'ATTENDANCE',
  'REPORTS',
  'INCIDENTS',
  'MESSAGES',
  'ANNOUNCEMENTS',
]);
const channel = z.enum(['IN_APP', 'PUSH', 'EMAIL', 'SMS']);

export const notificationPreferencesUpdateRequestSchema = z.object({
  preferences: z
    .array(z.object({ category, channel, enabled: z.boolean() }))
    .min(1)
    .max(50),
});
export type NotificationPreferencesUpdateRequestInput = z.infer<
  typeof notificationPreferencesUpdateRequestSchema
>;

export const pushSubscriptionCreateRequestSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
export type PushSubscriptionCreateRequestInput = z.infer<
  typeof pushSubscriptionCreateRequestSchema
>;

export const conversationCreateRequestSchema = z.object({
  child_id: uuidSchema,
  kind: z.enum(['TEACHER', 'OFFICE']),
  person_id: uuidSchema.optional(),
});
export type ConversationCreateRequestInput = z.infer<typeof conversationCreateRequestSchema>;

/** Spaces alone are not a text. */
const text = (max: number) => z.string().min(1).max(max).regex(/\S/);

export const messageCreateRequestSchema = z.object({
  client_message_id: uuidSchema,
  body: text(4000),
});
export type MessageCreateRequestInput = z.infer<typeof messageCreateRequestSchema>;

export const conversationReadRequestSchema = z.object({ message_id: uuidSchema });
export type ConversationReadRequestInput = z.infer<typeof conversationReadRequestSchema>;

export const conversationEscalateRequestSchema = z.object({
  incident_id: uuidSchema,
  reason: text(500),
});
export type ConversationEscalateRequestInput = z.infer<typeof conversationEscalateRequestSchema>;

const announcementText = z.object({ title: text(200), body: text(4000) }).nullable();
const announcementContent = z
  .object({ ar: announcementText, en: announcementText })
  .refine(({ ar, en }) => ar !== null || en !== null, 'must not be null in both languages');
const announcementAudience = z
  .object({ branch_id: uuidSchema.nullable(), classroom_id: uuidSchema.nullable() })
  .refine((it) => it.classroom_id === null || it.branch_id !== null, 'needs its branch too');

export const announcementCreateRequestSchema = z.object({
  content: announcementContent,
  audience: announcementAudience,
  follows_id: uuidSchema.nullable().optional(),
});
export type AnnouncementCreateRequestInput = z.infer<typeof announcementCreateRequestSchema>;

export const announcementUpdateRequestSchema = z.object({
  content: announcementContent.optional(),
  audience: announcementAudience.optional(),
});
export type AnnouncementUpdateRequestInput = z.infer<typeof announcementUpdateRequestSchema>;
