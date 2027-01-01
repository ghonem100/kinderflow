/** KF-S7-FE-003: nurseries, health, flags and access under a grant, for platform staff. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import { LAYLA, child, defaults, fakeChildren, type Call } from './children-api';
import { expectAccessible, problem, signIn } from './support';

type Schemas = components['schemas'];
const id = (n: number) => `0198f2c4-7d1e-7abc-8def-0000006a0${String(n).padStart(3, '0')}`;
const SUNRISE = id(1);
const GRANT = id(20);
const REASON = 'المالك لا يستطيع فتح الفواتير';

const usage: Schemas['TenantUsage'] = {
  branches: 2,
  children: 96,
  staff: 14,
  storage_bytes: 3_200_000_000,
  ai_tokens_today: 12_000,
};
const limits: Schemas['TenantLimits'] = {
  max_children: 100,
  storage_gb: 20,
  ai_tokens_daily: null,
};

const detail = (more: Partial<Schemas['PlatformTenantDetail']> = {}) =>
  ({
    id: SUNRISE,
    slug: 'sunrise',
    name: { ar: 'حضانة الشروق', en: 'Sunrise Nursery' },
    status: 'ACTIVE',
    contact_email: 'info@sunrise.example',
    contact_phone: null,
    version: 3,
    created_at: '2026-10-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    plan: 'MEDIUM',
    usage,
    limits,
    last_active_at: '2026-12-20T07:30:00Z',
    suspension: null,
    deletion: null,
    ...more,
  }) as Schemas['PlatformTenantDetail'];

const owner = (more: Partial<Schemas['PlatformOwner']> = {}): Schemas['PlatformOwner'] => ({
  user_id: id(60),
  email: 'mona@sunrise.exmaple',
  display_name: 'منى علي',
  status: 'INVITED',
  invitation_expires_at: '2026-10-08T08:00:00Z',
  second_factor: false,
  ...more,
});

/** The clock of this server is an hour behind that of the device. */
const LAG_MS = 60 * 60_000;
const serverNow = () => Date.now() - LAG_MS;

const grant = (
  minutes: number,
  more: Partial<Schemas['BreakGlassGrant']> = {},
): Schemas['BreakGlassGrant'] => ({
  id: GRANT,
  tenant: { id: SUNRISE, name: detail().name },
  requested_by: { id: id(30), name: 'سارة من الدعم' },
  reason: REASON,
  status: 'active',
  starts_at: new Date(serverNow()).toISOString(),
  expires_at: new Date(serverNow() + minutes * 60_000).toISOString(),
  closed_at: null,
  is_mine: true,
  ...more,
});

const flag = (more: Partial<Schemas['PlatformFlag']> = {}): Schemas['PlatformFlag'] => ({
  key: 'ai.drafts',
  kind: 'kill_switch',
  description: { ar: 'مسودات الذكاء الاصطناعي', en: 'AI drafts' },
  enabled: true,
  updated_at: null,
  overrides: [],
  ...more,
});

const DATA_PATHS = ['/branches', '/classrooms', '/users', '/children', '/audit-log'];

