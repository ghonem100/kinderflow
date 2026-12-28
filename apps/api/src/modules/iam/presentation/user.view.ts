import type { components } from '@kf/contracts';

import type { OpenSession } from '../application/user.service.ts';
import { ROLE_SCOPE } from '../domain/session-policy.ts';
import type { UserRow } from '../infrastructure/user.repository.ts';

type Schemas = components['schemas'];

export const assignmentView = (row: UserRow['roles'][number]): Schemas['RoleAssignment'] => ({
  id: row.id,
  role: row.role.code,
  scope: ROLE_SCOPE[row.role.code]!,
  branch_id: row.branchId,
  classroom_id: row.classroomId,
});

export const userView = (row: UserRow): Schemas['User'] => ({
  id: row.id,
  email: row.email,
  display_name: row.fullName,
  phone: row.phone,
  locale: row.locale,
  status: row.status,
  roles: row.roles.map(assignmentView),
  last_login_at: row.lastLoginAt?.toISOString() ?? null,
  invitation_expires_at: row.inviteExpiresAt?.toISOString() ?? null,
  version: row.version,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

export const sessionView = (row: OpenSession): Schemas['UserSession'] => ({
  id: row.id,
  device: row.deviceLabel,
  ip: row.ip,
  signed_in_at: row.createdAt.toISOString(),
  last_used_at: row.rotatedAt.toISOString(),
  expires_at: row.expiresAt.toISOString(),
  current: row.current,
});
