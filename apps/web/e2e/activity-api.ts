/** A stand-in for the activity endpoints: one entry per client_event_id, corrected until it is frozen. */
import type { BrowserContext } from '@playwright/test';
import type { ActivityEntry, CareDue } from '../components/activity/data';
import type { RosterChild } from '../lib/attendance/types';
import { USER_ID, problem } from './support';

export interface SentActivity {
  readonly client_event_id: string;
  readonly child_id: string;
  readonly type: ActivityEntry['type'];
  readonly payload: ActivityEntry['payload'];
  readonly payload_version: number;
  readonly device_recorded_at: string;
  readonly recorded_by?: string;
}

export interface FakeActivities {
  /** What devices sent and the server kept, in order. */
  readonly sent: SentActivity[];
  entries: ActivityEntry[];
  care: CareDue;
  readonly doses: { client_event_id: string; authorization_id: string }[];
  /** Refuses every new entry with this code. */
  refuse: string | null;
  /** The report of the day is approved (FL-07). */
  frozen: boolean;
  /** Refuses doses with this reason. */
  refuseDose: string | null;
}

export async function fakeActivities(
  context: BrowserContext,
  children: readonly RosterChild[],
): Promise<FakeActivities> {
  const date = new Date().toISOString().slice(0, 10);
  const api: FakeActivities = {
    sent: [],
    entries: [],
    care: { date, medications: [], gaps: [] },
    doses: [],
    refuse: null,
    frozen: false,
    refuseDose: null,
  };
  const entryOf = (event: SentActivity): ActivityEntry => {
    const child = children.find(({ id }) => id === event.child_id)!;
    return {
      id: event.client_event_id,
      client_event_id: event.client_event_id,
      child: { id: child.id, name: child.name },
      classroom_id: child.classroom_id ?? '',
      date,
      type: event.type,
      payload: event.payload,
      payload_version: event.payload_version,
      occurred_at: event.device_recorded_at,
      recorded_by: { id: event.recorded_by ?? USER_ID, display_name: 'منى سالم' },
      can_edit: !api.frozen,
      media: [],
      version: 1,
    };
  };

  await context.route('**/api/v1/activity-entries/sync', (route) => {
    const { events } = route.request().postDataJSON() as { events: SentActivity[] };
    const data = events.map((event) => {
      const { client_event_id } = event;
      const known = api.sent.some((entry) => entry.client_event_id === client_event_id);
      if (known) {
        return {
          client_event_id,
          result: 'DUPLICATE',
          code: 'SYNC_DUPLICATE',
          server_event_id: client_event_id,
        };
      }
      if (api.refuse) return { client_event_id, result: 'REJECTED', code: api.refuse };
      api.sent.push(event);
      api.entries = [entryOf(event), ...api.entries];
      return { client_event_id, result: 'APPLIED', server_event_id: client_event_id };
    });
    return route.fulfill({ json: { data } });
  });

  await context.route(/\/api\/v1\/activity-entries\/[0-9a-f-]{36}$/, (route) => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split('/').at(-1);
    const entry = api.entries.find((candidate) => candidate.id === id);
    if (!entry) return route.fulfill(problem(404, 'RESOURCE_NOT_FOUND'));
    if (api.frozen) return route.fulfill(problem(422, 'REPORT_ALREADY_APPROVED'));
    if (request.method() === 'DELETE') {
      api.entries = api.entries.filter((candidate) => candidate !== entry);
      return route.fulfill({ status: 204 });
    }
    if (request.headers()['if-match'] !== `"${entry.version}"`) {
      return route.fulfill(problem(409, 'VERSION_CONFLICT'));
    }
    const { payload } = request.postDataJSON() as { payload: ActivityEntry['payload'] };
    const next = { ...entry, payload, version: entry.version + 1 };
    api.entries = api.entries.map((candidate) => (candidate === entry ? next : candidate));
    return route.fulfill({ json: { data: next } });
  });

  await context.route('**/api/v1/classrooms/*/activity-entries?*', (route) =>
    route.fulfill({
      json: {
        data: api.entries.map((entry) => ({ ...entry, can_edit: entry.can_edit && !api.frozen })),
        meta: { limit: 100, next_cursor: null },
      },
    }),
  );
  await context.route('**/api/v1/classrooms/*/care-due', (route) =>
    route.fulfill({ json: { data: api.care } }),
  );
  await context.route('**/api/v1/medication-administrations', (route) => {
    const dose = route.request().postDataJSON() as FakeActivities['doses'][number];
    if (api.refuseDose) {
      const refusal = problem(422, 'MED_AUTH_INVALID');
      const errors = [{ pointer: '/authorization_id', code: api.refuseDose, message: '' }];
      return route.fulfill({ ...refusal, json: { ...refusal.json, errors } });
    }
    const given_at = new Date().toISOString();
    if (!api.doses.some(({ client_event_id }) => client_event_id === dose.client_event_id)) {
      api.doses.push(dose);
    }
    api.care = {
      ...api.care,
      medications: api.care.medications.map((due) =>
        due.authorization_id === dose.authorization_id ? { ...due, state: 'GIVEN', given_at } : due,
      ),
    };
    return route.fulfill({ status: 201, json: { data: { id: dose.client_event_id, given_at } } });
  });
  return api;
}
