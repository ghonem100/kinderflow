/** The screens of KF-S5-COMM-005: writing, the manager's approval, corrections, and the family's side. */
import { expect, test, type BrowserContext } from '@playwright/test';
import type { Announcement } from '../components/announcements/data';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { BRANCH, ROOM, defaults, fakeChildren } from './children-api';
import { expectAccessible, problem, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const uuid = (n: number) => `0198f2c4-7d1e-7abc-8def-0000003c${String(n).padStart(4, '0')}`;
const TRIP = { title: 'رحلة الخميس', body: 'نخرج إلى حديقة الحيوان الساعة 10:00.' };
const announcement = (n: number, more: Partial<Announcement> = {}): Announcement => ({
  id: uuid(n),
  status: 'DRAFT',
  content: { ar: TRIP, en: null },
  audience: { branch_id: BRANCH, classroom_id: ROOM },
  follows_id: null,
  author: { id: uuid(900), name: 'هدى علي' },
  published_at: null,
  created_at: new Date().toISOString(),
  version: 1,
  ...more,
});

async function fakeAnnouncements(context: BrowserContext, rows: Announcement[] = []) {
  const state = { rows };
  const api = await fakeChildren(
    context,
    defaults(),
    ({ method, path, query, body: sent, headers }) => {
      const [, root, id, step] = path.split('/');
      const page = (data: readonly object[]) => ({
        json: {
          data,
          meta: { limit: 25, next_cursor: null, unread_count: 0, unacknowledged_count: 0 },
        },
      });
      if (['notifications', 'authorized-pickups', 'medication-authorizations'].includes(root!)) {
        return page([]);
      }
      if (root !== 'announcements') return undefined;
      const body = (sent ?? {}) as Partial<Announcement>;
      if (!id && method === 'GET') {
        const status = query.get('filter[status]');
        return page(state.rows.filter((row) => !status || row.status === status));
      }
      if (!id) {
        const made = announcement(500 + state.rows.length, { follows_id: null, ...body });
        state.rows = [made, ...state.rows];
        return { status: 201, json: { data: made } };
      }
      const row = state.rows.find((one) => one.id === id);
      if (!row) return problem(404, 'RESOURCE_NOT_FOUND');
      if (method === 'GET') return { json: { data: row } };
      if (method === 'DELETE') {
        state.rows = state.rows.filter((one) => one !== row);
        return { status: 204 };
      }
      if (headers['if-match'] !== `"${row.version}"`) return problem(409, 'VERSION_CONFLICT');
      const next: Announcement = {
        ...row,
        ...body,
        ...(step === 'publish'
          ? { status: 'PUBLISHED' as const, published_at: new Date().toISOString() }
          : {}),
        version: row.version + 1,
      };
      state.rows = state.rows.map((one) => (one === row ? next : one));
      return { json: { data: next } };
    },
  );
  return {
    state,
    sent: () => api.writes.filter(({ path }) => path.startsWith('/announcements')),
  };
}

test('a teacher writes for their classroom, and the manager gets a draft', async ({
  page,
  context,
}) => {
  await signIn(context, 'TEACHER');
  await page.setViewportSize(PHONE);
  const api = await fakeAnnouncements(context);
  await page.goto('/teacher/inbox');
  await page.getByRole('link', { name: 'إعلان لأهالي الفصل' }).click();
  await expect(page.getByText('يراجعه مدير الفرع ثم ينشره.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'كتابة إعلان' }).click();
  const form = page.getByRole('dialog', { name: 'كتابة إعلان' });
  // A teacher speaks to a classroom, never to the whole nursery.
  await expect(form.getByRole('option', { name: 'أهالي الحضانة كلها' })).toHaveCount(0);
  const save = form.getByRole('button', { name: 'حفظ المسودة' });
  await save.click();
  await expect(form.getByText('اختر من يصل إليه الإعلان.')).toBeVisible();
  await expect(form.getByText('اكتب العنوان والنص بلغة واحدة على الأقل.')).toBeVisible();
  await expectAccessible(page);
  await form.getByLabel('إلى من؟').selectOption({ label: 'أهالي العصافير' });
  await form.getByLabel('العنوان بالعربية').fill(TRIP.title);
  await save.click();
  // Half of a language is a mistake, an empty one is not.
  await expect(form.getByText('اكتب النص.')).toHaveCount(1);
  await form.getByLabel('النص بالعربية').fill(TRIP.body);
  await save.click();
  await expect(form).toHaveCount(0);
  await expect(page.getByText('أُرسل الإعلان إلى مدير الفرع للمراجعة')).toBeVisible();
  expect(api.sent().map(({ body }) => body)).toEqual([
    { audience: { branch_id: BRANCH, classroom_id: ROOM }, content: { ar: TRIP, en: null } },
  ]);
});

test('the manager finds the draft among the approvals, corrects it and publishes it', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeAnnouncements(context, [announcement(1)]);
  await page.goto('/console/approvals');
  await page.getByRole('link', { name: TRIP.title }).click();
  await expect(page.getByText('هذا الإعلان بالعربية فقط.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'حذف' })).toHaveCount(0);
  await page.getByRole('button', { name: 'تعديل' }).click();
  const form = page.getByRole('dialog', { name: 'تعديل' });
  await form.getByLabel('العنوان بالإنجليزية').fill('Trip on Thursday');
  await form.getByLabel('النص بالإنجليزية').fill('We leave for the zoo at 10:00.');
  await form.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByRole('heading', { name: 'Trip on Thursday' })).toBeVisible();
  await page.getByRole('button', { name: 'نشر' }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText('أهالي العصافير');
  await ask.getByRole('button', { name: 'نشر' }).click();
  await expect(page.getByText('لا يمكن تعديل إعلان منشور.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تعديل' })).toHaveCount(0);

  // What was published stays. A correction is another announcement that follows it.
  await page.getByRole('button', { name: 'كتابة تصحيح' }).click();
  const correction = page.getByRole('dialog', { name: 'كتابة تصحيح' });
  await expect(correction.getByLabel('إلى من؟')).toHaveValue(`${BRANCH}/${ROOM}`);
  await correction.getByLabel('العنوان بالعربية').fill('تغيير الموعد');
  await correction.getByLabel('النص بالعربية').fill('نخرج الساعة 11:00.');
  await correction.getByRole('button', { name: 'حفظ المسودة' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('تغيير الموعد');
  await expect(page.getByRole('link', { name: 'يصحح إعلانًا سابقًا' })).toBeVisible();
  const writes = api.sent();
  expect(writes[0]?.body).toEqual({
    content: {
      ar: TRIP,
      en: { title: 'Trip on Thursday', body: 'We leave for the zoo at 10:00.' },
    },
  });
  expect(writes.at(-1)?.body).toMatchObject({ follows_id: uuid(1) });
});

test('an owner writes to the whole nursery and may delete a draft', async ({ page, context }) => {
  await signIn(context, 'OWNER');
  const api = await fakeAnnouncements(context, [announcement(1)]);
  await page.goto('/console/announcements?tab=drafts');
  await page.getByRole('button', { name: 'كتابة إعلان' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('إلى من؟').selectOption({ label: 'أهالي الحضانة كلها' });
  await form.getByLabel('العنوان بالعربية').fill('إجازة');
  await form.getByLabel('النص بالعربية').fill('الحضانة مغلقة يوم الأحد.');
  await form.getByRole('button', { name: 'حفظ المسودة' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('إجازة');
  expect(api.sent()[0]?.body).toMatchObject({
    audience: { branch_id: null, classroom_id: null },
  });
  await page.getByRole('button', { name: 'حذف' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'حذف' }).click();
  await expect(page).toHaveURL('/console/announcements');
  expect(api.state.rows).toHaveLength(1);
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: a family reads announcements, also one in the other language`, async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await signIn(context, 'PARENT');
    await page.setViewportSize(PHONE);
    const published = { status: 'PUBLISHED', published_at: new Date().toISOString() } as const;
    await fakeAnnouncements(context, [
      announcement(2, { ...published, author: null, follows_id: uuid(1) }),
      announcement(1, {
        ...published,
        author: null,
        content: { ar: TRIP, en: { title: 'Trip', body: 'We go to the zoo.' } },
      }),
    ]);
    await page.goto('/parent/announcements');
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2);
    await expectAccessible(page);
    if (process.env.KF_SHOTS) {
      await page.screenshot({ path: `${process.env.KF_SHOTS}/announcements-${locale}.png` });
    }
    await page.getByRole('link', { name: TRIP.title }).first().click();
    // It is in Arabic only, so everyone reads it from the right.
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('article')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
    await expectAccessible(page);
  });
}
