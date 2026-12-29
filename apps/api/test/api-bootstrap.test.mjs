/**
 * KF-S0-API-001 — NestJS bootstrap. Runs with NO database, Redis or S3: every
 * client is lazy, so everything here is about the app's own behaviour.
 * The readiness-against-real-dependencies proof is `health.integration.mjs`.
 *
 * Covers: AC1 (fail-fast config), AC2 (RFC 7807 + trace_id in body and log),
 * AC3 (generated spec ⟷ @kf/contracts), the error-filter shape, validation,
 * log redaction, and the guard pipeline ORDER (proved by which error wins).
 *
 * Run: pnpm --filter @kf/api test   (after `build`; turbo does this)
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import pino from 'pino';

import { ConfigError, loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { AppError, resolveStatus } from '../dist/shared-kernel/errors/app-error.js';
import { mapException } from '../dist/shared-kernel/errors/problem-details.filter.js';
import { GUARD_PIPELINE } from '../dist/shared-kernel/auth/guards.js';
import { pinoParams } from '../dist/shared-kernel/logging/logging.module.js';
import { redactDeep } from '../dist/shared-kernel/logging/redaction.js';
import { buildOpenApiDocument } from '../dist/shared-kernel/openapi/swagger.js';
import { diffAgainstContract } from '../dist/shared-kernel/openapi/contract-diff.js';
import { readContractOperations } from '../dist/shared-kernel/openapi/contract-reader.js';
import { createApp } from '../dist/bootstrap.js';
import { AuthModule } from '../dist/shared-kernel/auth/auth.module.js';
import { NoPrincipalResolver, PrincipalResolver } from '../dist/shared-kernel/auth/principal.js';

import {
  OFFLINE_ENV,
  FixtureModule,
  UndeclaredModule,
  moduleDeclaring,
  HeaderPrincipalResolver,
  HeaderScopeResolver,
  captureLogs,
  startApp,
} from './support/app-harness.mjs';

const settle = () => delay(50);
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBLEM_KEYS = new Set(['type', 'title', 'status', 'code', 'detail', 'errors', 'trace_id']);

function assertProblemShape(body, { code, status }) {
  for (const key of Object.keys(body))
    assert.ok(PROBLEM_KEYS.has(key), `unexpected key "${key}" in problem body`);
  assert.equal(body.code, code);
  assert.equal(body.status, status);
  assert.equal(body.type, `https://docs.kinderflow.app/errors/${code}`);
  assert.equal(typeof body.title, 'string');
  assert.equal(typeof body.trace_id, 'string');
  assert.ok(body.trace_id.length > 0);
}

// One app for every HTTP assertion — see the logger note in app-harness.mjs.
// The principal resolver authenticates only requests carrying the test header,
// so a request without it exercises the same fail-closed path as the Sprint 0
// default (`NoPrincipalResolver`), which is unit-tested separately below.
let ctx;
before(async () => {
  ctx = await startApp({
    extraModules: [FixtureModule],
    auth: { principalResolver: HeaderPrincipalResolver, scopeResolver: HeaderScopeResolver },
  });
});
after(async () => ctx.app.close());

/** The global fetch, named so the shared ESLint config (no browser globals) accepts it. */
const fetchJson = (...args) => globalThis.fetch(...args);

