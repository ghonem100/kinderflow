/** KF-S5-FE-001 and the screen of KF-S5-COMM-004: writing, quiet hours, the recall and the escalation. */
import { expect, test } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { LAYLA } from './children-api';
import {
  OFFICE,
  PARENT,
  TEACHER,
  conversation,
  conversationId,
  fakeMessages,
  message,
} from './messages-api';
import { expectAccessible, signIn } from './support';

const PHONE = { width: 390, height: 844 };
const threadOf = (surface: string, n = 1) => `/${surface}/messages/${conversationId(n)}`;
/** 08:00 in Cairo on the next day. */
const tomorrowAtEight = () => {
  const day = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Africa/Cairo',
  });
  const utc = Date.parse(`${day}T08:00:00Z`);
  const hour = Number(
    new Date(utc).toLocaleString('en-GB', {
      hour: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }),
  );
  return new Date(utc - (hour - 8) * 3_600_000).toISOString();
};

test('a parent writes to the teacher from the list of contacts', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const api = await fakeMessages(context, 'parent', {
    conversations: [],
    contacts: [
      { kind: 'TEACHER', person: TEACHER, conversation_id: null },
      { kind: 'OFFICE', person: null, conversation_id: null },
    ],
  });
  await page.goto('/parent/messages');
  await expect(page.getByText('لا توجد محادثات بعد.')).toBeVisible();
  await page.getByRole('button', { name: 'رسالة جديدة' }).click();
  const sheet = page.getByRole('dialog', { name: 'رسالة جديدة' });
  await sheet.getByRole('radio', { name: 'ليلى أحمد' }).check();
  await expect(sheet.getByRole('button', { name: 'إدارة الحضانة' })).toBeVisible();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'هدى علي' }).click();
  await expect(page).toHaveURL(threadOf('parent', 500));
  await expect(page.getByRole('heading', { level: 1 })).toContainText('هدى علي');
  expect(api.sent()[0]?.body).toEqual({
    child_id: LAYLA,
    kind: 'TEACHER',
    person_id: TEACHER.id,
  });

  const send = page.getByRole('button', { name: 'إرسال' });
  await expect(send).toBeDisabled();
  await page.getByLabel('اكتب رسالتك').fill('ليلى تحب كتاب The Very Hungry Caterpillar');
  await send.click();
  const log = page.getByRole('log');
  await expect(log.getByRole('listitem')).toHaveCount(1);
  await expect(log).toContainText('وصلت');
  await expect(page.getByLabel('اكتب رسالتك')).toHaveValue('');
});

test('during quiet hours the time of arrival shows before sending', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const delivers_at = tomorrowAtEight();
  await fakeMessages(context, 'parent', { conversations: [conversation(1, { delivers_at })] });
  await page.goto(threadOf('parent'));
  const form = page.locator('form');
  await expect(form.getByText('تصل غدًا الساعة', { exact: false })).toContainText(/[8٨]:[0٠]{2}/);
  await expect(form.getByText('للأمور العاجلة اتصل بالحضانة', { exact: false })).toBeVisible();
  await page.getByLabel('اكتب رسالتك').fill('هل نامت اليوم؟');
  await page.getByRole('button', { name: 'إرسال' }).click();
  await expect(page.getByRole('log').getByRole('listitem')).toContainText('تصل غدًا الساعة');
  await expect(page.getByRole('log')).not.toContainText('وصلت');
});

test('a message can be recalled for 15 minutes and not later', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await fakeMessages(context, 'parent', {
    conversations: [conversation(1)],
    messages: [
      message(1, PARENT, 'رسالة قديمة', 16),
      message(2, TEACHER, 'رد المعلمة', 10),
      message(3, PARENT, 'رسالة بالخطأ', 2),
      message(4, PARENT, 'رسالة أخرى', 1),
    ],
  });
  await page.goto(threadOf('parent'));
  const rows = page.getByRole('log').getByRole('listitem');
  await expect(rows).toHaveCount(4);
  const recall = page.getByRole('log').getByRole('button', { name: 'سحب الرسالة' });
  await expect(recall).toHaveCount(2);
  await rows.nth(2).getByRole('button').click();
  const ask = page.getByRole('alertdialog');
  await ask.getByRole('button', { name: 'سحب الرسالة' }).click();
  await expect(ask).toHaveCount(0);
  await expect(rows.nth(2)).toContainText('سُحبت هذه الرسالة.');
  await expect(page.getByText('رسالة بالخطأ')).toHaveCount(0);
  await expect(recall).toHaveCount(1);
});