async function fakePlatform(context: BrowserContext) {
  await signIn(context, 'SUPER_ADMIN');
  const state = {
    tenant: detail(),
    owners: [owner()],
    grants: [] as Schemas['BreakGlassGrant'][],
    flags: [flag()],
    exports: [] as Schemas['TenantExport'][],
  };
  const paged = (data: unknown[], more: object = {}) => ({
    json: { data, meta: { limit: 25, next_cursor: null, ...more } },
  });
  const clock = () => ({ server_time: new Date(serverNow()).toISOString() });
  const answer = (call: Call) => {
    const { method, path, query, body, headers } = call;
    const sent = body as Record<string, never>;
    if (DATA_PATHS.includes(path)) {
      const open = state.grants.find((entry) => entry.id === headers['x-break-glass']);
      if (!open || open.status !== 'active') return problem(404, 'RESOURCE_NOT_FOUND');
      if (path === '/users') {
        return paged([{ id: id(40), display_name: 'هدى سمير', email: 'hoda@example.com' }]);
      }
      if (path === '/children') return paged([child(LAYLA, 'ليلى أحمد', 'Layla Ahmed')]);
      if (path === '/audit-log') {
        return paged([
          {
            id: id(41),
            occurred_at: '2026-12-20T08:00:00Z',
            action: 'BREAK-GLASS-READ',
            actor: { id: id(30), display_name: null },
            entity_type: null,
            entity_id: null,
            branch_id: null,
            changes: {},
            ip: null,
            trace_id: 't',
            break_glass_id: GRANT,
          },
        ]);
      }
      return undefined;
    }
    if (path === '/platform/tenants') return paged([state.tenant]);
    if (path === `/platform/tenants/${SUNRISE}`) return { json: { data: state.tenant } };
    if (path === `/platform/tenants/${SUNRISE}/setup`) {
      const step = (name: Schemas['TenantSetupStep']['step'], count: number, total?: number) => ({
        step: name,
        done: total === undefined ? count > 0 : count >= total,
        count,
        total: total ?? null,
      });
      return {
        json: {
          data: {
            started_at: '2026-10-01T08:00:00Z',
            first_invoice_at: null,
            steps: [
              step('owner', 1),
              step('branches', 2),
              step('classrooms', 5),
              step('staff', 0),
              step('children', 96),
              step('fee_plans', 1),
              step('assignments', 90, 96),
              step('first_invoice', 0),
            ],
          } satisfies Schemas['TenantSetup'],
        },
      };
    }
    if (path === `/platform/tenants/${SUNRISE}/import-check`) {
      return {
        json: {
          data: {
            children: 40,
            guardians: 61,
            fee_plans: 2,
            problem_count: 1,
            problems: [
              {
                level: 'error',
                sheet: 'children',
                row: 7,
                column: 'classroom',
                code: 'unknown_classroom',
              },
            ],
          } satisfies Schemas['ImportCheck'],
        },
      };
    }
    if (path === `/platform/tenants/${SUNRISE}/owners`) return { json: { data: state.owners } };
    if (path === `/platform/tenants/${SUNRISE}/owner-invitation`) {
      if (sent.email === 'teacher@sunrise.example') return problem(409, 'DUPLICATE_RESOURCE');
      state.owners = [owner({ ...sent, invitation_expires_at: '2099-01-01T08:00:00Z' })];
      return { json: { data: state.owners[0] } };
    }
    if (path === `/platform/tenants/${SUNRISE}/owners/${id(60)}/reset-second-factor`) {
      state.owners = [{ ...state.owners[0]!, second_factor: false }];
      return { json: { data: state.owners[0] } };
    }
    if (path === `/platform/tenants/${SUNRISE}/suspend`) {
      state.tenant = detail({
        status: 'SUSPENDED',
        version: 4,
        suspension: {
          since: '2026-12-20T08:00:00Z',
          reason: sent.reason!,
          parents_read_until: null,
        },
      });
      return { json: { data: state.tenant } };
    }
    if (path === `/platform/tenants/${SUNRISE}/reactivate`) {
      state.tenant = detail({ version: 5 });
      return { json: { data: state.tenant } };
    }
    if (path === `/platform/tenants/${SUNRISE}/request-deletion`) {
      state.tenant = detail({
        status: 'PENDING_DELETION',
        version: 6,
        deletion: {
          requested_at: '2026-12-20T08:00:00Z',
          reason: sent.reason!,
          purge_after: '2027-01-19T08:00:00Z',
        },
      });
      return { json: { data: state.tenant } };
    }
    if (path === `/platform/tenants/${SUNRISE}/exports`) return paged(state.exports);
    if (path === `/platform/tenant-exports/${id(50)}/download`) {
      return {
        json: {
          data: { url: '/archive.kf', expires_at: '2027-01-01T00:00:00Z', key: 'open-sesame' },
        },
      };
    }
    if (path === '/platform/break-glass') {
      if (method === 'POST') {
        state.grants = [grant(Number(sent.duration_minutes), { reason: sent.reason! })];
        return { status: 201, json: { data: state.grants[0], meta: clock() } };
      }
      const wanted = query.get('filter[status]');
      return paged(
        state.grants.filter(({ status }) => !wanted || status === wanted),
        clock(),
      );
    }
    if (path === `/platform/break-glass/${GRANT}/close`) {
      state.grants = state.grants.map((entry) => ({ ...entry, status: 'closed' as const }));
      return { json: { data: state.grants[0], meta: clock() } };
    }
    if (path === `/platform/break-glass/${GRANT}`) {
      return state.grants[0]
        ? { json: { data: state.grants[0], meta: clock() } }
        : problem(404, 'RESOURCE_NOT_FOUND');
    }
    if (path === '/platform/feature-flags') return { json: { data: state.flags } };
    if (path.startsWith('/platform/feature-flags/')) {
      const [one] = state.flags;
      const own = path.includes('/overrides/');
      state.flags = [
        method === 'DELETE'
          ? { ...one!, overrides: [] }
          : own
            ? {
                ...one!,
                overrides: [
                  {
                    tenant: { id: SUNRISE, name: detail().name },
                    enabled: sent.enabled!,
                    updated_at: '2026-12-20T08:00:00Z',
                  },
                ],
              }
            : { ...one!, enabled: sent.enabled! },
      ];
      return { json: { data: state.flags[0] } };
    }
    if (path === '/platform/health') {
      return {
        json: {
          data: {
            as_of: '2026-12-20T08:00:00Z',
            services: [
              { name: 'postgres', up: true },
              { name: 'worker', up: false },
            ],
            queues: [{ name: 'reports', waiting: 4, active: 1, delayed: 0, dead: 2 }],
            tenants: [
              {
                tenant_id: SUNRISE,
                name: detail().name,
                status: 'ACTIVE',
                active_users_7d: 61,
                last_active_at: '2026-12-20T07:30:00Z',
                waiting: 3,
                requests_24h: 5_410,
                errors_24h: 0,
                usage,
                limits,
                setup: { done: 3, steps: 8 },
              },
            ],
          },
          meta: { limit: 25, next_cursor: null },
        },
      };
    }
    return undefined;
  };
  const api = await fakeChildren(context, defaults(), answer);
  return { state, api };
}