// ---------------------------------------------------------------------------
describe('config (requirement 1, AC1)', () => {
  test('a missing required variable exits non-zero and names the variable', () => {
    const env = { ...OFFLINE_ENV, PATH: process.env.PATH };
    delete env.KF_REDIS_URL;
    const run = spawnSync(process.execPath, ['dist/main.js'], {
      cwd: apiRoot,
      env,
      encoding: 'utf8',
      timeout: 20_000,
    });
    assert.notEqual(run.status, 0, 'process must exit non-zero');
    assert.match(run.stderr, /KF_REDIS_URL: is required but not set/);
    // Secrets of the variables that WERE set are never echoed.
    assert.doesNotMatch(run.stderr, /placeholder/);
  });

  test('every problem is reported at once', () => {
    const err = (() => {
      try {
        loadConfig({ KF_S3_REGION: 'x' });
      } catch (e) {
        return e;
      }
    })();
    assert.ok(err instanceof ConfigError);
    for (const name of [
      'KF_DATABASE_URL',
      'KF_REDIS_URL',
      'KF_S3_ENDPOINT',
      'KF_S3_SECRET_ACCESS_KEY',
    ]) {
      assert.ok(
        err.problems.some((p) => p.startsWith(`${name}:`)),
        `${name} not reported`,
      );
    }
  });

  test('the runtime connection may not be kf_migrator or the superuser (fail closed)', () => {
    for (const user of ['kf_migrator', 'postgres']) {
      assert.throws(
        () =>
          loadConfig({ ...OFFLINE_ENV, KF_DATABASE_URL: `postgresql://${user}:x@localhost/kf` }),
        (e) => e instanceof ConfigError && e.problems.some((p) => p.startsWith('KF_DATABASE_URL:')),
      );
    }
  });

  test("'false' is false", () => {
    assert.equal(
      loadConfig({ ...OFFLINE_ENV, KF_S3_FORCE_PATH_STYLE: 'false' }).s3.forcePathStyle,
      false,
    );
    assert.equal(
      loadConfig({ ...OFFLINE_ENV, KF_S3_FORCE_PATH_STYLE: 'true' }).s3.forcePathStyle,
      true,
    );
  });
});

// ---------------------------------------------------------------------------
describe('error mapping (requirement 4, unit)', () => {
  test('unknown errors become INTERNAL_ERROR 500', () => {
    assert.deepEqual(mapException(new TypeError('x')), {
      code: 'INTERNAL_ERROR',
      status: 500,
      unexpected: true,
    });
  });

  test('no free connection is a 503 to try again, not a fault', () => {
    for (const message of [
      'timeout exceeded when trying to connect',
      'Transaction API error: Unable to start a transaction in the given time.',
    ]) {
      const mapped = mapException(new Error(message));
      assert.deepEqual([mapped.code, mapped.status], ['SERVICE_UNAVAILABLE', 503]);
      assert.ok(mapped.retryAfter > 0);
      assert.equal(mapped.unexpected, false);
    }
  });

  test('dual-status codes must name one of their two statuses', () => {
    assert.throws(() => resolveStatus('SERVICE_UNAVAILABLE'), /two statuses/);
    assert.throws(() => resolveStatus('SERVICE_UNAVAILABLE', 500), /two statuses/);
    assert.equal(new AppError('SERVICE_UNAVAILABLE', { status: 503 }).status, 503);
    // Single-status codes keep the catalog status whatever is asked.
    assert.equal(new AppError('PERMISSION_DENIED', { status: 418 }).status, 403);
  });
});

