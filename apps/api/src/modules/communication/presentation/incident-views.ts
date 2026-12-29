import type { components } from '@kf/contracts';

import type { SeenIncident } from '../application/incidents.service.ts';

type Schemas = components['schemas'];

const person = ({ id, fullName }: { id: string; fullName: string }) => ({
  id,
  display_name: fullName,
});

export const incidentView = ({
  row,
  photos,
  isStaff,
  acknowledgedByMe,
}: SeenIncident): Schemas['Incident'] => ({
  id: row.id,
  child: { id: row.child.id, name: { ar: row.child.nameAr, en: row.child.nameEn } },
  type: row.type,
  severity: row.severity,
  status: row.status,
  occurred_at: row.occurredAt.toISOString(),
  description: row.description,
  actions_taken: row.actionsTaken,
  media: photos.map(({ id, thumbUrl }) => ({ id, thumb_url: thumbUrl })),
  approved_at: row.approvedAt?.toISOString() ?? null,
  notified_at: row.notifiedAt?.toISOString() ?? null,
  acknowledgments: row.acknowledgments.map((it) => ({
    guardian_name: it.guardian.fullName,
    channel: 'IN_APP',
    acknowledged_at: it.createdAt.toISOString(),
  })),
  acknowledged_by_me: acknowledgedByMe,
  review: isStaff
    ? {
        branch_id: row.branchId,
        classroom_id: row.classroomId,
        filed_by: person(row.author),
        filed_at: row.createdAt.toISOString(),
        approved_by: row.approver && person(row.approver),
        contacts: row.contacts.map((it) => ({
          id: it.id,
          guardian: { id: it.guardian.id, name: it.guardian.fullName },
          outcome: it.outcome,
          contacted_at: it.contactedAt.toISOString(),
          note: it.note,
          recorded_by: person(it.recorder),
        })),
        closed_at: row.closedAt?.toISOString() ?? null,
        close_note: row.closeNote,
        version: row.version,
      }
    : null,
});
