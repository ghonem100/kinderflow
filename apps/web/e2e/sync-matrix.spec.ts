/**
 * KF-S3-QA-001: the nine offline scenarios, and KF-S3-SYNC-007's acceptance. Every
 * test ends by accounting for each event it recorded: the server has it, the
 * manager's queue has it, or this device still does. None may be missing.
 */
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { RosterChild } from '../lib/attendance/types';
import {
  LAYLA,
  child,
  fakeAttendance,
  inGateMode,
  pickup,
  storedEvents,
  type FakeAttendance,
} from './attendance-api';
import { readyForOffline, signIn } from './support';

const VIEWPORT = { width: 1024, height: 768 };
test.use({ viewport: VIEWPORT });

const present = (entry: RosterChild, minutesAgo = 30): RosterChild => ({
  ...entry,
  today: {
    state: 'present',
    last_event: {
      event_id: 'x',
      direction: 'CHECK_IN',
      occurred_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    },
  },
});

const search = (page: Page) => page.getByRole('textbox', { name: 'اسم الطفل' });
const strip = (page: Page) => page.locator('header');
const banner = (page: Page) => page.getByTestId('offline-banner');

async function openGate(context: BrowserContext, children?: RosterChild[]) {
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
  const api = await fakeAttendance(context, children);
  const page = await context.newPage();
  await page.goto('/gate');
  await expect(strip(page)).toContainText('فرع المعادي');
  return { api, page };
}

async function checkIn(page: Page, name = 'ليلى'): Promise<void> {
  await search(page).fill(name);
  await page.getByRole('listitem').getByRole('button').first().click();
  await page.getByRole('button', { name: /^تسجيل الحضور/ }).click();
  await expect(search(page)).toBeVisible();
}

async function checkOut(page: Page, person = 'سارة سالم', name = 'ليلى'): Promise<void> {
  await search(page).fill(name);
  await page.getByRole('listitem').getByRole('button').first().click();
  await page.getByRole('button', { name: new RegExp(person) }).click();
  await page.getByRole('button', { name: `تسليم الطفل إلى ${person}` }).click();
}

/** Where every event ended. The counts must add up to what was recorded. */
async function account(
  page: Page,
  api: FakeAttendance,
  expected: { applied: number; review?: number; onDevice?: number },
): Promise<void> {
  const { applied, review = 0, onDevice = 0 } = expected;
  await expect
    .poll(async () => ({
      applied: api.applied.length,
      review: api.review.length,
      onDevice: (await storedEvents(page)).filter(({ status }) => status === 'queued').length,
    }))
    .toEqual({ applied, review, onDevice });
}

test('1 ONLINE: the server answers and nothing stays on the device', async ({ context }) => {
  const { api, page } = await openGate(context);
  await checkIn(page);
  await account(page, api, { applied: 1 });
  expect(api.directCalls).toHaveLength(1);
  expect(api.batches).toHaveLength(0);
});

test('2 OFFLINE: events are saved, counted and shown', async ({ context }) => {
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  await checkOut(page);
  await expect(strip(page)).toContainText('تغييران في الانتظار');
  await expect(strip(page)).toContainText('الحاضرون: 0');
  await account(page, api, { applied: 0, onDevice: 2 });
  await search(page).fill('ليلى');
  await expect(page.getByRole('listitem')).toContainText('غادر');
  await expect(page.getByRole('listitem')).toContainText('في انتظار المزامنة');
});

test('3 OFFLINE to ONLINE: everything syncs by itself, in order', async ({ context }) => {
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  await checkOut(page);
  await context.setOffline(false);
  await account(page, api, { applied: 2 });
  expect(api.applied.map(({ direction }) => direction)).toEqual(['CHECK_IN', 'CHECK_OUT']);
  expect(api.batches).toHaveLength(1);
  await expect(banner(page)).toBeEmpty();
  await search(page).fill('ليلى');
  await expect(page.getByRole('listitem')).not.toContainText('في انتظار المزامنة');
});