// ---------------------------------------------------------------------------
describe('HTTP behaviour (requirements 2, 4, 5; AC2)', () => {
  test('S7-QA-004: every answer says that it is data, not a page, and is not to be kept', async () => {
    for (const path of ['/health/live', '/not-there']) {
      const { headers } = await fetchJson(`${ctx.base}${path}`);
      assert.match(headers.get('content-security-policy'), /default-src 'none'/, path);
      assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(headers.get('cache-control'), 'no-store', path);
      assert.equal(headers.get('x-powered-by'), null, path);
    }
  });

  test('AC2: an unhandled exception returns RFC 7807 INTERNAL_ERROR with the logged trace_id', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/boom`);
    assert.equal(res.status, 500);
    assert.match(res.headers.get('content-type'), /^application\/problem\+json/);
    const text = await res.text();
    const body = JSON.parse(text);
    assertProblemShape(body, { code: 'INTERNAL_ERROR', status: 500 });
    assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'title', 'trace_id', 'type']);
    assert.equal(res.headers.get('x-request-id'), body.trace_id);

    // Nothing internal leaks: no message, no stack, no class name.
    for (const leak of ['hunter2', 'ECONNREFUSED', 'internal.db', 'at ', 'Error:']) {
      assert.ok(!text.includes(leak), `response leaked "${leak}"`);
    }

    await settle();
    const line = ctx.logs.lines.find((l) => l.level === 'error' && l.code === 'INTERNAL_ERROR');
    assert.ok(line, 'the unhandled exception was logged');
    assert.equal(line.trace_id, body.trace_id, 'same trace_id in the log line');
    assert.ok(line.err?.stack, 'the stack is in the log, where it belongs');
    assert.equal(line.err.message, 'connect ECONNREFUSED password=hunter2 at internal.db:5432');
  });

  test('a client-supplied X-Request-Id is reused as trace_id; a hostile one is replaced', async () => {
    const id = '0190d1d2-7b2c-7a8e-9f00-123456789abc';
    const ok = await fetchJson(`${ctx.base}/fixture/boom`, { headers: { 'X-Request-Id': id } });
    assert.equal((await ok.json()).trace_id, id);
    assert.equal(ok.headers.get('x-request-id'), id);

    const hostile = '"><script>alert(1)</script> forged=1';
    const bad = await fetchJson(`${ctx.base}/fixture/boom`, {
      headers: { 'X-Request-Id': hostile },
    });
    const body = await bad.json();
    assert.notEqual(body.trace_id, hostile);
    assert.match(body.trace_id, /^[0-9a-f-]{36}$/);
  });

  test('AppError keeps its catalog code, status and safe detail', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/conflict`);
    const body = await res.json();
    assert.equal(res.status, 409);
    assertProblemShape(body, { code: 'VERSION_CONFLICT', status: 409 });
    assert.equal(body.detail, 'The record changed since you read it.');
  });

  test('unknown route → 404 RESOURCE_NOT_FOUND, without echoing the path', async () => {
    const res = await fetchJson(`${ctx.base}/no/such/route`);
    const body = await res.json();
    assertProblemShape(body, { code: 'RESOURCE_NOT_FOUND', status: 404 });
    assert.equal(body.detail, undefined);
  });

  test('malformed JSON → 400 REQUEST_MALFORMED', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/things`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"title": ',
    });
    assertProblemShape(await res.json(), { code: 'REQUEST_MALFORMED', status: 400 });
  });

  test('validation → 422 VALIDATION_FAILED with JSON-pointer errors[], values not echoed', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/things`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'ab', count: 99, child: { first: 'Z' } }),
    });
    const body = await res.json();
    assertProblemShape(body, { code: 'VALIDATION_FAILED', status: 422 });
    const pointers = body.errors.map((e) => e.pointer).sort();
    assert.deepEqual(pointers, ['/child/first', '/count', '/title']);
    for (const item of body.errors)
      assert.deepEqual(Object.keys(item).sort(), ['code', 'message', 'pointer']);
  });

  test('whitelist strips undeclared properties; transform yields the DTO', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/things`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'abc', count: 1, child: { first: 'Zi' }, extra: 'smuggled' }),
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { data: { title: 'abc', extra: null } });
  });

  test('/health/live answers with no dependency up', async () => {
    const res = await fetchJson(`${ctx.base}/health/live`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { data: { status: 'ok' } });
  });

  test('/health/ready is 503 SERVICE_UNAVAILABLE with no dependency up, naming nothing internal', async () => {
    const res = await fetchJson(`${ctx.base}/health/ready`);
    const text = await res.text();
    assert.equal(res.status, 503);
    assertProblemShape(JSON.parse(text), { code: 'SERVICE_UNAVAILABLE', status: 503 });
    assert.ok(!text.includes('127.0.0.1') && !text.includes('ECONNREFUSED'));
  });

  test('a non-public route without credentials is 401 AUTH_REQUIRED', async () => {
    const res = await fetchJson(`${ctx.base}/fixture/guarded`);
    assertProblemShape(await res.json(), { code: 'AUTH_REQUIRED', status: 401 });
  });

  test('the Sprint 0 default resolvers: nobody is authenticated (fail closed)', () => {
    assert.equal(new NoPrincipalResolver().resolve(), null);
    const providers = AuthModule.forRoot().providers;
    const principal = providers.find((p) => p.provide === PrincipalResolver);
    assert.equal(principal.useClass, NoPrincipalResolver);
  });
});

// ---------------------------------------------------------------------------
describe('guard pipeline order (requirement 8)', () => {
  const call = async (principal) => {
    const headers = principal ? { 'x-test-principal': JSON.stringify(principal) } : {};
    const res = await fetchJson(`${ctx.base}/fixture/guarded`, { headers });
    return { status: res.status, body: await res.json() };
  };

  test('registered order is auth → rate limit → tenant context → permission → scope', () => {
    assert.deepEqual(
      GUARD_PIPELINE.map((g) => g.name),
      ['JwtAuthGuard', 'RateLimitGuard', 'TenantContextGuard', 'PermissionGuard', 'ScopeGuard'],
    );
  });

  // Each case fails EVERY later guard too; the error that wins proves who ran first.
  test('no principal → auth fails first (401 AUTH_REQUIRED)', async () => {
    const r = await call(null);
    assert.equal(r.body.code, 'AUTH_REQUIRED');
  });

  test('principal without tenant, permission or scope → tenant context fails next (RESOURCE_NOT_FOUND)', async () => {
    const r = await call({ userId: 'u1', permissions: [], scope: false });
    assert.equal(r.body.code, 'RESOURCE_NOT_FOUND');
  });

  test('tenant but no permission and no scope → permission fails next (PERMISSION_DENIED)', async () => {
    const r = await call({
      userId: 'u1',
      tenantId: 't1',
      permissions: ['child:create'],
      scope: false,
    });
    assert.equal(r.body.code, 'PERMISSION_DENIED');
  });

  test('permitted but out of scope → scope fails last (SCOPE_DENIED)', async () => {
    const r = await call({
      userId: 'u1',
      tenantId: 't1',
      permissions: ['child:read'],
      scope: false,
    });
    assert.equal(r.body.code, 'SCOPE_DENIED');
  });

  test('all four pass → 200, and the request log carries tenant_id from the principal', async () => {
    const tenantId = '0190d1d2-0000-7000-8000-00000000000a';
    const r = await call({ userId: 'u1', tenantId, permissions: ['child:read'], scope: true });
    assert.equal(r.status, 200);
    await settle(); // the completion line is written on the response 'finish' event
    const line = ctx.logs.lines.find(
      (l) => l.tenant_id === tenantId && l.req?.path?.endsWith('/fixture/guarded'),
    );
    assert.ok(line, 'completion log line enriched with tenant_id');
  });
});

// ---------------------------------------------------------------------------
describe('route contract assertion', () => {
  test('a route without @ApiContract refuses to boot', async () => {
    const logs = captureLogs();
    await assert.rejects(
      createApp({
        config: loadConfig(OFFLINE_ENV),
        logging: { destination: logs.stream },
        extraModules: [UndeclaredModule],
      }),
      /UndeclaredController\.oops: no @ApiContract/,
    );
  });

  const spec = {
    operationId: 'fixtureDeclaring',
    permission: 'branch:read',
    rateLimitTier: 'none',
    auditEvents: [],
    idempotency: 'optional',
    scope: 'branch',
  };
  const boot = async (declared) =>
    (
      await createApp({
        config: loadConfig(OFFLINE_ENV),
        logging: { destination: captureLogs().stream },
        extraModules: [moduleDeclaring(declared)],
      })
    ).close();

  test('IAM-002 AC2 — so does a permission that differs from the contract’s', async () => {
    await assert.rejects(
      boot({ ...spec, operationId: 'authMe' }),
      /DeclaringController\.route: enforces "branch:read", the contract says "authenticated"/,
    );
  });

  test('and a permission code without a scope', async () => {
    await assert.doesNotReject(boot(spec));
    await assert.rejects(boot({ ...spec, scope: undefined }), /route: no scope declared/);
  });
});

// ---------------------------------------------------------------------------
describe('log redaction (requirement 2)', () => {
  test('credentials and child PII are censored at any depth', () => {
    const logs = captureLogs();
    const params = pinoParams(loadConfig(OFFLINE_ENV));
    const [options] = Array.isArray(params.pinoHttp) ? params.pinoHttp : [params.pinoHttp];
    const logger = pino(options, logs.stream);
    logger.info(
      {
        req: { headers: { authorization: 'Bearer eyJ.secret', cookie: 'kf_rt=abc' } },
        child: {
          id: 'c-1',
          firstName: 'Mariam',
          date_of_birth: '2022-01-02',
          medical: { allergies: ['peanut'] },
        },
        guardian: { phone: '+201000000000' },
        meta: { deeper: { still: { email: 'parent@example.com', 'medical-notes': 'asthma' } } },
        count: 3,
      },
      'redaction probe',
    );
    const text = JSON.stringify(logs.lines);
    for (const secret of [
      'eyJ.secret',
      'kf_rt=abc',
      'Mariam',
      '2022-01-02',
      'peanut',
      '+201000000000',
      'parent@example.com',
      'asthma',
    ]) {
      assert.ok(!text.includes(secret), `"${secret}" reached the log`);
    }
    const [line] = logs.lines;
    assert.equal(line.child.id, 'c-1', 'non-PII fields survive');
    assert.equal(line.count, 3);
    assert.equal(line.child.firstName, '[REDACTED]');
  });

  test('redactDeep handles cycles and arrays', () => {
    const a = { list: [{ email: 'x@y.z' }] };
    a.self = a;
    assert.deepEqual(redactDeep(a), { list: [{ email: '[REDACTED]' }], self: '[CIRCULAR]' });
  });

  test('request logs carry the path but never the query string (?q= is a name search)', async () => {
    await fetchJson(`${ctx.base}/fixture/conflict?q=Mariam&phone=01009998877`);
    await settle();
    const text = JSON.stringify(ctx.logs.lines);
    assert.ok(text.includes('/fixture/conflict'));
    assert.ok(!text.includes('Mariam') && !text.includes('01009998877'));
  });
});

// ---------------------------------------------------------------------------
describe('OpenAPI parity (requirement 6, AC3)', () => {
  let document;
  const contract = readContractOperations();
  before(async () => {
    const app = await createApp({
      config: loadConfig(OFFLINE_ENV),
      logging: { destination: captureLogs().stream },
    });
    await app.init();
    document = buildOpenApiDocument(app);
    await app.close();
  });

  test('the generated spec carries the custom extensions', () => {
    const op = document.paths['/health/ready'].get;
    assert.equal(op.operationId, 'healthReady');
    assert.equal(op['x-permission-code'], 'public');
    assert.equal(op['x-rate-limit-tier'], 'none');
    assert.deepEqual(op['x-audit-events'], []);
    assert.equal(op['x-idempotency'], 'optional');
    assert.deepEqual(op.security, []);
  });

  test('and diffs clean against @kf/contracts', () => {
    const diff = diffAgainstContract(document, contract);
    assert.deepEqual(diff.failures, []);
    assert.deepEqual(
      [...diff.matched, ...diff.pending].sort(),
      readContractOperations()
        .map((op) => op.operationId)
        .sort(),
    );
    for (const id of ['healthLive', 'healthReady', 'authRefresh'])
      assert.ok(diff.matched.includes(id), id);
  });

  test('the reader found a path for every contract operation', () => {
    assert.equal(contract.find((o) => o.operationId === 'authLogin')?.path, '/auth/login');
    assert.equal(contract.find((o) => o.operationId === 'healthLive')?.path, '/health/live');
  });

  test('the diff fails on a changed extension, a moved path and an undeclared operation', () => {
    const tampered = globalThis.structuredClone(document);
    tampered.paths['/health/ready'].get['x-permission-code'] = 'child:read';
    tampered.paths['/health/alive'] = tampered.paths['/health/live'];
    delete tampered.paths['/health/live'];
    tampered.paths['/secret'] = { get: { operationId: 'secretBackdoor' } };
    const { failures } = diffAgainstContract(tampered, contract);
    assert.ok(failures.some((f) => f.includes('healthReady: x-permission-code')));
    assert.ok(failures.some((f) => f.includes('healthLive: path')));
    assert.ok(
      failures.some(
        (f) => f.includes('secretBackdoor') && f.includes('not defined in @kf/contracts'),
      ),
    );
  });
});
