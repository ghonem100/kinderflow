import type { components } from '@kf/contracts';

import { isoDay } from '../../../shared-kernel/time/calendar.ts';
import type { PhotoRef } from '../application/day-media.ts';
import type { EntryRead } from '../application/entries.ts';
import type { Outcome } from '../application/recorder.ts';

type Schemas = components['schemas'];

export const nameOf = (row: { nameAr: string; nameEn: string }) => ({
  ar: row.nameAr,
  en: row.nameEn,
});

export const photoView = ({ id, thumbUrl }: PhotoRef): Schemas['MediaRef'] => ({
  id,
  thumb_url: thumbUrl,
});

export const entryView = ({
  entry,
  authorName,
  canEdit,
  photos,
}: EntryRead): Schemas['ActivityEntry'] => ({
  id: entry.id,
  client_event_id: entry.clientEventId,
  child: { id: entry.child.id, name: nameOf(entry.child) },
  classroom_id: entry.classroomId,
  date: isoDay(entry.date),
  type: entry.type,
  payload: entry.payload as Schemas['ActivityPayload'],
  payload_version: entry.payloadVersion,
  occurred_at: entry.occurredAt.toISOString(),
  recorded_by: { id: entry.recordedBy, display_name: authorName },
  can_edit: canEdit,
  media: photos.map(photoView),
  version: entry.version,
});

export const outcomeView = (outcome: Outcome): Schemas['ActivityResult'] => ({
  client_event_id: outcome.clientEventId,
  result: outcome.result,
  ...(outcome.entryId !== undefined && { server_event_id: outcome.entryId }),
  ...(outcome.code !== undefined && { code: outcome.code }),
});
