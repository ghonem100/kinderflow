/**
 * Sends one request against another tenant's record and reports what came back and
 * whether the tripwire fired. The caller is a real user with a real session, whose
 * role is granted on the caller's OWN branch or classroom.
 */
import { randomUUID } from 'node:crypto';

import { named } from './coverage.mjs';

const SCOPE = {
  BRANCH_MANAGER: 'branch',
  RECEPTIONIST: 'branch',
  TEACHER: 'classroom',
};

/** The database refuses these roles to a tenant's user, so they call as platform staff. */
export const PLATFORM_ROLES = new Set(['SUPER_ADMIN', 'SYSTEM']);

const rowOf = async (kf, table, tenantId) => {
  const [row] = await kf.sql(`SELECT id FROM "${table}" WHERE tenant_id = $1 LIMIT 1`, [tenantId]);
  return row.id;
};

const tokens = new WeakMap();

/** One session per caller, made the first time it is needed. */
function tokenOf(kf, caller) {
  if (!tokens.has(caller)) {
    tokens.set(
      caller,
      (async () => {
        const user = await kf.user({
          tenantId: PLATFORM_ROLES.has(caller.role) ? null : caller.tenantId,
          role: null,
        });
        const level = SCOPE[caller.role];
        await kf.grant(user, caller.role, {
          branchId: level === 'branch' ? await rowOf(kf, 'branches', caller.tenantId) : null,
          classroomId:
            level === 'classroom' ? await rowOf(kf, 'classrooms', caller.tenantId) : null,
        });
        return (await kf.signIn(user)).access;
      })(),
    );
  }
  return tokens.get(caller);
}

export const endpointProbe =
  (kf, { table, method, path, body }) =>
  async ({ caller, victim }) => {
    const id = await rowOf(kf, table, victim.id);
    const alarms = async () =>
      (await kf.auditRows(caller.tenantId, 'SEC-PERM-003')).filter((row) => row.entity_id === id)
        .length;
    const before = await alarms();
    const res = await kf.request(method, path.replace('{id}', id), {
      body: named(body, id),
      token: await tokenOf(kf, caller),
      headers: { 'if-match': '"1"', 'idempotency-key': randomUUID() },
    });
    const raised = (await alarms()) - before;
    return {
      status: res.status,
      tripwire: raised === 0 ? undefined : raised === 1 ? 'SEC-PERM-003' : `${raised} alarms`,
    };
  };
