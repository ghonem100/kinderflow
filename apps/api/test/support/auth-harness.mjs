/**
 * The real app against a scratch database and a private Redis database, with the
 * helpers the auth suites share: make a user, sign in, call an endpoint.
 */
import 'reflect-metadata';

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

import { Controller, Get, Module, Req } from '@nestjs/common';
import { Redis } from 'ioredis';

import { SessionService } from '../../dist/modules/iam/application/session.service.js';
import { codeAt } from '../../dist/modules/iam/domain/totp.js';
import { AccountRepository } from '../../dist/modules/iam/infrastructure/account.repository.js';
import { ApiContract } from '../../dist/shared-kernel/auth/api-contract.decorator.js';
import { kfContext } from '../../dist/shared-kernel/auth/principal.js';
import { runWithAuditContext } from '../../dist/shared-kernel/audit/audit-context.js';
import { PrismaService } from '../../dist/shared-kernel/database/prisma.service.js';
import { uniq } from '../isolation/coverage.mjs';
import { scratchDatabase, withClient } from '../isolation/db.mjs';
import { decorate, OFFLINE_ENV, startApp } from './app-harness.mjs';

/** Database 15, so that a run never touches the dev stack's keys. */
const REDIS_URL = `redis://localhost:${process.env.KF_REDIS_PORT ?? '6379'}/15`;

/** Echoes the principal the guards built. */
class WhoAmIController {
  whoami(req) {
    const { permissions, ...principal } = kfContext(req).principal;
    return { data: { ...principal, permissions: [...permissions] } };
  }
}
decorate(
  [
    Get('whoami'),
    ApiContract({
      operationId: 'fixtureWhoAmI',
      permission: 'authenticated',
      rateLimitTier: 'RL-B',
      auditEvents: [],
      idempotency: 'optional',
    }),
  ],
  WhoAmIController.prototype,
  'whoami',
);
Req()(WhoAmIController.prototype, 'whoami', 0);
decorate([Controller('fixture')], WhoAmIController);
export class AuthFixtureModule {}
decorate([Module({ controllers: [WhoAmIController] })], AuthFixtureModule);

function jarOf(res) {
  const jar = {};
  for (const cookie of res.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie);
    if (name === 'kf_refresh') jar.refresh = value;
    if (name === 'kf_csrf') jar.csrf = value;
  }
  return jar;
}

