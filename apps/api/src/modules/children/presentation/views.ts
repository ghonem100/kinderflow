/**
 * Rows to the bodies `@kf/contracts` describes. Each role's form is built on its own, so
 * a new column reaches nobody until someone writes it into a form (RBAC §4).
 */
import type { components } from '@kf/contracts';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { fileView } from '../../media/index.ts';
import { ownGuardianId, type ChildRow } from '../application/child-access.ts';
import type { ConsentSet } from '../application/consent.service.ts';
import type { FiledDocument } from '../application/document.service.ts';
import type { FoundGuardian, GuardianRow, LinkRow, Seen } from '../application/guardian.service.ts';
import type { FullRecord, MedicalList } from '../application/medical.service.ts';
import { masked } from '../application/national-id.ts';
import type { ListedPickup, PickupRow } from '../application/pickup.service.ts';
import { pickupStatus } from '../domain/pickups.ts';
import { isoDay } from '../domain/rules.ts';
import { childViewFor, guardianViewFor } from '../domain/views.ts';

type Schemas = components['schemas'];

const stamps = (row: { version: number; createdAt: Date; updatedAt: Date }) => ({
  version: row.version,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});
const nameOf = (row: { nameAr: string; nameEn: string }) => ({ ar: row.nameAr, en: row.nameEn });
const dayOrNull = (day: Date | null): string | null => day && isoDay(day);

const identity = (row: ChildRow) => ({
  id: row.id,
  name: nameOf(row),
  status: row.status,
  branch_id: row.branchId,
  classroom_id: row.classroomId,
});

type Care = Pick<ChildRow, 'dateOfBirth' | 'medicalRecords' | 'photoMediaId' | 'photoThumbUrl'>;
const care = (row: Care) => ({
  date_of_birth: isoDay(row.dateOfBirth),
  photo_media_id: row.photoMediaId,
  photo_thumb_url: row.photoThumbUrl,
  alerts: row.medicalRecords.map(({ id, category, summary }) => ({ id, category, summary })),
});

type RosterChild = Schemas['ClassroomRoster']['children'][number];
export const rosterChildView = (
  row: Care & Pick<ChildRow, 'id' | 'nameAr' | 'nameEn'>,
): RosterChild => ({ child_id: row.id, name: nameOf(row), ...care(row) });

export function childView(access: Access, row: ChildRow): Schemas['Child'] {
  const view = childViewFor(access.rolesAt(row), ownGuardianId(row) !== null);
  const enrolled_on = dayOrNull(row.enrolledOn);
  const withdrawn_on = dayOrNull(row.withdrawnOn);
  switch (view) {
    case 'full':
      return {
        view,
        ...identity(row),
        ...care(row),
        enrolled_on,
        withdrawn_on,
        placement_override_reason: row.placementOverrideReason,
        withdrawal_reason: row.withdrawalReason,
        retention_until: dayOrNull(row.retentionUntil),
        ...stamps(row),
      };
    case 'family':
      return {
        view,
        ...identity(row),
        ...care(row),
        enrolled_on,
        branch_name: nameOf(row.branch),
        classroom_name: row.classroom && nameOf(row.classroom),
      };
    case 'classroom':
      return { view, ...identity(row), ...care(row) };
    case 'billing':
      return { view, ...identity(row), enrolled_on, withdrawn_on };
  }
}

const ACCOUNT = { INVITED: 'invited', ACTIVE: 'active' } as const;

export function guardianView(
  access: Access,
  { row, roles }: Seen<GuardianRow>,
): Schemas['Guardian'] {
  const contact = { id: row.id, full_name: row.fullName, phone: row.phone, email: row.email };
  const self = row.userId !== null && row.userId === access.parentUserId;
  if (guardianViewFor(roles, self) === 'contact') return { view: 'contact', ...contact };
  const status = row.user?.status;
  return {
    view: 'full',
    ...contact,
    national_id_masked: masked(row),
    account: status === 'INVITED' || status === 'ACTIVE' ? ACCOUNT[status] : 'none',
    ...stamps(row),
  };
}

export const foundGuardianView = (
  access: Access,
  found: FoundGuardian,
): Schemas['GuardianListItem'] => ({
  guardian: guardianView(access, found),
  children: found.children.map((child) => ({ id: child.id, name: nameOf(child) })),
});

export const linkView = (
  access: Access,
  { row, roles }: Seen<LinkRow>,
): Schemas['ChildGuardian'] => ({
  relationship: row.relationship,
  is_primary: row.isPrimary,
  guardian: guardianView(access, { row: row.guardian, roles }),
});

export const medicalRecordView = (row: FullRecord): Schemas['MedicalRecord'] => ({
  view: 'full',
  id: row.id,
  child_id: row.childId,
  category: row.category,
  summary: row.summary,
  notes: row.notes,
  is_alert: row.isAlert,
  ...stamps(row),
});

export const medicalListView = (list: MedicalList): Schemas['MedicalRecord'][] =>
  list.view === 'full'
    ? list.rows.map(medicalRecordView)
    : list.rows.map((row) => ({
        view: 'alert',
        id: row.id,
        child_id: row.childId,
        category: row.category,
        summary: row.summary,
      }));

export const pickupView = (row: PickupRow): Schemas['AuthorizedPickup'] => ({
  id: row.id,
  child_id: row.childId,
  full_name: row.fullName,
  relationship: row.relationship,
  phone: row.phone,
  national_id_masked: masked(row),
  national_id: row.nationalId ?? null,
  identity_descriptor: row.identityDescriptor,
  photo_media_id: row.photoMediaId,
  photo_thumb_url: row.photoThumbUrl,
  status: pickupStatus(row),
  valid_until: row.validUntil && isoDay(row.validUntil),
  approved_at: row.approvedAt?.toISOString() ?? null,
  ...stamps(row),
});

export const listedPickupView = ({ child, ...row }: ListedPickup): Schemas['PickupListItem'] => ({
  pickup: pickupView(row),
  child: { id: child.id, name: nameOf(child) },
  branch_id: child.branchId,
});

export const documentView = ({ row, file }: FiledDocument): Schemas['ChildDocument'] => ({
  id: row.id,
  child_id: row.childId,
  type: row.docType,
  title: row.title,
  expires_on: dayOrNull(row.expiresOn),
  media: fileView(file),
  created_at: row.createdAt.toISOString(),
});

export const consentSetView = ({ answers, version }: ConsentSet): Schemas['ConsentSet'] => ({
  consents: answers.map(({ type, row }) => ({
    type,
    granted: row?.granted ?? false,
    granted_by: row?.grantedBy ?? null,
    decided_at: row?.decidedAt.toISOString() ?? null,
  })),
  version,
});
