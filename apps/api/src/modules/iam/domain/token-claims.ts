/**
 * What each signed token says (RBAC §1.2).
 *
 * `tid` is the sole source of tenant context. That holds before login too: a
 * refresh cookie or an emailed link names its tenant inside the signature, so
 * nothing a client can edit ever chooses one. Platform staff have no tenant, and
 * their tokens carry `tid: null` rather than leaving it out.
 */
import type { ScopeBinding } from '../../../shared-kernel/auth/scope.ts';

/** The access token: the claims of RBAC §1.2 and `rdo`. Permissions are not in it. */
export interface AccessClaims {
  readonly sub: string;
  readonly tid: string | null;
  readonly rls: readonly string[];
  readonly scp: readonly ScopeBinding[];
  /** The session, which is also the refresh-token family. */
  readonly jti: string;
  /** Permissions version. Stale as soon as the user's roles change. */
  readonly ver: number;
  /** Read only: a guardian of a suspended nursery (KF-S7-PLAT-001). */
  readonly rdo?: true | undefined;
}

/** One use only: the family stores the hash of the token that is current. */
export interface RefreshClaims {
  readonly sub: string;
  readonly tid: string | null;
  readonly jti: string;
  /** Rotation counter, and what makes each token of a family different. */
  readonly gen: number;
}

/** An emailed link. The user row stores the hash of the one outstanding link. */
export interface LinkClaims {
  readonly sub: string;
  readonly tid: string | null;
  readonly nonce: string;
}

/** A right password that still needs the second factor. Opens nothing by itself. */
export interface MfaClaims {
  readonly sub: string;
  readonly tid: string | null;
  /** Fingerprint of the password hash it was given for. */
  readonly pwd: string;
}

export interface TokenClaims {
  readonly access: AccessClaims;
  readonly refresh: RefreshClaims;
  readonly invite: LinkClaims;
  readonly reset: LinkClaims;
  readonly mfa: MfaClaims;
}
export type TokenKind = keyof TokenClaims;