test('4 DUPLICATE SYNC: two tablets, one check-in', async ({ context }) => {
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  api.children = api.children.map((entry) => (entry.id === LAYLA.id ? present(entry, 0) : entry));
  await context.setOffline(false);
  await expect.poll(() => api.batches.length).toBe(1);
  await account(page, api, { applied: 0 });
  expect(await storedEvents(page)).toEqual([]);
});

test('5 CONFLICT: the manager decides, and the tablet says so', async ({ context }) => {
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  api.children = api.children.map((entry) => (entry.id === LAYLA.id ? present(entry) : entry));
  await context.setOffline(false);
  await account(page, api, { applied: 0, review: 1 });
  await expect(page.getByText('هذا التسجيل يحتاج إلى قرار مدير الفرع')).toBeVisible();
  await expect(page.getByText(/^حضور ليلى أحمد/)).toBeVisible();
  await page.getByRole('button', { name: 'فهمت' }).click();
  await expect.poll(() => storedEvents(page)).toEqual([]);
});

test('6a UNAUTHORIZED PICKUP online: refused, alarmed, no event', async ({ context }) => {
  const { api, page } = await openGate(context, [present(LAYLA)]);
  api.children = [{ ...present(LAYLA), pickups: [] }];
  await checkOut(page);
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await account(page, api, { applied: 0 });
  expect(api.alarms).toHaveLength(1);
});

test('6b UNAUTHORIZED PICKUP offline: a refused stranger reaches the manager', async ({
  context,
}) => {
  const { api, page } = await openGate(context, [present(LAYLA)]);
  await context.setOffline(true);
  await search(page).fill('ليلى');
  await page.getByRole('listitem').getByRole('button').click();
  await page.getByRole('button', { name: 'شخص آخر' }).click();
  await page.getByRole('button', { name: 'رفض وتنبيه' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('المحاولة محفوظة هنا');
  await account(page, api, { applied: 0, onDevice: 1 });
  await context.setOffline(false);
  await account(page, api, { applied: 0, review: 1 });
  expect(api.review).toMatchObject([{ blocked_at_gate: true, code: 'PICKUP_NOT_AUTHORIZED' }]);
  expect(api.alarms).toHaveLength(1);
  // The child never left.
  await page.getByRole('alertdialog').getByRole('button', { name: 'رجوع' }).click();
  await expect(strip(page)).toContainText('الحاضرون: 1');
});

test('6c UNAUTHORIZED PICKUP offline: a permission withdrawn meanwhile is not accepted', async ({
  context,
}) => {
  const { api, page } = await openGate(context, [present(LAYLA)]);
  await context.setOffline(true);
  await checkOut(page);
  api.children = [
    { ...present(LAYLA), pickups: [pickup(1, 'سارة سالم', { status: 'pending_approval' })] },
  ];
  await account(page, api, { applied: 0, onDevice: 1 });
  await context.setOffline(false);
  await account(page, api, { applied: 0, review: 1 });
  expect(api.review[0]?.blocked_at_gate).toBeUndefined();
  expect(api.alarms).toHaveLength(1);
});

test('7 DEVICE CLOCK ERROR: a clock three days off goes to review', async ({ context }) => {
  await context.clock.setSystemTime(Date.now() + 3 * 24 * 60 * 60_000);
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  await context.setOffline(false);
  await account(page, api, { applied: 0, review: 1 });
  expect(api.review[0]?.code).toBe('SYNC_CLOCK_SKEW');
});

test('8 APP RESTART: the queue and its order survive, and sync after it', async ({
  baseURL,
}, testInfo) => {
  const launch = () =>
    chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      ...testInfo.project.use.launchOptions,
      viewport: VIEWPORT,
      baseURL: baseURL as string,
    });
  let context = await launch();
  const first = await openGate(context);
  await readyForOffline(first.page, '/gate');
  await context.setOffline(true);
  await checkIn(first.page);
  await checkOut(first.page);
  await account(first.page, first.api, { applied: 0, onDevice: 2 });
  const before = (await storedEvents(first.page)).map(({ clientEventId }) => clientEventId);
  await context.close();

  context = await launch();
  await signIn(context, 'RECEPTIONIST');
  await inGateMode(context);
  const api = await fakeAttendance(context);
  await context.setOffline(true);
  const page = await context.newPage();
  await page.goto('/gate');
  await expect(strip(page)).toContainText('تغييران في الانتظار');
  // The list of children is there too, without a network.
  await search(page).fill('عمر');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  expect((await storedEvents(page)).map(({ clientEventId }) => clientEventId)).toEqual(before);
  await context.setOffline(false);
  await account(page, api, { applied: 2 });
  expect(api.applied.map(({ client_event_id }) => client_event_id)).toEqual(before);
  await context.close();
});

