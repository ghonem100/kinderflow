/**
 * KF-S0-API-004 — audit chain, diff and context. No database needed; what only
 * PostgreSQL can prove (grants, locking, JSONB round trip) is in
 * `audit.integration.mjs`.
 */
/* global fetch */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { Controller, Get, Module } from '@nestjs/common';

import {
  GENESIS_HASH,
  computeRowHash,
  verifyAuditChain,
} from '../dist/shared-kernel/audit/audit-chain.js';
import { getAuditContext } from '../dist/shared-kernel/audit/audit-context.js';
import { normaliseIp } from '../dist/shared-kernel/audit/audit-context.interceptor.js';
import { buildAuditDiff } from '../dist/shared-kernel/audit/audit-diff.js';
import { AuditWriter } from '../dist/shared-kernel/audit/audit-writer.js';
import { ApiContract } from '../dist/shared-kernel/auth/api-contract.decorator.js';
import { runWithTenantStore } from '../dist/shared-kernel/tenancy/tenant-context.js';
import { HeaderPrincipalResolver, HeaderScopeResolver, startApp } from './support/app-harness.mjs';

const TENANT = 'a0000000-0000-7000-8000-00000000000a';
const USER = 'a0000000-0000-7000-8000-000000000001';

const content = (chainSeq, over = {}) => ({
  id: `00000000-0000-7000-8000-00000000000${chainSeq}`,
  tenantId: TENANT,
  chainSeq,
  branchId: null,
  actorId: USER,
  action: 'SEC-DATA-003',
  entityType: 'children',
  entityId: null,
  diff: { status: { before: 'ADMITTED', after: 'ENROLLED' } },
  traceId: 'trace-0001',
  ip: '10.0.0.1',
  occurredAt: new Date('2026-12-28T10:00:00.123Z'),
  breakGlassId: null,
  ...over,
});

function chainOf(n) {
  const rows = [];
  let prevHash = GENESIS_HASH;
  for (let seq = 1; seq <= n; seq += 1) {
    const row = content(seq);
    const rowHash = computeRowHash(prevHash, row);
    rows.push({ ...row, prevHash, rowHash });
    prevHash = rowHash;
  }
  return rows;
}

// --- chain ------------------------------------------------------------------

test('the hash format is pinned: changing it would orphan every stored row', () => {
  // Computed independently: Python hashlib over json.dumps(sort_keys=True).
  assert.equal(
    computeRowHash(GENESIS_HASH, content(1)),
    '4bb39f61fd925545f4eb8e56902d606225699e2dc208d072e9ea732774bb16a8',
  );
});

test('AC1 — three entries verify', async () => {
  const rows = chainOf(3);
  const result = await verifyAuditChain(rows);
  assert.deepEqual(result, {
    ok: true,
    checked: 3,
    head: { chainSeq: 3, rowHash: rows[2].rowHash },
  });
});

test('AC1 — altering any field of entry 2 fails and names entry 2', async () => {
  const altered = {
    id: '00000000-0000-7000-8000-0000000000ff',
    tenantId: 'b0000000-0000-7000-8000-00000000000b',
    branchId: USER,
    actorId: null,
    action: 'SEC-DATA-001',
    entityType: null,
    entityId: USER,
    diff: { status: { before: 'ADMITTED', after: 'PAUSED' } },
    traceId: 'trace-0002',
    ip: null,
    occurredAt: new Date('2026-12-28T10:00:00.124Z'),
    breakGlassId: USER,
  };
  // Every hashed field must be here, so a field dropped from the digest is caught.
  assert.deepEqual(Object.keys(altered).concat('chainSeq').sort(), Object.keys(content(1)).sort());
  for (const [field, value] of Object.entries(altered)) {
    const rows = chainOf(3);
    rows[1] = { ...rows[1], [field]: value };
    const result = await verifyAuditChain(rows);
    assert.equal(result.ok, false, `${field} is not covered by the hash`);
    assert.deepEqual(result.brokenAt, {
      chainSeq: 2,
      id: rows[1].id,
      reason: 'ROW_HASH_MISMATCH',
    });
  }
});

