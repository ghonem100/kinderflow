/**
 * What each signed token says (RBAC §1.2).
 *
 * `tid` is the sole source of tenant context. That holds before login too: a
 * refresh cookie or an emailed link names its tenant inside the signature, so
 * nothing a client can edit ever chooses one. Platform staff have no tenant, and
 * their tokens carry `tid: null` rather than leaving it out.
 */
export type ScopeLevel = 'tenant' | 'branch' | 'classroom' | 'own-children' | 'platform';

export interface ScopeBinding {
  readonly level: ScopeLevel;
  /** The branch or classroom; absent for the levels that name nothing. */
  readonly id?: string | undefined;
}

/** The access token: exactly the claims of RBAC §1.2. Permissions are not in it. */
export interface AccessClaims {
  readonly sub: string;
  readonly tid: string | null;
  readonly rls: readonly string[];
  readonly scp: readonly ScopeBinding[];
  /** The session, which is also the refresh-token family. */
  readonly jti: string;
  /** Permissions version. Stale as soon as the user's roles change. */
  readonly ver: number;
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

export interface TokenClaims {
  readonly access: AccessClaims;
  readonly refresh: RefreshClaims;
  readonly invite: LinkClaims;
  readonly reset: LinkClaims;
}
export type TokenKind = keyof TokenClaims;