test('9a NETWORK FAILURE DURING SYNC: a lost answer never counts an event twice', async ({
  context,
}) => {
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  let lost = 0;
  api.loseAnswer = (path) => path.endsWith('/sync') && lost++ === 0;
  await context.setOffline(false);
  await expect.poll(() => api.batches.length, { timeout: 15_000 }).toBe(2);
  await account(page, api, { applied: 1 });
  expect(api.batches[1]).toEqual(api.batches[0]);
  expect(api.batches[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
});

test('9b NETWORK FAILURE online: a lost direct answer continues in the queue, once', async ({
  context,
}) => {
  const { api, page } = await openGate(context);
  api.loseAnswer = (path) => path === '/attendance-events';
  await checkIn(page);
  await expect.poll(() => api.batches.length).toBe(1);
  await account(page, api, { applied: 1 });
  expect(api.batches[0]?.events[0]?.client_event_id).toBe(api.directCalls[0]?.client_event_id);
  await expect(strip(page)).toContainText('الحاضرون: 1');
});

test('SYNC-007 AC1: 200 offline events drain in at most two batches', async ({ context }) => {
  const many = Array.from({ length: 200 }, (_, n) => child(n + 100, `طفل ${n}`, `Child ${n}`));
  const { api, page } = await openGate(context, many);
  await context.setOffline(true);
  // Typing 200 names would test the keyboard. The events are the ones the gate writes.
  await page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('kf-write-queue-gate');
        open.onsuccess = () => {
          const tx = open.result.transaction('events', 'readwrite');
          const [userId = ''] = /kf_session=([^.;]+)/.exec(document.cookie)?.slice(1) ?? [];
          for (const id of ids) {
            tx.objectStore('events').add({
              clientEventId: crypto.randomUUID(),
              deviceRecordedAt: new Date().toISOString(),
              userId,
              endpoint: 'attendance-events',
              payload: { child_id: id, direction: 'CHECK_IN' },
              status: 'queued',
              batch: null,
              code: null,
            });
          }
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error('write failed'));
        };
      }),
    many.map(({ id }) => id),
  );
  await context.setOffline(false);
  await account(page, api, { applied: 200 });
  expect(api.batches.length).toBeLessThanOrEqual(2);
  await expect(strip(page)).toContainText('الحاضرون: 200');
});

test('SYNC-007 AC2: after 24 hours the banner names the child, and nothing is dropped', async ({
  context,
}) => {
  await context.clock.install();
  const { api, page } = await openGate(context);
  await context.setOffline(true);
  await checkIn(page);
  await expect(page.getByText(/تنتظر منذ أكثر من 24 ساعة/)).toHaveCount(0);
  await page.clock.fastForward('24:01:00');
  const notice = page.getByRole('alert').filter({ hasText: 'تنتظر منذ أكثر من 24 ساعة' });
  await expect(notice).toContainText('ليلى أحمد');
  await account(page, api, { applied: 0, onDevice: 1 });
});