test('re-hashing the altered entry only moves the break to the next link', async () => {
  const rows = chainOf(3);
  const forged = { ...rows[1], action: 'SEC-DATA-001' };
  rows[1] = { ...forged, rowHash: computeRowHash(forged.prevHash, forged) };
  const result = await verifyAuditChain(rows);
  assert.equal(result.brokenAt.chainSeq, 3);
  assert.equal(result.brokenAt.reason, 'PREV_HASH_MISMATCH');
});

test('a deleted, reordered or duplicated entry is named', async () => {
  const [a, b, c] = chainOf(3);
  for (const rows of [
    [a, c],
    [a, c, b],
    [a, a, b, c],
  ]) {
    const result = await verifyAuditChain(rows);
    assert.equal(result.brokenAt.chainSeq, 2);
    assert.equal(result.brokenAt.reason, 'SEQUENCE_MISMATCH');
  }
});

test('a truncated tail is invisible without an anchor and caught with one', async () => {
  const [a, b, c] = chainOf(3);
  const expectedHead = { chainSeq: 3, rowHash: c.rowHash };
  assert.equal((await verifyAuditChain([a, b])).ok, true);
  assert.equal((await verifyAuditChain([a, b], { expectedHead })).brokenAt.reason, 'HEAD_MISMATCH');
  assert.equal((await verifyAuditChain([a, b, c], { expectedHead })).ok, true);
});

test('verification can start after an archived prefix', async () => {
  const [a, b, c] = chainOf(3);
  const from = { chainSeq: 1, rowHash: a.rowHash };
  assert.equal((await verifyAuditChain([b, c], { from })).ok, true);
});

test('diff key order does not affect the hash (JSONB does not keep it)', () => {
  const x = { before: 1, after: 2 };
  assert.equal(
    computeRowHash(GENESIS_HASH, content(1, { diff: { a: x, b: { changed: true } } })),
    computeRowHash(
      GENESIS_HASH,
      content(1, { diff: { b: { changed: true }, a: { after: 2, before: 1 } } }),
    ),
  );
});

// --- diff -------------------------------------------------------------------

test('AC3 — a medical field is recorded by name only, even when the caller lists it', () => {
  const diff = buildAuditDiff({
    entityType: 'children',
    before: { status: 'ADMITTED', allergies: 'none', medical_notes_enc: Buffer.from('old') },
    after: { status: 'ENROLLED', allergies: 'peanuts', medical_notes_enc: Buffer.from('new') },
    recordValues: ['status', 'allergies', 'medical_notes_enc'],
  });
  assert.deepEqual(diff, {
    status: { before: 'ADMITTED', after: 'ENROLLED' },
    allergies: { changed: true },
    medical_notes_enc: { changed: true },
  });
  assert.doesNotMatch(JSON.stringify(diff), /peanuts|none/);
});

test('sensitive names are caught in any spelling, and whole medical entities', () => {
  for (const field of [
    'nationalId',
    'national_id_encrypted',
    'medicalConditionCode',
    'fullName',
    'password_hash',
    'phone_enc',
    'refreshToken',
  ]) {
    const diff = buildAuditDiff({ after: { [field]: 'leak' }, recordValues: [field] });
    assert.deepEqual(diff, { [field]: { changed: true } });
  }
  assert.deepEqual(
    buildAuditDiff({
      entityType: 'medical_records',
      after: { severity: 'leak' },
      recordValues: ['severity'],
    }),
    { severity: { changed: true } },
  );
});

test('values are default-deny: an unlisted field or a nested object stores no value', () => {
  const diff = buildAuditDiff({
    before: { reason: 'x', settings: { a: 1 } },
    after: { reason: 'y', settings: { a: 2 } },
    recordValues: ['settings'],
  });
  assert.deepEqual(diff, { reason: { changed: true }, settings: { changed: true } });
});

