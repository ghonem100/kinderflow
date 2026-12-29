/** A stand-in for the notifications of one person, on any surface. */
import type { BrowserContext } from '@playwright/test';
import type { Notification } from '../components/notifications/data';

export interface FakeInbox {
  rows: Notification[];
  /** The ids of each call that marked something as read. */
  readonly marked: string[][];
  readonly acknowledged: string[];
}

export const notice = (n: number, more: Partial<Notification>): Notification => ({
  id: `0198f2c4-7d1e-7abc-8def-0000000e${String(n).padStart(4, '0')}`,
  type: 'ChildCheckedIn',
  category: 'ATTENDANCE',
  child: null,
  data: {},
  read_at: null,
  acknowledged_at: null,
  created_at: new Date().toISOString(),
  ...more,
});

export async function fakeInbox(
  context: BrowserContext,
  rows: Notification[] = [],
): Promise<FakeInbox> {
  const api: FakeInbox = { rows, marked: [], acknowledged: [] };
  await context.route(/\/api\/v1\/notifications(\?|\/|$)/, (route) => {
    const request = route.request();
    if (request.method() === 'POST' && request.url().endsWith('/acknowledge')) {
      const id = new URL(request.url()).pathname.split('/').at(-2)!;
      const now = new Date().toISOString();
      api.acknowledged.push(id);
      api.rows = api.rows.map((row) =>
        row.id === id ? { ...row, read_at: row.read_at ?? now, acknowledged_at: now } : row,
      );
      return route.fulfill({ json: { data: api.rows.find((row) => row.id === id) } });
    }
    if (request.method() === 'POST') {
      const { ids } = request.postDataJSON() as { ids: string[] };
      const read_at = new Date().toISOString();
      api.marked.push(ids);
      api.rows = api.rows.map((row) => (ids.includes(row.id) ? { ...row, read_at } : row));
      return route.fulfill({ status: 204 });
    }
    const query = new URL(request.url()).searchParams;
    const unread = api.rows.filter(({ read_at }) => read_at === null);
    const pinned = api.rows.filter(
      ({ category, acknowledged_at }) => category === 'SAFETY' && acknowledged_at === null,
    );
    const found =
      query.get('filter[unacknowledged]') === 'true'
        ? pinned
        : query.get('filter[unread]') === 'true'
          ? unread
          : api.rows;
    const from = Number(query.get('cursor') ?? 0);
    const limit = Number(query.get('limit') ?? 25);
    return route.fulfill({
      json: {
        data: found.slice(from, from + limit),
        meta: {
          limit,
          next_cursor: from + limit < found.length ? String(from + limit) : null,
          unread_count: unread.length,
          unacknowledged_count: pinned.length,
        },
      },
    });
  });
  return api;
}