test('the server refuses a recall that came too late, and the page says why', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  const api = await fakeMessages(context, 'parent', {
    conversations: [conversation(1)],
    messages: [message(1, PARENT, 'رسالة', 14)],
  });
  await page.goto(threadOf('parent'));
  await page.getByRole('log').getByRole('button', { name: 'سحب الرسالة' }).click();
  api.state.messages = api.state.messages.map((row) => ({
    ...row,
    recallable_until: new Date(Date.now() - 1000).toISOString(),
  }));
  const ask = page.getByRole('alertdialog');
  await ask.getByRole('button', { name: 'سحب الرسالة' }).click();
  await expect(ask).toContainText('مرّت 15 دقيقة');
});

test('a failed message stays in the field, and sending again keeps its id', async ({
  page,
  context,
}) => {
  await signIn(context, 'TEACHER');
  const api = await fakeMessages(context, 'nursery', { conversations: [conversation(1)] });
  api.state.failNextSend = true;
  await page.goto('/teacher/inbox');
  await page.getByRole('link', { name: 'المحادثات مع الأهل' }).click();
  await page.getByRole('link', { name: 'منى سالم' }).click();
  await page.getByLabel('اكتب رسالتك').fill('أكلت ليلى وجبتها.');
  await page.getByRole('button', { name: 'إرسال' }).click();
  await expect(page.locator('form').getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('اكتب رسالتك')).toHaveValue('أكلت ليلى وجبتها.');
  await page.getByRole('button', { name: 'إرسال' }).click();
  await expect(page.getByRole('log').getByRole('listitem')).toHaveCount(1);
  const [first, second] = api.sent().map(({ body }) => body as { client_message_id: string });
  expect(second!.client_message_id).toBe(first!.client_message_id);
});

test('opening a conversation reads it once, starts at the end and loads older messages', async ({
  page,
  context,
}) => {
  await signIn(context, 'PARENT');
  await page.setViewportSize(PHONE);
  const api = await fakeMessages(context, 'parent', {
    conversations: [
      conversation(1, { unread_count: 2 }),
      conversation(2, { teacher: null, kind: 'OFFICE' }),
    ],
    messages: Array.from({ length: 30 }, (_, index) =>
      message(index, index % 3 ? TEACHER : PARENT, `رسالة رقم ${index}`, 300 - index),
    ),
    pageSize: 20,
  });
  await page.goto('/parent/messages');
  await expect(page.getByText('رسالتان جديدتان')).toBeVisible();
  await page.getByRole('link', { name: 'هدى علي' }).click();
  await expect(page.getByText('رسالة رقم 29', { exact: true })).toBeInViewport();
  await expect
    .poll(() => api.sent().map(({ body }) => body))
    .toEqual([{ message_id: conversationId(1029) }]);
  const older = page.getByRole('button', { name: 'رسائل أقدم' });
  await older.click();
  await expect(older).toHaveCount(0);
  await expect(page.getByRole('log').getByRole('listitem')).toHaveCount(30);
  // The reader stays where they were.
  await expect(page.getByText('رسالة رقم 10', { exact: true })).toBeInViewport();
  await page.getByRole('link', { name: 'كل المحادثات' }).click();
  await expect(page.getByText('رسالتان جديدتان')).toHaveCount(0);
});

test('a closed conversation can be read and not written to', async ({ page, context }) => {
  await signIn(context, 'PARENT');
  await fakeMessages(context, 'parent', {
    conversations: [conversation(1, { status: 'CLOSED', can_send: false })],
    messages: [message(1, TEACHER, 'إلى اللقاء', 3000)],
  });
  await page.goto(threadOf('parent'));
  await expect(page.getByText('إلى اللقاء')).toBeVisible();
  await expect(page.getByText('أُغلقت هذه المحادثة', { exact: false })).toBeVisible();
  await expect(page.getByLabel('اكتب رسالتك')).toHaveCount(0);
});

