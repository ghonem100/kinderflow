/**
 * A stand-in for the attendance endpoints that keeps the rules the screens rely
 * on: one row per client_event_id, no two equal directions in a row (BR-11), and
 * nobody collects a child without being on the list (BR-01).
 */
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { RosterChild, RosterPickup, SyncState } from '../lib/attendance/types';
import { BRANCH_ID, problem } from './support';

const id = (n: number, kind = 'c') =>
  `0198f2c4-7d1e-7abc-8def-${kind}${String(n).padStart(11, '0')}`;
export const childId = (n: number) => id(n);
export const pickupId = (n: number) => id(n, 'd');
const ROOM = id(1, 'e');
export const MOON_ROOM = id(2, 'e');

export const pickup = (
  n: number,
  name: string,
  extra: Partial<RosterPickup> = {},
): RosterPickup => ({
  id: pickupId(n),
  full_name: name,
  relationship: 'خالة',
  national_id_masked: '••••4321',
  identity_descriptor: null,
  photo_media_id: null,
  photo_thumb_url: null,
  status: 'active',
  valid_until: null,
  ...extra,
});

export const child = (
  n: number,
  ar: string,
  en: string,
  extra: Partial<RosterChild> = {},
): RosterChild => ({
  id: childId(n),
  name: { ar, en },
  classroom_id: ROOM,
  alerts: [],
  photo_media_id: null,
  photo_thumb_url: null,
  today: { state: 'absent', last_event: null },
  pickups: [pickup(n, 'سارة سالم')],
  ...extra,
});

export const PEANUTS = {
  id: id(1, 'a'),
  category: 'ALLERGY',
  summary: 'فول سوداني',
} as RosterChild['alerts'][number];

export const LAYLA = child(1, 'ليلى أحمد', 'Layla Ahmed');
export const OMAR = child(2, 'عمر خالد', 'Omar Khaled', { alerts: [PEANUTS] });

export interface SentEvent {
  readonly client_event_id: string;
  readonly child_id: string;
  readonly direction: 'CHECK_IN' | 'CHECK_OUT';
  readonly device_recorded_at: string;
  readonly recorded_by?: string;
  readonly pickup_person_id?: string;
  readonly blocked_at_gate?: boolean;
  readonly presented_person?: string;
  readonly acknowledged_alert_ids?: readonly string[];
}

export interface FakeAttendance {
  children: RosterChild[];
  classrooms: SyncState['classrooms'];
  /** Events the server counts, in the order it took them. */
  readonly applied: SentEvent[];
  /** Events that wait for the branch manager. */
  readonly review: (SentEvent & { code: string })[];
  /** Refused at the gate or by the server: SEC-SAFE-001. */
  readonly alarms: SentEvent[];
  readonly batches: { key: string | null; events: SentEvent[] }[];
  readonly directCalls: SentEvent[];
  late: boolean;
  phone: string | null;
  /** Answers instead of the rules, for example to break the connection. */
  before?: (route: Route, path: string) => Promise<boolean> | boolean;
  /** Loses the answer after the server did its work. */
  loseAnswer?: (path: string) => boolean;
}

/** A place where it is around noon now, so that no test crosses midnight. Etc/GMT-3 is UTC+3. */
const AHEAD = 12 - new Date().getUTCHours();
const MIDDAY_ZONE = AHEAD === 0 ? 'Etc/GMT' : `Etc/GMT${AHEAD > 0 ? '-' : '+'}${Math.abs(AHEAD)}`;

const DAY_MS = 24 * 60 * 60 * 1_000;
const COLLAPSE_MS = 2 * 60 * 1_000;