test('creation, deletion, unchanged fields, dates and bigints', () => {
  const at = new Date('2026-01-01T00:00:00Z');
  const recordValues = ['due', 'amount_minor', 'version'];
  assert.deepEqual(buildAuditDiff({ after: { due: at, amount_minor: 5n }, recordValues }), {
    due: { before: null, after: at.toISOString() },
    amount_minor: { before: null, after: '5' },
  });
  assert.deepEqual(buildAuditDiff({ before: { version: 3 }, recordValues }), {
    version: { before: 3, after: null },
  });
  assert.deepEqual(
    buildAuditDiff({ before: { due: at, x: null }, after: { due: new Date(at) }, recordValues }),
    {},
  );
});

// --- context ----------------------------------------------------------------

test('IPv4-mapped addresses collapse; garbage becomes null', () => {
  assert.equal(normaliseIp('::ffff:10.0.0.1'), '10.0.0.1');
  assert.equal(normaliseIp('2001:DB8::1'), '2001:db8::1');
  assert.equal(normaliseIp('nonsense'), null);
  assert.equal(normaliseIp(undefined), null);
});

const decorate = (decorators, key) =>
  Reflect.decorate(
    decorators,
    ProbeController.prototype,
    key,
    Object.getOwnPropertyDescriptor(ProbeController.prototype, key),
  );
class ProbeController {
  async guarded() {
    await nextTurn();
    return getAuditContext();
  }
  open() {
    return getAuditContext();
  }
}
for (const [key, permission] of [
  ['guarded', 'child:read'],
  ['open', 'public'],
]) {
  decorate(
    [
      Get(key),
      ApiContract({
        operationId: `auditProbe_${key}`,
        permission,
        rateLimitTier: 'RL-B',
        auditEvents: [],
        idempotency: 'optional',
        scope: 'tenant',
      }),
    ],
    key,
  );
}
Reflect.decorate([Controller('audit-probe')], ProbeController);
class ProbeModule {}
Reflect.decorate([Module({ controllers: [ProbeController] })], ProbeModule);

let running;
const app = () =>
  (running ??= startApp({
    extraModules: [ProbeModule],
    auth: { principalResolver: HeaderPrincipalResolver, scopeResolver: HeaderScopeResolver },
  }));
after(async () => (await running)?.app.close());

test('the interceptor supplies actor, trace and ip with no help from the handler', async () => {
  const { base } = await app();
  const [first, second, open] = await Promise.all([
    fetch(`${base}/audit-probe/guarded`, {
      headers: {
        'x-request-id': 'trace-aaaa',
        'x-test-principal': JSON.stringify({
          userId: USER,
          tenantId: TENANT,
          permissions: ['child:read'],
        }),
      },
    }).then((r) => r.json()),
    fetch(`${base}/audit-probe/guarded`, {
      headers: {
        'x-request-id': 'trace-bbbb',
        'x-test-principal': JSON.stringify({
          userId: 'someone-else',
          tenantId: TENANT,
          permissions: ['child:read'],
        }),
      },
    }).then((r) => r.json()),
    fetch(`${base}/audit-probe/open`, { headers: { 'x-request-id': 'trace-cccc' } }).then((r) =>
      r.json(),
    ),
  ]);
  assert.deepEqual(first, { actorId: USER, traceId: 'trace-aaaa', ip: '127.0.0.1' });
  assert.equal(second.actorId, 'someone-else');
  assert.equal(second.traceId, 'trace-bbbb');
  assert.deepEqual(open, { actorId: null, traceId: 'trace-cccc', ip: '127.0.0.1' });
});

test('the writer refuses to run without a tenant, or without an actor context', async () => {
  const writer = (await app()).app.get(AuditWriter);
  const entry = { action: 'SEC-DATA-003' };
  await assert.rejects(() => writer.write(entry), { code: 'AUDIT_CONTEXT_MISSING' });
  await assert.rejects(
    () =>
      runWithTenantStore({ tenantId: TENANT, tx: {}, origin: 'system' }, () => writer.write(entry)),
    { code: 'AUDIT_CONTEXT_MISSING' },
  );
});
