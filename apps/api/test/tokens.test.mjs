/** KF-S1-AUTH-004 — token issuance and verification. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync, randomUUID } from 'node:crypto';

import { decodeJwt, decodeProtectedHeader } from 'jose';

import { TokenService } from '../dist/modules/iam/application/token.service.js';
import { loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';

const rsa = () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const b64 = (key, type) => Buffer.from(key.export({ type, format: 'pem' })).toString('base64');
  return { private: b64(privateKey, 'pkcs8'), public: b64(publicKey, 'spki') };
};
const serviceFor = (env) => new TokenService(loadConfig({ ...OFFLINE_ENV, ...env }));

const KEY = rsa();
const tokens = serviceFor({ KF_JWT_PRIVATE_KEY: KEY.private });
const CLAIMS = {
  sub: randomUUID(),
  tid: randomUUID(),
  rls: ['BRANCH_MANAGER'],
  scp: [{ level: 'branch', id: randomUUID() }],
  jti: randomUUID(),
  ver: 3,
};

test('AC3 — the access token carries exactly the RBAC §1.2 claims', async () => {
  const token = await tokens.issue('access', CLAIMS, 900);
  const { iat, exp, ...claims } = decodeJwt(token);
  assert.deepEqual(claims, CLAIMS);
  assert.equal(exp - iat, 900);
  const header = decodeProtectedHeader(token);
  assert.equal(header.alg, 'RS256');
  assert.ok(header.kid);

  const result = await tokens.verify('access', token);
  assert.deepEqual(result.claims, CLAIMS);
});

test('AC2 — a tampered token, a foreign key and "alg: none" are refused', async () => {
  const token = await tokens.issue('access', CLAIMS, 900);
  const [header, , signature] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...decodeJwt(token), rls: ['OWNER'] }));
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url');
  const foreign = await serviceFor({ KF_JWT_PRIVATE_KEY: rsa().private }).issue(
    'access',
    CLAIMS,
    900,
  );
  for (const bad of [
    `${header}.${forged.toString('base64url')}.${signature}`,
    `${none}.${forged.toString('base64url')}.`,
    foreign,
    'not-a-token',
    '',
  ])
    assert.deepEqual(await tokens.verify('access', bad), { ok: false, reason: 'invalid' });
});

test('an expired token is told apart from a bad one', async () => {
  const token = await tokens.issue('access', CLAIMS, -1);
  assert.deepEqual(await tokens.verify('access', token), { ok: false, reason: 'expired' });
});

test('one kind of token is never accepted as another', async () => {
  const { sub, tid, jti } = CLAIMS;
  const issued = {
    access: await tokens.issue('access', CLAIMS, 900),
    refresh: await tokens.issue('refresh', { sub, tid, jti, gen: 1 }, 900),
    invite: await tokens.issue('invite', { sub, tid, nonce: 'n'.repeat(16) }, 900),
    reset: await tokens.issue('reset', { sub, tid, nonce: 'n'.repeat(16) }, 900),
  };
  for (const [kind, token] of Object.entries(issued))
    for (const as of Object.keys(issued))
      assert.equal((await tokens.verify(as, token)).ok, as === kind, `${kind} as ${as}`);
});

test('platform staff have tid null', async () => {
  const token = await tokens.issue('access', { ...CLAIMS, tid: null }, 900);
  assert.equal((await tokens.verify('access', token)).claims.tid, null);
});

test('a retired key still verifies and no longer signs', async () => {
  const old = await tokens.issue('access', CLAIMS, 900);
  const rotated = serviceFor({
    KF_JWT_PRIVATE_KEY: rsa().private,
    KF_JWT_RETIRED_PUBLIC_KEYS: KEY.public,
  });
  assert.equal((await rotated.verify('access', old)).ok, true);
  const fresh = await rotated.issue('access', CLAIMS, 900);
  assert.notEqual(decodeProtectedHeader(fresh).kid, decodeProtectedHeader(old).kid);
  assert.equal((await tokens.verify('access', fresh)).ok, false);
});

test('production refuses to start without a key, and never prints a bad one', () => {
  for (const NODE_ENV of ['staging', 'production'])
    assert.throws(
      () => loadConfig({ ...OFFLINE_ENV, NODE_ENV }),
      /KF_JWT_PRIVATE_KEY: is required/,
    );
  assert.doesNotThrow(() => loadConfig({ ...OFFLINE_ENV, KF_JWT_PRIVATE_KEY: '' }));
  const notAKey = Buffer.from('not a key').toString('base64');
  assert.throws(
    () => loadConfig({ ...OFFLINE_ENV, KF_JWT_PRIVATE_KEY: notAKey }),
    (error) =>
      /KF_JWT_PRIVATE_KEY: must be base64/.test(error.message) && !error.message.includes(notAKey),
  );
});
