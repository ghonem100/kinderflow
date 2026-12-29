/**
 * KF-S1-QA-001 — every role against every endpoint, over HTTP. What to expect comes
 * from RBAC §3 (the seeded matrix) and from the contract, never from the code that is
 * tested. NEEDS POSTGRESQL AND REDIS.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { OPERATIONS, ALL_PERMISSIONS } from '@kf/contracts';

import { derivePairs } from '../prisma/seed-data/role-permission-matrix.mjs';
import { NOT_SERVED } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';

const SERVED = OPERATIONS.filter((op) => !NOT_SERVED.includes(op.operationId));
const GUARDED = SERVED.filter((op) => op.permissionCode.includes(':'));
const OPEN_TO_ALL = SERVED.filter((op) => op.permissionCode === 'authenticated');
const PLATFORM_CODE = /^(platform|breakglass):/;

const kf = authHarness();
before(() => kf.start());
after(() => kf.stop());
beforeEach(() => kf.clearRateLimits());

/** Ids that name nothing and no body: whoever passes the guards changes nothing. */
const call = async (op, token) => {
  const path = op.path.replace(/\{[^}]+\}/g, () => randomUUID());
  const res = await kf.request(op.method.toUpperCase(), path, token ? { token } : {});
  return { status: res.status, code: res.body?.code };
};

async function tokenOf(role) {
  const platform = role === 'SUPER_ADMIN';
  const user = await kf.user({ role: null, ...(platform && { tenantId: null }) });
  if (!platform) await kf.settings(user.tenantId);
  const branchId = platform ? null : await kf.branch(user.tenantId);
  const place = {
    BRANCH_MANAGER: { branchId },
    RECEPTIONIST: { branchId },
    TEACHER: { classroomId: branchId && (await kf.classroom(user.tenantId, branchId)) },
  };
  await kf.grant(user, role, place[role]);
  return (await kf.signIn(user)).access;
}

test('nothing but the public endpoints answers without a token', async () => {
  const wrong = [];
  for (const op of SERVED.filter(({ permissionCode }) => permissionCode !== 'public')) {
    const { status, code } = await call(op);
    if (status !== 401 || code !== 'AUTH_REQUIRED') wrong.push(`${op.operationId}: ${status}`);
  }
  assert.deepEqual(wrong, []);
});

// SYSTEM is not here: it is the application itself and cannot sign in.
const ROLES = [
  'SUPER_ADMIN',
  'OWNER',
  'BRANCH_MANAGER',
  'TEACHER',
  'RECEPTIONIST',
  'ACCOUNTANT',
  'PARENT',
];
const granted = new Set(
  derivePairs(ALL_PERMISSIONS).pairs.map(({ role, code }) => `${role} ${code}`),
);

/** Who holds the permission and still gets no part of the answer (DISC-049). */
const LIMITED = {
  analyticsAttendanceTrendsGet: ['ACCOUNTANT'],
  analyticsEngagementGet: ['ACCOUNTANT'],
  analyticsRevenueTrendsGet: ['BRANCH_MANAGER'],
  analyticsAgingGet: ['BRANCH_MANAGER'],
  breakGlassGrantList: ['BRANCH_MANAGER', 'ACCOUNTANT'],
};

for (const role of ROLES)
  test(`${role} gets what RBAC §3 gives, endpoint by endpoint`, async () => {
    const token = await tokenOf(role);
    const wrong = [];
    for (const op of GUARDED) {
      await kf.clearRateLimits();
      const { status, code } = await call(op, token);
      const outside = role === 'SUPER_ADMIN' && !PLATFORM_CODE.test(op.permissionCode);
      const allowed = granted.has(`${role} ${op.permissionCode}`);
      const limited = allowed && LIMITED[op.operationId]?.includes(role);
      // Platform staff are outside every nursery, whatever the matrix gives them there.
      const right = outside
        ? status === 404 && code === 'RESOURCE_NOT_FOUND'
        : limited
          ? status === 403 && code === 'SCOPE_DENIED'
          : allowed
            ? status !== 401 && status !== 403 && status < 500
            : status === 403 && code === 'PERMISSION_DENIED';
      if (!right)
        wrong.push(
          `${op.operationId} (${op.permissionCode}, allowed: ${allowed}): ${status} ${code}`,
        );
    }
    assert.deepEqual(wrong, []);

    // Signing out comes last, because it ends the session.
    const open = OPEN_TO_ALL.toSorted(
      (a, b) => (a.operationId === 'authLogout') - (b.operationId === 'authLogout'),
    );
    for (const op of open) {
      const { status } = await call(op, token);
      assert.ok(![401, 403].includes(status) && status < 500, `${op.operationId}: ${status}`);
    }
  });