const dialog = (page: Page) => page.getByRole('dialog');
const dataCalls = (api: { calls: Call[] }) =>
  api.calls.filter(({ path }) => DATA_PATHS.includes(path));

test('access needs a reason and a duration, counts down, and is the only way to any data', async ({
  page,
  context,
}) => {
  const { api } = await fakePlatform(context);
  await page.goto('/platform');
  await page.getByRole('link', { name: 'حضانة الشروق' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('حضانة الشروق');
  await expect(page.getByText('اقتربت من حد الباقة')).toBeVisible();
  await expect(page.getByRole('meter', { name: /التخزين/ }).locator('..')).toContainText('غ.ب');
  await expectAccessible(page);

  const open = page.getByRole('button', { name: 'فتح الوصول' });
  await open.click();
  await expect(page.getByLabel('السبب')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('المدة')).toHaveAttribute('aria-invalid', 'true');
  expect(api.writes).toEqual([]);
  expect(dataCalls(api)).toEqual([]);

  await page.getByLabel('السبب').fill(REASON);
  await page.getByLabel('المدة').selectOption('30');
  await open.click();
  await expect(page).toHaveURL(`/platform/break-glass/${GRANT}`);
  expect(api.writes[0]?.body).toEqual({
    tenant_id: SUNRISE,
    reason: REASON,
    duration_minutes: 30,
  });
  expect(api.writes[0]?.headers['idempotency-key']).toBeTruthy();
  // By the clock of the server, which is an hour behind.
  await expect(page.getByRole('timer')).toHaveText(/^(30:00|29:5\d)$/);
  await expect(page.getByRole('table', { name: 'الفروع' })).toContainText('مدينة نصر');
  await page.getByRole('tab', { name: 'الأطفال' }).click();
  await expect(page.getByRole('table', { name: 'الأطفال' })).toContainText('ليلى أحمد');
  await page.getByRole('tab', { name: 'سجل التدقيق' }).click();
  await expect(page.getByRole('table', { name: 'سجل التدقيق' })).toContainText('وصول الدعم الفني');
  await expectAccessible(page);
  expect(dataCalls(api).every(({ headers }) => headers['x-break-glass'] === GRANT)).toBe(true);
  expect(dataCalls(api).every(({ method }) => method === 'GET')).toBe(true);

  await page.getByRole('button', { name: 'إغلاق الوصول' }).click();
  await expect(page.getByText('انتهى هذا الوصول')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('the data leaves the page when the time is up', async ({ page, context }) => {
  const { state } = await fakePlatform(context);
  state.grants = [grant(4 / 60)];
  await page.goto(`/platform/break-glass/${GRANT}`);
  await expect(page.getByRole('table')).toBeVisible();
  state.grants = state.grants.map((entry) => ({ ...entry, status: 'expired' as const }));
  await expect(page.getByText('انتهى هذا الوصول')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('the grant of somebody else, and one that is over, open nothing', async ({
  page,
  context,
}) => {
  const { state, api } = await fakePlatform(context);
  state.grants = [grant(30, { is_mine: false })];
  await page.goto(`/platform/break-glass/${GRANT}`);
  await expect(page.getByText('فتح هذا الوصول شخص آخر')).toBeVisible();
  state.grants = [grant(30, { status: 'closed' })];
  await page.reload();
  await expect(page.getByText('انتهى هذا الوصول')).toBeVisible();
  expect(dataCalls(api)).toEqual([]);
  await page.goto('/platform/break-glass');
  await expect(page.getByRole('listitem').filter({ hasText: REASON })).toContainText('أُغلق');
  await expectAccessible(page);
});

test('a nursery is suspended, reactivated, and its deletion needs its code typed', async ({
  page,
  context,
}) => {
  const { api } = await fakePlatform(context);
  await page.goto(`/platform/tenants/${SUNRISE}`);
  await page.getByRole('button', { name: 'إيقاف الحضانة' }).click();
  await dialog(page).getByLabel('السبب').fill('لم تُسدد ثلاثة أشهر');
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'إيقاف الحضانة' }).click();
  await expect(page.getByText(/موقوفة منذ/)).toBeVisible();
  await expect(page.getByText('لا يستطيع أولياء الأمور الدخول.')).toBeVisible();
  expect(api.writes[0]).toMatchObject({
    path: `/platform/tenants/${SUNRISE}/suspend`,
    body: { reason: 'لم تُسدد ثلاثة أشهر', parent_read_only_days: 0 },
  });
  expect(api.writes[0]?.headers['if-match']).toContain('3');

  await page.getByRole('button', { name: 'إعادة التفعيل' }).click();
  await dialog(page).getByRole('button', { name: 'إعادة التفعيل' }).click();
  await expect(page.getByText(/موقوفة منذ/)).toHaveCount(0);

  await page.getByRole('button', { name: 'طلب الحذف' }).click();
  const confirm = dialog(page).getByRole('button', { name: 'طلب الحذف' });
  await dialog(page).getByLabel('السبب').fill('طلب المالك إغلاق الحساب');
  await dialog(page)
    .getByLabel(/للتأكيد/)
    .fill('sunris');
  await expect(confirm).toBeDisabled();
  await dialog(page)
    .getByLabel(/للتأكيد/)
    .fill('sunrise');
  await confirm.click();
  await expect(page.getByText(/طُلب حذفها/)).toBeVisible();
  expect(api.writes.at(-1)?.body).toEqual({
    reason: 'طلب المالك إغلاق الحساب',
    confirm_slug: 'sunrise',
  });
});

test('the owner is invited again at the right address', async ({ page, context }) => {
  const { api } = await fakePlatform(context);
  await page.goto(`/platform/tenants/${SUNRISE}`);
  await expect(page.getByText(/انتهت الدعوة في/)).toBeVisible();
  await page.getByRole('button', { name: 'إعادة الدعوة: منى علي' }).click();
  const email = dialog(page).getByLabel('بريد المالك');
  await expect(email).toHaveValue('mona@sunrise.exmaple');
  await expectAccessible(page);
  const send = dialog(page).getByRole('button', { name: 'إرسال الدعوة' });
  await email.fill('teacher@sunrise.example');
  await send.click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await email.fill('mona@sunrise.example');
  await send.click();
  await expect(page.getByText(/الدعوة صالحة حتى/)).toBeVisible();
  expect(api.writes.at(-1)?.body).toEqual({
    email: 'mona@sunrise.example',
    display_name: 'منى علي',
  });
});

test('the app of an owner is removed with a reason, and nobody is invited in their place', async ({
  page,
  context,
}) => {
  const { state, api } = await fakePlatform(context);
  state.owners = [owner({ status: 'ACTIVE', invitation_expires_at: null, second_factor: true })];
  await page.goto(`/platform/tenants/${SUNRISE}`);
  await expect(page.getByText('يدخل بتطبيق المصادقة')).toBeVisible();
  await expect(page.getByRole('button', { name: /إعادة الدعوة/ })).toHaveCount(0);
  await page.getByRole('button', { name: /إزالة تطبيق المصادقة/ }).click();
  const remove = dialog(page).getByRole('button', { name: 'إزالة تطبيق المصادقة' });
  await remove.click();
  await expect(dialog(page).getByLabel('السبب')).toHaveAttribute('aria-invalid', 'true');
  expect(api.writes).toEqual([]);
  await dialog(page).getByLabel('السبب').fill('ضاع هاتفها، وتأكدنا باتصال');
  await expectAccessible(page);
  await remove.click();
  await expect(page.getByText('يربط تطبيق المصادقة عند الدخول القادم')).toBeVisible();
  expect(api.writes.at(-1)?.body).toEqual({ reason: 'ضاع هاتفها، وتأكدنا باتصال' });
});

test('an archive is downloaded only under a grant, and the key comes apart from the link', async ({
  page,
  context,
}) => {
  const { state } = await fakePlatform(context);
  state.exports = [
    {
      id: id(50),
      tenant_id: SUNRISE,
      status: 'ready',
      reason: 'الحضانة تغادر',
      requested_at: '2026-12-20T08:00:00Z',
      finished_at: '2026-12-20T08:05:00Z',
      expires_at: '2026-12-27T08:05:00Z',
      size_bytes: 18_006,
      checksum: 'ab'.repeat(32),
    },
  ];
  await page.goto(`/platform/exports?tenant=${SUNRISE}`);
  await expect(page.getByRole('main')).toContainText('ك.ب');
  await expect(page.getByText('تحتاج إلى وصول مفتوح')).toBeVisible();
  state.grants = [grant(30)];
  await page.reload();
  await page.getByRole('button', { name: 'إظهار الرابط والمفتاح' }).click();
  await expect(page.getByRole('link', { name: 'تنزيل النسخة' })).toHaveAttribute(
    'href',
    '/archive.kf',
  );
  await expect(page.getByText('open-sesame')).toBeVisible();
  await expectAccessible(page);
});

test('a flag is changed for all and for one nursery, each time with a reason', async ({
  page,
  context,
}) => {
  const { api } = await fakePlatform(context);
  await page.goto('/platform/flags');
  await page.getByRole('button', { name: 'قيمة لحضانة واحدة' }).click();
  await dialog(page).getByLabel('الحضانة').selectOption(SUNRISE);
  await dialog(page).getByRole('radio', { name: 'متوقفة' }).check();
  await dialog(page).getByLabel('السبب').fill('تجربة مع حضانة واحدة');
  await dialog(page).getByRole('button', { name: 'حفظ' }).click();
  const own = page.getByRole('list', { name: 'حضانات لها قيمة خاصة' });
  await expect(own).toContainText('حضانة الشروق');
  expect(api.writes[0]).toMatchObject({
    method: 'PUT',
    path: `/platform/feature-flags/ai.drafts/overrides/${SUNRISE}`,
    body: { enabled: false, reason: 'تجربة مع حضانة واحدة' },
  });
  await expectAccessible(page);

  await page.getByRole('button', { name: 'إيقاف للجميع' }).click();
  await dialog(page).getByRole('button', { name: 'إيقاف للجميع' }).click();
  await expect(dialog(page).getByLabel('السبب')).toHaveAttribute('aria-invalid', 'true');
  await dialog(page).getByLabel('السبب').fill('عطل عند مزود الخدمة');
  await dialog(page).getByRole('button', { name: 'إيقاف للجميع' }).click();
  await expect(page.getByText('متوقفة للجميع، مهما')).toBeVisible();
});

test('the health page shows what is down, and counts only', async ({ page, context }) => {
  await fakePlatform(context);
  await page.goto('/platform/health');
  const services = page.getByRole('list', { name: 'الخدمات' });
  await expect(services.getByRole('listitem').nth(1)).toContainText('متوقف');
  await expect(page.getByRole('row', { name: /reports/ })).toContainText('2');
  await expect(page.getByRole('row', { name: /حضانة الشروق/ })).toContainText('5,410');
  await expectAccessible(page);
});

for (const locale of ['ar', 'en'] as const) {
  for (const width of [390, 1280]) {
    test(`${locale}: the console fits ${width}px`, async ({ page, context }) => {
      await context.addCookies([
        { name: LOCALE_COOKIE, value: locale, domain: 'localhost', path: '/' },
      ]);
      await page.setViewportSize({ width, height: 844 });
      const { state } = await fakePlatform(context);
      state.grants = [grant(30)];
      for (const [name, path] of [
        ['tenant', `/platform/tenants/${SUNRISE}`],
        ['health', '/platform/health'],
        ['flags', '/platform/flags'],
        ['access', '/platform/break-glass'],
        ['opened', `/platform/break-glass/${GRANT}`],
      ] as const) {
        await page.goto(path);
        await expect(page.locator('main .animate-skeleton')).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectAccessible(page);
        if (process.env.KF_SHOTS) {
          await page.screenshot({
            path: `${process.env.KF_SHOTS}/platform-${name}-${width}-${locale}.png`,
            fullPage: true,
          });
        }
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBe(0);
      }
    });
  }
}

test('PLAT-002 — how far a nursery is, and a check of its file without its data', async ({
  page,
  context,
}) => {
  const { api } = await fakePlatform(context);
  await page.goto('/platform/health');
  await expect(page.getByRole('table', { name: 'الحضانات' })).toContainText(/3.? من .?8/);

  await page.goto(`/platform/tenants/${SUNRISE}`);
  const steps = page.getByRole('list').filter({ hasText: 'دخول المالك إلى حسابه' });
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5');
  await expect(steps.getByRole('listitem')).toHaveCount(8);
  // The next step says what to do.
  await expect(steps.locator('[aria-current=step]')).toContainText('يدعو المالك');
  await expect(steps).toContainText(/90.? من .?96/);

  await page.getByLabel('راجع ملفًا').setInputFiles({
    name: 'sunrise.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('PK'),
  });
  await expect(page.getByText('في الملف أخطاء، وهي مذكورة بالأسفل.')).toBeVisible();
  await expect(page.getByRole('table')).toContainText(/الأطفال · صف .?7/);
  await expectAccessible(page);
  expect(api.writes.map(({ path, body }) => [path, body])).toEqual([
    [`/platform/tenants/${SUNRISE}/import-check`, { file: 'UEs=' }],
  ]);
  expect(dataCalls(api)).toEqual([]);
});
