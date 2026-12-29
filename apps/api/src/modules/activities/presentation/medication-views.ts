import type { components } from '@kf/contracts';

import { fromTimeColumn, isoDay, todayIn } from '../../../shared-kernel/time/calendar.ts';
import { isOnPaper, type AuthorizationRow } from '../application/authorizations.service.ts';
import type { CareDue } from '../application/care-due.service.ts';
import type { DoseRead } from '../application/doses.service.ts';
import { isEffective } from '../domain/medication.ts';
import { nameOf } from './views.ts';

type Schemas = components['schemas'];

const childOf = (child: { id: string; nameAr: string; nameEn: string }) => ({
  id: child.id,
  name: nameOf(child),
});

export function authorizationView(row: AuthorizationRow): Schemas['MedicationAuthorization'] {
  const { timezone } = row.child.branch;
  return {
    id: row.id,
    child: childOf(row.child),
    branch_id: row.child.branchId,
    medication_name: row.medicationName,
    dose: row.dosage,
    route: row.route,
    window_start: fromTimeColumn(row.windowStart),
    window_end: fromTimeColumn(row.windowEnd),
    valid_from: isoDay(todayIn(timezone, row.startsAt)),
    valid_until: isoDay(todayIn(timezone, row.endsAt)),
    instructions: row.instructions,
    status: row.status,
    is_effective: isEffective(row, new Date()),
    signature: {
      guardian_id: row.signedBy,
      signed_name: row.signedName,
      on_paper: isOnPaper(row),
      signed_at: row.signedAt.toISOString(),
    },
    approved_at: row.approvedAt?.toISOString() ?? null,
    revoked_at: row.revokedAt?.toISOString() ?? null,
    revoke_reason: row.revokeReason,
    version: row.version,
    created_at: row.createdAt.toISOString(),
  };
}

export const doseView = ({ dose, giverName }: DoseRead): Schemas['MedicationAdministration'] => ({
  id: dose.id,
  authorization_id: dose.authorizationId,
  child_id: dose.authorization.childId,
  medication_name: dose.authorization.medicationName,
  dose: dose.dose,
  route: dose.authorization.route,
  given_at: dose.givenAt.toISOString(),
  given_by: { id: dose.givenBy, display_name: giverName },
  note: dose.note,
});

export const careDueView = ({ date, medications, gaps }: CareDue): Schemas['CareDue'] => ({
  date: isoDay(date),
  medications: medications.map(({ authorization, child, state, givenAt }) => ({
    authorization_id: authorization.id,
    child: childOf(child),
    medication_name: authorization.medicationName,
    dose: authorization.dosage,
    route: authorization.route,
    instructions: authorization.instructions,
    window_start: fromTimeColumn(authorization.windowStart),
    window_end: fromTimeColumn(authorization.windowEnd),
    state,
    given_at: givenAt?.toISOString() ?? null,
  })),
  gaps: gaps.map(({ child, missing }) => ({ child: childOf(child), missing: [...missing] })),
});
