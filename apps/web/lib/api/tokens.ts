/**
 * The access token, in memory only. The refresh token is an httpOnly cookie
 * that script cannot read (API Contract §7), so a reload starts with no token
 * and the first call fetches one.
 */
export interface AccessTokens {
  get(): string | null;
  set(token: string | null): void;
  /**
   * Returns a token newer than `stale`, or null when there is no session.
   * Rejects when the answer is unknown, for example without a network.
   * Concurrent callers share one refresh: a second use of the same refresh
   * token would revoke the whole session.
   */
  refresh(stale: string | null): Promise<string | null>;
}

export function createAccessTokens(fetchToken: () => Promise<string | null>): AccessTokens {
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
        .then((token) => (current = token))
        .finally(() => {
          pending = null;
        });
      return pending;
    },
  };
}