test('a manager sees no content without an incident, and opens it with one', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/messages') || request.url().includes('/messages?')) {
      if (request.url().includes('/conversations/')) asked.push(request.url());
    }
  });
  const api = await fakeMessages(context, 'manager', {
    conversations: [conversation(1, { content_access: 'none', can_send: false })],
    messages: [message(1, PARENT, 'نص خاص', 60), message(2, TEACHER, 'رد خاص', 50)],
  });
  await page.goto('/console/messages');
  await expect(page.getByRole('button', { name: 'رسالة جديدة' })).toHaveCount(0);
  await page.getByRole('link', { name: /منى سالم.*مع.*هدى علي/ }).click();
  await expect(page.getByText('محتوى المحادثات خاص.', { exact: false })).toBeVisible();
  await expect(page.getByRole('log')).toHaveCount(0);
  expect(asked).toHaveLength(0);

  await page.getByRole('button', { name: 'فتح المحتوى بسبب حادث' }).click();
  const sheet = page.getByRole('dialog', { name: 'فتح المحتوى بسبب حادث' });
  await sheet.getByRole('button', { name: 'فتح المحتوى لمدة ساعة' }).click();
  expect(api.sent()).toHaveLength(0);
  await sheet.getByLabel('الحادث').selectOption({ index: 1 });
  await sheet.getByLabel('سبب الاطلاع').fill('شكوى من ولي الأمر');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'فتح المحتوى لمدة ساعة' }).click();
  await expect(page.getByText('نص خاص')).toBeVisible();
  await expect(page.getByText('المحتوى مفتوح لك حتى الساعة', { exact: false })).toBeVisible();
  // Reading is no part of the conversation: nothing is marked, written or recalled.
  await expect(page.getByLabel('اكتب رسالتك')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'سحب الرسالة' })).toHaveCount(0);
  expect(api.sent().map(({ path }) => path.split('/').at(-1))).toEqual(['escalate']);
});

test('a manager answers the office where the API says that they take part', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeMessages(context, 'manager', {
    conversations: [conversation(1, { kind: 'OFFICE', teacher: null })],
    messages: [message(1, PARENT, 'هل الاثنين إجازة؟', 60)],
  });
  await page.goto('/console/messages');
  await expect(page.getByText('فأنت من يرد على رسائل المكتب', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'رسالة جديدة' })).toHaveCount(0);
  await page.getByRole('link', { name: /منى سالم/ }).click();
  await expect(page.getByText('هل الاثنين إجازة؟')).toBeVisible();
  await page.getByLabel('اكتب رسالتك').fill('لا');
  await page.getByRole('button', { name: 'إرسال' }).click();
  await expect
    .poll(() => api.sent().map(({ path }) => path.split('/').at(-1)))
    .toContain('messages');
});

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the message screens are accessible on a phone`, async ({ page, context }) => {
    await context.addCookies([
      { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize(PHONE);
    await signIn(context, 'PARENT');
    await fakeMessages(context, 'parent', {
      conversations: [
        conversation(1, { unread_count: 1, delivers_at: tomorrowAtEight() }),
        conversation(2, { kind: 'OFFICE', teacher: null }),
      ],
      messages: [
        message(1, PARENT, 'صباح الخير، ليلى أخذت دواء Panadol 5 ml الساعة 7:30.', 1500, {
          status: 'READ',
        }),
        message(2, TEACHER, 'Thank you. She is playing with عمر now!', 1490),
        message(3, OFFICE, 'الرحلة يوم الخميس (10:00 AM) إلى Giza Zoo.', 60),
        message(4, PARENT, 'تمام، شكرًا 🌷', 3),
      ],
    });
    const shot = async (name: string) => {
      await expectAccessible(page);
      if (process.env.KF_SHOTS) {
        await page.screenshot({ path: `${process.env.KF_SHOTS}/message-${name}-${locale}.png` });
      }
    };
    await page.goto('/parent/messages');
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2);
    await shot('list');
    await page.goto(threadOf('parent'));
    await expect(page.getByRole('log').getByRole('listitem')).toHaveCount(4);
    // Each message takes the direction of its own first letter.
    await expect(page.getByText('Thank you.', { exact: false })).toHaveCSS('direction', 'ltr');
    await expect(page.getByText('الرحلة يوم', { exact: false })).toHaveCSS('direction', 'rtl');
    await shot('thread');
  });
}
