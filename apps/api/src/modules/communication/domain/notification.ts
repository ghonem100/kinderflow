/** Which notifications a person gets, and where they lead (KF-S5-NOTIF-002, -004). */
import type { NotificationCategory, NotificationChannel } from '@kf/contracts';

export interface Choice {
  readonly category: NotificationCategory;
  readonly channel: NotificationChannel;
  readonly enabled: boolean;
}

/** By email only what cannot wait for the next time that somebody opens the app. */
const BY_EMAIL: readonly NotificationCategory[] = [
  'SAFETY',
  'INCIDENTS',
  'ANNOUNCEMENTS',
  'BILLING',
];

/** Nobody switches a safety alert off (BR-01, BR-14). */
export const isLocked = (category: NotificationCategory): boolean => category === 'SAFETY';

/** Until the person chooses. The same for every role. An SMS costs money, so it is asked for. */
function isOnByDefault(category: NotificationCategory, channel: NotificationChannel): boolean {
  if (channel === 'EMAIL') return BY_EMAIL.includes(category);
  return channel !== 'SMS';
}

export function isOn(
  category: NotificationCategory,
  channel: NotificationChannel,
  choices: readonly Choice[],
): boolean {
  if (isLocked(category)) return true;
  const choice = choices.find((it) => it.category === category && it.channel === channel);
  return choice?.enabled ?? isOnByDefault(category, channel);
}

/** The inbox of the app that the roles of this person open. */
export function inboxOf(roles: readonly string[]): string {
  if (roles.some((role) => role !== 'TEACHER' && role !== 'PARENT')) return '/console/inbox';
  return roles.includes('TEACHER') ? '/teacher/inbox' : '/parent/inbox';
}

const PUSH_SERVICES = [
  'fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.apple.com',
];

/**
 * The server sends requests to this address, and a browser names it. Only the services of
 * the browsers are allowed, or the server could be made to call anything.
 */
export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return (
    protocol === 'https:' &&
    port === '' &&
    username === '' &&
    password === '' &&
    PUSH_SERVICES.some((it) => (it.startsWith('.') ? hostname.endsWith(it) : hostname === it))
  );
}
