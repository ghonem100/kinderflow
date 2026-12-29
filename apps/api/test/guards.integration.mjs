/**
 * KF-S1-IAM-002, KF-S1-IAM-003 — the guard pipeline with real tokens, real grants
 * and a real database. NEEDS POSTGRESQL AND REDIS.
 *
 * The route under test is a fixture: one branch by id, written the way a use case is.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { Controller, Get, Module, Req } from '@nestjs/common';

import { SessionService } from '../dist/modules/iam/application/session.service.js';
import { ApiContract } from '../dist/shared-kernel/auth/api-contract.decorator.js';
import { accessOf } from '../dist/shared-kernel/auth/principal.js';
import { CrossTenantTripwire } from '../dist/shared-kernel/auth/tripwire.js';
import { RATE_LIMIT_TIERS, RateLimiter } from '../dist/shared-kernel/http/rate-limiter.js';
import { PrismaService } from '../dist/shared-kernel/database/prisma.service.js';
import { decorate } from './support/app-harness.mjs';
import { authHarness } from './support/auth-harness.mjs';

const contract = (operationId, permission, scope, rateLimitTier = 'none') =>
  ApiContract({
    operationId,
    permission,
    scope,
    rateLimitTier,
    auditEvents: [],
    idempotency: 'optional',
  });

class BranchFixtureController {
  constructor(prisma, tripwire) {
    this.prisma = prisma;
    this.tripwire = tripwire;
  }
  async branch(req) {
    const { id } = req.params;
    const branch = await this.prisma.unitOfWork(req.kf.tenantId, async () => {
      const found = await this.prisma.client.branch.findFirst({ where: { id } });
      if (!found || !accessOf(req).coversBranch(found.id))
        throw await this.tripwire.notFound('branches', id);
      return found;
    });
    return { data: { id: branch.id } };
  }
  platform() {
    return { data: 'platform' };
  }
  standard() {
    return { data: 'standard' };
  }
  heavy() {
    return { data: 'heavy' };
  }
}
decorate(
  [Get('branches/:id'), contract('fixtureBranch', 'branch:read', 'branch')],
  BranchFixtureController.prototype,
  'branch',
);
Req()(BranchFixtureController.prototype, 'branch', 0);
decorate(
  [Get('platform'), contract('fixturePlatform', 'platform:tenant:read', 'platform')],
  BranchFixtureController.prototype,
  'platform',
);
for (const [name, tier] of [
  ['standard', 'RL-B'],
  ['heavy', 'RL-C'],
])
  decorate(
    [Get(name), contract(`fixture_${name}`, 'branch:read', 'tenant', tier)],
    BranchFixtureController.prototype,
    name,
  );
decorate(
  [
    Controller('fixture'),
    Reflect.metadata('design:paramtypes', [PrismaService, CrossTenantTripwire]),
  ],
  BranchFixtureController,
);
class BranchFixtureModule {}
decorate([Module({ controllers: [BranchFixtureController] })], BranchFixtureModule);

const kf = authHarness();
before(() => kf.start([BranchFixtureModule]));
after(() => kf.stop());

const read = async (user, branchId) =>
  kf.get(`/fixture/branches/${branchId}`, { token: (await kf.signIn(user)).access });

test('IAM-002 AC3 — another tenant’s id is a plain 404, and raises SEC-PERM-003 once', async () => {
  const owner = await kf.user({ role: 'OWNER' });
  const own = await kf.branch(owner.tenantId);
  const { id: victim } = await kf.tenant();
  const foreign = await kf.branch(victim);
  assert.equal((await read(owner, own)).status, 200);

  const missing = await read(owner, randomUUID());
  const crossed = await read(owner, foreign);
  for (const res of [missing, crossed]) {
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'RESOURCE_NOT_FOUND');
  }
  assert.deepEqual(Object.keys(crossed.body), Object.keys(missing.body));

  const alarms = await kf.auditRows(owner.tenantId, 'SEC-PERM-003');
  assert.equal(alarms.length, 1);
  assert.equal(alarms[0].entity_id, foreign);
  assert.equal(alarms[0].actor_id, owner.id);
  assert.equal((await kf.auditRows(victim, 'SEC-PERM-003')).length, 0);
  const line = kf.logs.lines.find((l) => l.security_event === 'SEC-PERM-003');
  assert.equal(line.severity, 'critical');
});

test('IAM-003 AC1 — a branch manager reaches the granted branch and no other', async () => {
  const manager = await kf.user({ role: null });
  const [mine, other] = [await kf.branch(manager.tenantId), await kf.branch(manager.tenantId)];
  await kf.grant(manager, 'BRANCH_MANAGER', { branchId: mine });
  assert.equal((await read(manager, mine)).status, 200);
  assert.equal((await read(manager, other)).body.code, 'RESOURCE_NOT_FOUND');
  // The same nursery: outside the scope, and not an attack.
  assert.equal((await kf.auditRows(manager.tenantId, 'SEC-PERM-003')).length, 0);
});

test('a scope counts only for the permissions of its own role', async () => {
  const user = await kf.user({ role: null });
  const [reception, teaching] = [await kf.branch(user.tenantId), await kf.branch(user.tenantId)];
  await kf.grant(user, 'RECEPTIONIST', { branchId: reception });
  // TEACHER does not hold branch:read, so teaching there opens nothing.
  await kf.grant(user, 'TEACHER', { classroomId: await kf.classroom(user.tenantId, teaching) });
  assert.equal((await read(user, reception)).status, 200);
  assert.equal((await read(user, teaching)).status, 404);
});

test('a role without the permission is refused, and so is a role bound to nothing', async () => {
  for (const [role, code] of [
    ['TEACHER', 'PERMISSION_DENIED'],
    ['PARENT', 'PERMISSION_DENIED'],
    ['BRANCH_MANAGER', 'SCOPE_DENIED'],
  ]) {
    const user = await kf.user({ role });
    const res = await read(user, await kf.branch(user.tenantId));
    assert.equal(res.status, 403, role);
    assert.equal(res.body.code, code, role);
    const [event] = await kf.auditRows(user.tenantId, 'SEC-PERM-002');
    assert.equal(event.actor_id, user.id);
    assert.deepEqual(event.diff, {
      operation: { before: null, after: 'fixtureBranch' },
      reason: { before: null, after: code },
    });
  }
});

test('a changed grant applies from the next token on', async () => {
  const manager = await kf.user({ role: null });
  const [first, second] = [await kf.branch(manager.tenantId), await kf.branch(manager.tenantId)];
  await kf.grant(manager, 'BRANCH_MANAGER', { branchId: first });
  assert.equal((await read(manager, second)).status, 404);
  await kf.grant(manager, 'BRANCH_MANAGER', { branchId: second });
  await kf.inTenant(manager.tenantId, () =>
    kf.app.get(SessionService).permissionsChanged(manager.id),
  );
  assert.equal((await read(manager, second)).status, 200);
});

test('the two planes do not mix', async () => {
  const staff = await kf.user({ tenantId: null, role: 'SUPER_ADMIN' });
  const owner = await kf.user({ role: 'OWNER' });
  const platform = async (user) =>
    kf.get('/fixture/platform', { token: (await kf.signIn(user)).access });
  assert.equal((await platform(staff)).status, 200);
  assert.equal((await platform(owner)).body.code, 'PERMISSION_DENIED');
  // A tenant's data takes a break-glass grant, whatever the matrix grants SUPER_ADMIN there. Without
  // one it is not there (KF-S7-PLAT-002).
  assert.equal((await read(staff, await kf.branch(owner.tenantId))).status, 404);
});

test('S7-QA-004 AC3 — RL-B and RL-C count each person, and say when to come back', async () => {
  for (const [route, limit] of [
    ['heavy', 10],
    ['standard', 120],
  ]) {
    const owner = await kf.user({ role: 'OWNER' });
    const { access: token } = await kf.signIn(owner);
    const ask = (as = token) => kf.get(`/fixture/${route}`, { token: as });
    for (let i = 1; i <= limit; i += 1) {
      const res = await ask();
      assert.equal(res.status, 200, `${route} ${i}`);
      assert.equal(res.headers.get('ratelimit-limit'), String(limit));
      assert.equal(res.headers.get('ratelimit-remaining'), String(limit - i));
      assert.equal(res.headers.get('retry-after'), null);
    }
    const refused = await ask();
    assert.equal(refused.status, 429);
    assert.equal(refused.body.code, 'RATE_LIMITED');
    assert.equal(refused.headers.get('ratelimit-remaining'), '0');
    const wait = Number(refused.headers.get('retry-after'));
    assert.ok(wait >= 1 && wait <= 60, `${wait}`);

    const colleague = await kf.user({ role: 'OWNER', tenantId: owner.tenantId });
    assert.equal((await ask((await kf.signIn(colleague)).access)).status, 200);
  }
});

test('S7-QA-004 AC3 — RL-T counts a nursery together, and no other nursery', async () => {
  const [owner, stranger] = [await kf.user({ role: 'OWNER' }), await kf.user({ role: 'OWNER' })];
  const colleague = await kf.user({ role: 'OWNER', tenantId: owner.tenantId });
  const ask = async (user) =>
    kf.get('/fixture/standard', { token: (await kf.signIn(user)).access });
  const tier = RATE_LIMIT_TIERS['RL-T'];
  assert.equal(tier.limit, 3_000);

  const first = await ask(owner);
  assert.equal(first.headers.get('ratelimit-limit'), '120', 'the person’s own, until it is over');
  const limiter = kf.app.get(RateLimiter);
  const others = Array.from({ length: tier.limit - 1 }, () =>
    limiter.hit(['RL-T', owner.tenantId], tier),
  );
  assert.ok((await Promise.all(others)).every(({ allowed }) => allowed));

  for (const user of [owner, colleague]) {
    const refused = await ask(user);
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get('ratelimit-limit'), '3000');
    assert.equal(refused.headers.get('ratelimit-remaining'), '0');
    assert.ok(Number(refused.headers.get('retry-after')) >= 1);
  }
  assert.equal((await ask(stranger)).status, 200);
});
