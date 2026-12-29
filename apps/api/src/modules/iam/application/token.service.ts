/**
 * Issues and verifies every signed token (KF-S1-AUTH-004; SAD §5.1).
 *
 * RS256. The key id in the header is the key's own thumbprint, so rotation needs
 * no bookkeeping: sign with the new key, and keep the old PUBLIC key in
 * `KF_JWT_RETIRED_PUBLIC_KEYS` until the last token it signed has expired.
 *
 * Each kind has its own `typ` header, checked on verification. Without that a
 * refresh token, which lives for weeks, would be accepted as an access token.
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { calculateJwkThumbprint, errors, exportJWK, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import type { TokenClaims, TokenKind } from '../domain/token-claims.ts';

const ALG = 'RS256';

const TYP: Record<TokenKind, string> = {
  access: 'at+jwt',
  refresh: 'kf-refresh+jwt',
  invite: 'kf-invite+jwt',
  reset: 'kf-reset+jwt',
  mfa: 'kf-mfa+jwt',
};

const base = z.object({ sub: z.uuid(), tid: z.uuid().nullable() });
const link = base.extend({ nonce: z.string().min(16) });
const SCHEMAS = {
  access: base.extend({
    rls: z.array(z.string()),
    scp: z.array(
      z.object({
        level: z.enum(['tenant', 'branch', 'classroom', 'own-children', 'platform']),
        id: z.uuid().optional(),
      }),
    ),
    jti: z.uuid(),
    ver: z.number().int().positive(),
    rdo: z.literal(true).optional(),
  }),
  refresh: base.extend({ jti: z.uuid(), gen: z.number().int().positive() }),
  invite: link,
  reset: link,
  mfa: base.extend({ pwd: z.string().min(1) }),
} satisfies { [K in TokenKind]: z.ZodType<TokenClaims[K]> };

export type TokenVerification<K extends TokenKind> =
  | { readonly ok: true; readonly claims: TokenClaims[K]; readonly expiresAt: Date }
  | { readonly ok: false; readonly reason: 'expired' | 'invalid' };

interface KeyRing {
  readonly kid: string;
  readonly privateKey: KeyObject;
  readonly publicKeys: ReadonlyMap<string, KeyObject>;
}

const thumbprint = async (key: KeyObject): Promise<string> =>
  calculateJwkThumbprint(await exportJWK(key));

async function loadKeyRing(config: AppConfig['jwt']): Promise<KeyRing> {
  // No key outside staging and production: a throwaway pair, so a developer needs
  // no setup. Sessions then end with the process.
  const privateKey = config.privateKeyPem
    ? createPrivateKey(config.privateKeyPem)
    : generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const current = createPublicKey(privateKey);
  const kid = await thumbprint(current);
  const publicKeys = new Map([[kid, current]]);
  for (const pem of config.retiredPublicKeyPems) {
    const key = createPublicKey(pem);
    publicKeys.set(await thumbprint(key), key);
  }
  return { kid, privateKey, publicKeys };
}

@Injectable()
export class TokenService {
  private readonly ring: Promise<KeyRing>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.ring = loadKeyRing(config.jwt);
  }

  async issue<K extends TokenKind>(
    kind: K,
    claims: TokenClaims[K],
    ttlSeconds: number,
  ): Promise<string> {
    const { kid, privateKey } = await this.ring;
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ ...claims })
      .setProtectedHeader({ alg: ALG, kid, typ: TYP[kind] })
      .setIssuedAt(now)
      .setExpirationTime(now + ttlSeconds)
      .sign(privateKey);
  }

  /** Never throws for a bad token: the caller picks the error its endpoint documents. */
  async verify<K extends TokenKind>(kind: K, token: string): Promise<TokenVerification<K>> {
    const { publicKeys } = await this.ring;
    try {
      const { payload } = await jwtVerify(
        token,
        ({ kid }) => {
          const key = kid === undefined ? undefined : publicKeys.get(kid);
          if (!key) throw new errors.JWKSNoMatchingKey();
          return key;
        },
        { algorithms: [ALG], typ: TYP[kind], requiredClaims: ['exp', 'iat'] },
      );
      return {
        ok: true,
        claims: SCHEMAS[kind].parse(payload) as TokenClaims[K],
        expiresAt: new Date(payload.exp! * 1000),
      };
    } catch (error) {
      if (error instanceof errors.JWTExpired) return { ok: false, reason: 'expired' };
      if (error instanceof errors.JOSEError || error instanceof z.ZodError)
        return { ok: false, reason: 'invalid' };
      throw error;
    }
  }
}
