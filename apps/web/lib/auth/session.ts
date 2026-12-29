/**
 * The signed-in session of this browser tab (Blueprint §2, Design §16).
 *
 * Module state, because the token must survive a move from the sign-in page to
 * a surface. Only browser code writes it: the server renders with it empty.
 */
import type { RequestBodyOf, ResponseBodyOf } from '@kf/contracts';
import { DEFAULT_LOCALE } from '@kf/i18n';
import { createStore } from 'zustand/vanilla';
import { createApi } from '../api/client';
import { ApiError } from '../api/error';
import { clearPersisted } from '../api/persist';
import { createAccessTokens } from '../api/tokens';
import { clearRosters } from '../attendance/roster';
import { forgetGateLock } from '../gate/lock';
import { PAGE_CACHE } from '../offline/pages';
import { stopPush } from '../push/browser';
import {
  browserCookie,
  browserSession,
  encodeSession,
  forgetSession,
  rememberSession,
  type SessionHint,
} from '../session';
import { isRole } from '../surfaces';
import { LOGIN_PATH, loginHere } from './paths';

export type CurrentUser = ResponseBodyOf<'/auth/me', 'get'>['data'];
export type Credentials = RequestBodyOf<'/auth/login', 'post'>;

interface AuthState {
  /** From `/auth/me`. Null until the first answer. */
  readonly user: CurrentUser | null;
  /** The session ended under an open page. Calls wait for a new sign-in. */
  readonly expired: boolean;
}

export const authState = createStore<AuthState>(() => ({ user: null, expired: false }));

/** The browser calls this origin; `proxy.ts` forwards it to the API. */
export const apiBaseUrl = (): string =>
  `${typeof window === 'undefined' ? '' : window.location.origin}/api/v1`;

const LOCK = 'kf-session';
const CHANNEL = 'kf-session';

/** The page is on its way out, so whoever waits for this must not see a failure. */
const leaving = (): Promise<never> => new Promise(() => undefined);

/** Sign-in calls. Unlike the surfaces' client, a lost session does not open the dialog. */
const direct = () =>
  createApi({
    baseUrl: apiBaseUrl(),
    // Nothing here shows the API's own text, so the language does not matter.
    language: DEFAULT_LOCALE,
    tokens: { ...tokens, refresh: requestToken },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      // Double submit for the calls that the refresh cookie authenticates (API Contract §7).
      const csrf = browserCookie('kf_csrf');
      if (csrf) headers.set('X-CSRF-Token', csrf);
      return fetch(input, { ...init, headers });
    },
  });

/** One tab refreshes at a time: two uses of one refresh cookie look like theft. */
const exclusively = async <T>(work: () => Promise<T>): Promise<T> =>
  'locks' in navigator ? await navigator.locks.request(LOCK, work) : work();

const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : null);