export async function fakeAttendance(
  context: BrowserContext,
  children: RosterChild[] = [LAYLA, OMAR],
): Promise<FakeAttendance> {
  const api: FakeAttendance = {
    children,
    classrooms: [{ id: ROOM, name: { ar: 'فصل النجوم', en: 'Stars' } }],
    applied: [],
    review: [],
    alarms: [],
    batches: [],
    directCalls: [],
    late: false,
    phone: '+201001234567',
  };
  const find = (childId: string) => api.children.find((entry) => entry.id === childId);
  const put = (next: RosterChild) => {
    api.children = api.children.map((entry) => (entry.id === next.id ? next : entry));
  };
  const allowed = (event: SentEvent) =>
    !event.blocked_at_gate &&
    Boolean(
      find(event.child_id)?.pickups.some(
        ({ id: pickupPerson, status }) =>
          pickupPerson === event.pickup_person_id && status === 'active',
      ),
    );
  const alertsOf = (childId: string) => find(childId)?.alerts ?? [];
  const lastOf = (childId: string) => find(childId)?.today.last_event ?? null;
  const isRepeat = (event: SentEvent) =>
    (lastOf(event.child_id)?.direction ?? 'CHECK_OUT') === event.direction;
  const apply = (event: SentEvent, at: string) => {
    api.applied.push(event);
    const target = find(event.child_id);
    if (!target) return;
    put({
      ...target,
      today: {
        state: event.direction === 'CHECK_IN' ? 'present' : 'left',
        last_event: {
          event_id: event.client_event_id,
          direction: event.direction,
          occurred_at: at,
        },
      },
    });
  };

  const syncOne = (event: SentEvent, now: number) => {
    const { client_event_id } = event;
    const known = (list: readonly SentEvent[]) =>
      list.some((entry) => entry.client_event_id === client_event_id);
    if (known(api.applied)) {
      return {
        client_event_id,
        result: 'DUPLICATE',
        server_event_id: client_event_id,
        code: 'SYNC_DUPLICATE',
        first_result: 'APPLIED',
      };
    }
    const held = api.review.find((entry) => entry.client_event_id === client_event_id);
    if (held) {
      return {
        client_event_id,
        result: 'DUPLICATE',
        server_event_id: client_event_id,
        code: 'SYNC_DUPLICATE',
        first_result: 'PENDING_REVIEW',
      };
    }
    const review = (code: string) => {
      api.review.push({ ...event, code });
      return { client_event_id, result: 'PENDING_REVIEW', code };
    };
    if (!find(event.child_id)) {
      return { client_event_id, result: 'REJECTED', code: 'RESOURCE_NOT_FOUND' };
    }
    if (event.direction === 'CHECK_OUT' && !allowed(event)) {
      api.alarms.push(event);
      return review('PICKUP_NOT_AUTHORIZED');
    }
    if (Math.abs(now - Date.parse(event.device_recorded_at)) > DAY_MS) {
      return review('SYNC_CLOCK_SKEW');
    }
    if (isRepeat(event)) {
      const last = lastOf(event.child_id);
      const gap = last
        ? Math.abs(Date.parse(last.occurred_at) - Date.parse(event.device_recorded_at))
        : Infinity;
      if (last && gap <= COLLAPSE_MS) {
        return { client_event_id, result: 'DUPLICATE', server_event_id: last.event_id };
      }
      return review('ATTENDANCE_SEQUENCE_CONFLICT');
    }
    apply(event, event.device_recorded_at);
    return { client_event_id, result: 'APPLIED', server_event_id: client_event_id };
  };

  const answer = (path: string, route: Route) => {
    const request = route.request();
    if (path === '/sync/state') {
      const data: SyncState = {
        sync_token: 'token',
        full: true,
        generated_at: new Date().toISOString(),
        branch: {
          id: BRANCH_ID,
          name: { ar: 'فرع المعادي', en: 'Maadi Branch' },
          phone: api.phone,
          timezone: MIDDAY_ZONE,
          closing_time: '16:00',
          late_pickup_grace_minutes: 15,
        },
        pickup_stale_after_minutes: 120,
        classrooms: api.classrooms,
        children: api.children,
        removed_child_ids: [],
      };
      return { json: { data } };
    }
    if (path === '/attendance-events/sync') {
      const { events } = request.postDataJSON() as { events: SentEvent[] };
      api.batches.push({ key: request.headers()['idempotency-key'] ?? null, events });
      const now = Date.now();
      return { json: { data: events.map((event) => syncOne(event, now)) } };
    }
    const event = request.postDataJSON() as SentEvent;
    api.directCalls.push(event);
    if (event.direction === 'CHECK_OUT' && !allowed(event)) {
      api.alarms.push(event);
      return problem(403, 'PICKUP_NOT_AUTHORIZED');
    }
    if (isRepeat(event)) {
      const refusal = problem(409, 'ATTENDANCE_SEQUENCE_CONFLICT');
      return { ...refusal, json: { ...refusal.json, conflict: lastOf(event.child_id) } };
    }
    const at = new Date().toISOString();
    apply(event, at);
    const late = event.direction === 'CHECK_OUT' && api.late;
    return {
      status: 201,
      json: {
        data: {
          id: event.client_event_id,
          client_event_id: event.client_event_id,
          occurred_at: at,
          is_late_pickup: late,
          alerts: (event.direction === 'CHECK_IN' ? alertsOf(event.child_id) : []).map((alert) => ({
            ...alert,
            acknowledged: event.acknowledged_alert_ids?.includes(alert.id) ?? false,
          })),
        },
      },
    };
  };

  await context.route(/\/api\/v1\/(sync\/state|attendance-events)/, async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (await api.before?.(route, path)) return;
    const response = answer(path, route);
    if (api.loseAnswer?.(path)) return route.abort('connectionreset');
    return route.fulfill(response);
  });
  return api;
}

/** Reads IndexedDB directly, not through the app. */
export const storedEvents = (page: Page, surface: 'gate' | 'teacher' = 'gate') =>
  page.evaluate(
    (name) =>
      new Promise<{ clientEventId: string; status: string; code: string | null }[]>(
        (resolve, reject) => {
          const open = indexedDB.open(name);
          open.onerror = () => reject(new Error('open failed'));
          open.onsuccess = () => {
            const all = open.result.transaction('events').objectStore('events').getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(all.result);
            };
          };
        },
      ),
    `kf-write-queue-${surface}`,
  );

/** Puts the tablet in gate mode without going through the PIN screens. */
export const inGateMode = (context: BrowserContext) =>
  context.addInitScript(() => {
    localStorage.setItem(
      'kf-gate-lock',
      JSON.stringify({ salt: '00', hash: '00', locked: true, misses: 0, pausedUntil: 0 }),
    );
  });
