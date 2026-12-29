/** A stand-in for what a parent reads: the feed, the published reports and the notifications. */
import type { BrowserContext } from '@playwright/test';
import type { components } from '@kf/contracts';
import type { FeedDay } from '../components/family/data';
import type { Notification } from '../components/notifications/data';
import { child, defaults, fakeChildren } from './children-api';
import type { FakeReports } from './reports-api';
import { TIMEZONE } from './reports-api';
import { problem } from './support';

type Name = components['schemas']['LocalizedText'];

const family = (id: string, name: Name): components['schemas']['ChildFamily'] => {
  const { date_of_birth, status, branch_id, classroom_id, enrolled_on } = child(
    id,
    name.ar,
    name.en,
  );
  return {
    ...{ id, name, date_of_birth, status, branch_id, classroom_id, enrolled_on },
    view: 'family',
    branch_name: { ar: 'مدينة نصر', en: 'Nasr City' },
    classroom_name: { ar: 'العصافير', en: 'Sparrows' },
    photo_media_id: null,
    photo_thumb_url: null,
    alerts: [],
  };
};

export interface FakeFamily {
  /** Check-ins and doses by day, for every child alike. */
  days: Pick<FeedDay, 'date' | 'attendance' | 'medications'>[];
  notifications: Notification[];
}

/** Published reports come from `reports`, so that a test can approve one and read it here. */
export async function fakeFamily(
  context: BrowserContext,
  children: readonly { readonly id: string; readonly name: Name }[],
  reports: FakeReports,
): Promise<FakeFamily> {
  const api: FakeFamily = { days: [], notifications: [] };
  await fakeChildren(
    context,
    { ...defaults(), children: children.map(({ id, name }) => family(id, name)) },
    ({ method, path, query, body }) => {
      const [, first, id, part, date] = path.split('/');
      const page = (data: readonly object[], meta: object = {}) => ({
        json: { data, meta: { limit: 25, next_cursor: null, ...meta } },
      });
      if (first === 'notifications') {
        if (method === 'POST') {
          const { ids } = body as { ids: string[] };
          const read_at = new Date().toISOString();
          api.notifications = api.notifications.map((row) =>
            ids.includes(row.id) ? { ...row, read_at } : row,
          );
          return { status: 204 };
        }
        const unread = api.notifications.filter(({ read_at }) => read_at === null);
        return page(query.get('filter[unread]') === 'true' ? unread : api.notifications, {
          unread_count: unread.length,
          unacknowledged_count: 0,
        });
      }
      if (first !== 'children' || !part) return undefined;
      const own = reports.published().filter((report) => report.child.id === id);
      if (part === 'daily-reports') {
        if (!date) return page(own);
        const found = own.find((report) => report.date === date);
        return found ? { json: { data: found } } : problem(404, 'RESOURCE_NOT_FOUND');
      }
      if (part !== 'feed') return undefined;
      const dates = new Set([...api.days, ...own].map((day) => day.date));
      const feed = [...dates]
        .sort((a, b) => b.localeCompare(a))
        .map((day): FeedDay => ({
          attendance: [],
          medications: [],
          ...api.days.find((entry) => entry.date === day),
          date: day,
          timezone: TIMEZONE,
          report: own.find((report) => report.date === day) ?? null,
        }));
      return page(feed);
    },
    (path) => path.startsWith('/media/') || path.startsWith('/daily-reports'),
  );
  return api;
}