/** The user id inside an access token. Read, not verified: the API does that. */
export function subjectOf(token: string): string | null {
  try {
    const payload = token.split('.')[1] ?? '';
    const { sub } = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as {
      sub?: unknown;
    };
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

/** A new access token, or null when the session is over. */
async function requestToken(): Promise<string | null> {
  const refresh = () => direct().request('post', '/auth/refresh');
  try {
    const { data } = await exclusively(() =>
      refresh().catch((error: unknown) => {
        // Another client rotated the cookie at the same moment. The new one is already here.
        if (statusOf(error) === 409) return refresh();
        throw error;
      }),
    );
    const known = authState.getState().user?.id;
    const subject = subjectOf(data.access_token);
    if (known && subject && subject !== known) {
      // Someone else signed in from another tab. This page shows the wrong person's work.
      window.location.replace('/');
      return await leaving();
    }
    return data.access_token;
  } catch (error) {
    if (statusOf(error) === 401) return null;
    throw error;
  }
}

let resume: ((token: string) => void) | null = null;

function signInAgain(): Promise<string> {
  // Without a known user the page has just opened, so there is no work to protect.
  if (!authState.getState().user) {
    window.location.assign(loginHere());
    return leaving();
  }
  authState.setState({ expired: true });
  return new Promise((resolve) => {
    resume = resolve;
  });
}

export const tokens = createAccessTokens(async () => (await requestToken()) ?? signInAgain());

/** Pages and answers kept for offline use. Unsent events stay: they are somebody's work. */
async function clearDevice(): Promise<void> {
  // The next person here must not get this one's notifications.
  await stopPush();
  forgetGateLock();
  await Promise.all([
    'caches' in window ? caches.delete(PAGE_CACHE) : undefined,
    clearPersisted(),
    clearRosters(),
  ]);
}

/** Records who `/auth/me` says this is. Null when none of the roles can sign in here. */
export async function adopt(user: CurrentUser): Promise<SessionHint | null> {
  const roles = [...new Set(user.roles.map(({ role }) => role).filter(isRole))];
  if (roles.length === 0) return null;
  const session = { userId: user.id, roles };
  const previous = browserSession();
  if (previous && previous.userId !== user.id) await clearDevice();
  if (!previous || encodeSession(previous) !== encodeSession(session)) rememberSession(session);
  authState.setState({ user });
  return session;
}

async function begin(token: string): Promise<SessionHint | null> {
  const before = authState.getState();
  tokens.set(token);
  const { data: user } = await direct().request('get', '/auth/me');
  const session = await adopt(user);

  if (session && before.expired) {
    if (before.user?.id !== user.id) {
      window.location.replace('/');
      return leaving();
    }
    authState.setState({ expired: false });
    resume?.(token);
    resume = null;
  }
  return session;
}

/** The password was right, and the account needs a second factor (platform staff). */
export interface Challenge {
  readonly token: string;
  /** For the authenticator app of an account that has none yet. */
  readonly setup: ResponseBodyOf<'/auth/mfa/enroll', 'post'>['data'] | null;
}
/** Null when none of the account's roles can sign in here. */
export type SignInResult = SessionHint | Challenge | null;
export const isChallenge = (result: SignInResult): result is Challenge =>
  result !== null && 'setup' in result;

async function afterPassword(
  data: ResponseBodyOf<'/auth/login', 'post'>['data'],
): Promise<SignInResult> {
  if ('access_token' in data) return begin(data.access_token);
  const { mfa_token: token, mfa_step: step } = data;
  if (step === 'verify') return { token, setup: null };
  // Asked for once, here: each call makes a new secret and spoils the one before.
  const enrolled = await direct().request('post', '/auth/mfa/enroll', {
    body: { mfa_token: token },
  });
  return { token, setup: enrolled.data };
}

export async function signIn(credentials: Credentials): Promise<SignInResult> {
  const { data } = await direct().request('post', '/auth/login', { body: credentials });
  return afterPassword(data);
}

export interface SecondFactorResult {
  /** Once, after the app was set up. */
  readonly recoveryCodes: readonly string[] | null;
  /** Opens the page. Later than the answer, because the recovery codes must be seen first. */
  readonly begin: () => Promise<SessionHint | null>;
}

export async function giveSecondFactor(
  { token }: Challenge,
  code: string,
): Promise<SecondFactorResult> {
  const { data } = await direct().request('post', '/auth/mfa/verify', {
    body: { mfa_token: token, code },
  });
  return { recoveryCodes: data.recovery_codes ?? null, begin: () => begin(data.access_token) };
}

/** Activates an invited account, which signs in as a password does. */
export async function acceptInvitation(
  body: RequestBodyOf<'/auth/invitations/accept', 'post'>,
): Promise<SignInResult> {
  const { data } = await direct().request('post', '/auth/invitations/accept', { body });
  return afterPassword(data);
}

/** Succeeds whether or not the address has an account. */
export const requestPasswordReset = (email: string) =>
  direct().request('post', '/auth/password/forgot', { body: { email } });

/** Ends every session of the account, so the user signs in again afterwards. */
export const resetPassword = (body: RequestBodyOf<'/auth/password/reset', 'post'>) =>
  direct().request('post', '/auth/password/reset', { body });

/** Ends the session on the server first: if that fails, the user is still signed in. */
export async function signOut(): Promise<void> {
  try {
    await direct().request('post', '/auth/logout');
  } catch (error) {
    if (statusOf(error) !== 401) throw error;
  }
  forgetSession();
  await clearDevice();
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
  // A full load, so nothing of this session stays in memory.
  window.location.assign(LOGIN_PATH);
}

/** Signing out in one tab signs out the others. Returns the function that stops listening. */
export function followSignOut(): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = () => window.location.assign(LOGIN_PATH);
  return () => channel.close();
}