/** `database`: one the caller made and will drop, instead of a scratch one. */
export function authHarness({ database } = {}) {
  const db = database ?? scratchDatabase('kf_auth');
  const redis = new Redis(REDIS_URL, { lazyConnect: true });
  const kf = {
    app: undefined,
    base: undefined,
    logs: undefined,
    /** What the app was started with. */
    env: undefined,
    redis,

    async start(extraModules = [], env = {}) {
      if (!database) {
        await db.create();
        db.migrateAndSeed();
      }
      await redis.connect();
      await redis.flushdb();
      kf.env = {
        ...OFFLINE_ENV,
        KF_DATABASE_URL: db.urls.api,
        KF_REDIS_URL: REDIS_URL,
        KF_TRUSTED_PROXY_HOPS: '1',
        KF_QUEUE_PREFIX: `kf:${uniq('test')}`,
        KF_SMTP_PORT: process.env.KF_MAILPIT_SMTP_PORT ?? '1025',
        ...env,
      };
      Object.assign(kf, await startApp({ env: kf.env, extraModules }));
    },
    async stop() {
      await kf.app?.close();
      if (redis.status === 'ready') await redis.flushdb();
      redis.disconnect();
      if (!database) await db.drop();
    },

    /** As the superuser: for arranging a state and for looking, never for proving access. */
    sql: (text, values) =>
      withClient(db.urls.super(), async (c) => (await c.query(text, values)).rows),
    inTenant: (tenantId, fn) =>
      kf.app
        .get(PrismaService)
        .unitOfWork(tenantId, () =>
          runWithAuditContext({ actorId: null, traceId: 'test', ip: null }, fn),
        ),
    auditRows: (tenantId, action) =>
      kf.sql(
        'SELECT * FROM audit_log WHERE tenant_id IS NOT DISTINCT FROM $1 AND action = $2 ORDER BY chain_seq',
        [tenantId, action],
      ),

    async tenant({ status = 'ACTIVE', slug = uniq('org') } = {}) {
      const id = randomUUID();
      await kf.sql(
        `INSERT INTO organizations (id, slug, name_ar, name_en, status, updated_at)
         VALUES ($1, $2, 'حضانة', 'Nursery', $3, now())`,
        [id, slug, status],
      );
      return { id, slug };
    },
    async settings(tenantId) {
      await kf.sql(
        `INSERT INTO tenant_settings (tenant_id, locale, timezone, quiet_hours_start, quiet_hours_end,
                                      billing_cycle_day, retention_years, updated_at)
         VALUES ($1, 'ar-EG', 'Africa/Cairo', '20:00', '08:00', 1, 5, now())`,
        [tenantId],
      );
    },
    /** `tenantId: null` makes platform staff; leaving it out makes a tenant. */
    async user({ tenantId, role = 'OWNER', status = 'ACTIVE', email, passwordHash } = {}) {
      const tenant = tenantId === undefined ? (await kf.tenant()).id : tenantId;
      const user = {
        id: randomUUID(),
        tenantId: tenant,
        email: email ?? `${uniq('user')}@example.test`,
      };
      await kf.sql(
        `INSERT INTO users (id, tenant_id, email, full_name, status, password_hash, updated_at)
         VALUES ($1, $2, $3, 'Mona', $4, $5, now())`,
        [
          user.id,
          tenant,
          user.email,
          status,
          passwordHash ?? (status === 'INVITED' ? null : 'unusable'),
        ],
      );
      if (role) await kf.grant(user, role);
      return user;
    },
    async branch(tenantId) {
      const [{ id }] = await kf.sql(
        `INSERT INTO branches (tenant_id, name_ar, name_en, timezone, closing_time, updated_at)
         VALUES ($1, 'فرع', 'Branch', 'Africa/Cairo', '16:00', now()) RETURNING id`,
        [tenantId],
      );
      return id;
    },
    async classroom(tenantId, branchId) {
      const [{ id }] = await kf.sql(
        `INSERT INTO classrooms (tenant_id, branch_id, name_ar, name_en, capacity, age_min_months,
                                 age_max_months, status, updated_at)
         VALUES ($1, $2, 'فصل', 'Classroom', 12, 24, 36, 'ACTIVE', now()) RETURNING id`,
        [tenantId, branchId],
      );
      return id;
    },
    async grant(user, role, { branchId = null, classroomId = null } = {}) {
      const rows = await kf.sql(
        `INSERT INTO user_roles (tenant_id, user_id, role_id, branch_id, classroom_id, updated_at)
         SELECT $1, $2, id, $4, $5, now() FROM roles WHERE code = $3 RETURNING id`,
        [user.tenantId, user.id, role, branchId, classroomId],
      );
      assert.equal(rows.length, 1, `role ${role}`);
      return rows[0].id;
    },

    csrfFor: (sessionId) => createHash('sha256').update(`kf-csrf:${sessionId}`).digest('hex'),
    /** Opens a session without going through the login endpoint. */
    async signIn(user) {
      const session = await kf.inTenant(user.tenantId, async () => {
        const account = await kf.app.get(AccountRepository).find(user.id);
        const device = { fingerprint: 'f'.repeat(64), label: 'Test', ip: null };
        return kf.app.get(SessionService).open(account, device);
      });
      return {
        access: session.accessToken,
        refresh: session.refreshToken,
        csrf: kf.csrfFor(session.sessionId),
        sessionId: session.sessionId,
      };
    },
    /** The code an authenticator app shows now, or `steps` codes later. */
    codeOf: (secret, steps = 0) => codeAt(secret, Math.floor(Date.now() / 30_000) + steps),
    /** Sets up an authenticator app with the challenge that a password got. */
    async enrollApp({ mfa_token }) {
      const { body } = await kf.post('/auth/mfa/enroll', { body: { mfa_token } });
      const { secret, otpauth_url } = body.data;
      const res = await kf.post('/auth/mfa/verify', {
        body: { mfa_token, code: kf.codeOf(secret) },
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return { secret, otpauth_url, res, ...res.body.data };
    },
    /** Moves a session's past further back. */
    age: (jar, interval) =>
      kf.sql(
        `UPDATE refresh_token_families
            SET created_at = created_at - $2::interval,
                rotated_at = rotated_at - $2::interval,
                expires_at = expires_at - $2::interval,
                absolute_expires_at = absolute_expires_at - $2::interval
          WHERE id = $1`,
        [jar.sessionId, interval],
      ),
    clearRateLimits: async () => {
      const keys = await redis.keys('kf:ratelimit:*');
      if (keys.length) await redis.del(keys);
    },
    /** What is kept for a request that comes twice. */
    forgetReplies: async () => {
      const keys = await redis.keys('kf:*idempotency:*');
      if (keys.length) await redis.del(keys);
    },
    forgetSessions: async () => {
      const keys = await redis.keys('kf:*session:*');
      if (keys.length) await redis.del(keys);
    },

    /** The emails Mailpit holds for an address, newest first, once there are `count`. */
    async mail(to, count = 1) {
      const mailpit = `http://localhost:${process.env.KF_MAILPIT_UI_PORT ?? '8025'}/api/v1`;
      const json = async (url) => (await globalThis.fetch(url)).json();
      for (let tries = 0; ; tries += 1) {
        const query = encodeURIComponent(`to:"${to}"`);
        const { messages } = await json(`${mailpit}/search?query=${query}`);
        if (messages.length >= count)
          return Promise.all(messages.map(({ ID }) => json(`${mailpit}/message/${ID}`)));
        assert.ok(tries < 50, `${messages.length} of ${count} emails to ${to} arrived`);
        await delay(100);
      }
    },

    async request(method, path, { body, token, jar = {}, headers = {} } = {}) {
      const res = await globalThis.fetch(`${kf.base}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(jar.refresh ? { cookie: `theme=dark; kf_refresh=${jar.refresh}` } : {}),
          ...(jar.csrf ? { 'x-csrf-token': jar.csrf } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      return {
        status: res.status,
        headers: res.headers,
        body: text ? JSON.parse(text) : undefined,
        jar: jarOf(res),
      };
    },
    get: (path, options) => kf.request('GET', path, options),
    post: (path, options) => kf.request('POST', path, options),
    patch: (path, options) => kf.request('PATCH', path, options),
    put: (path, options) => kf.request('PUT', path, options),
    delete: (path, options) => kf.request('DELETE', path, options),
  };
  return kf;
}
