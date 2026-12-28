/**
 * The access token, in memory only. The refresh token is an httpOnly cookie
 * that script cannot read (API Contract §7), so a reload starts with no token
 * and the first 401 fetches one.
 *
 * SKELETON. `/auth/refresh` is implemented by KF-S1-IAM-*; until then a refresh
 * finds no session and the caller sees the original 401.
 */
export interface AccessTokens {
  get(): string | null | Promise<string | null>;
  /**
   * Returns a token newer than `stale`, or null when there is no session.
   * Concurrent callers share one refresh: a second use of the same refresh
   * token would revoke the whole session.
   */
  refresh(stale: string | null): Promise<string | null>;
}

export function createAccessTokens(fetchToken: () => Promise<string | null>): AccessTokens & {
  set(token: string | null): void;
} {
  let current: string | null = null;
  let pending: Promise<string | null> | null = null;

  return {
    get: () => current,
    set: (token) => {
      current = token;
    },
    refresh: async (stale) => {
      if (current !== null && current !== stale) return current;
      pending ??= fetchToken()
        .catch(() => null)
        .then((token) => (current = token))
        .finally(() => {
          pending = null;
        });
      return pending;
    },
  };
}
