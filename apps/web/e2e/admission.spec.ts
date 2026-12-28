/** KF-S2-FE-CON-001 and KF-S2-QA-003: a child is admitted, in Arabic and in English. */
import { expect, test, type Page } from '@playwright/test';
import { LOCALE_COOKIE } from '../lib/locale-cookie';
import {
  BRANCH,
  LAYLA,
  MONA,
  FULL_ROOM,
  OTHER_BRANCH,
  ROOM,
  child,
  fakeChildren,
  type Call,
} from './children-api';
import { expectAccessible, problem, signIn } from './support';

const ADMISSION = '/console/admissions';
const isAdmission = ({ method, path }: Call) => method === 'POST' && path === '/children';
const admitted = { status: 201, json: { data: child(LAYLA, 'ليلى أحمد', 'Layla Ahmed') } };
const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const next = (page: Page) => page.getByRole('button', { name: /^(التالي|Next)$/ }).click();
const submit = (page: Page) =>
  page.getByRole('button', { name: /^(تسجيل الطفل|Admit the child)$/ }).click();
const step = (page: Page) => page.locator('#admission-step');

async function fillChild(page: Page) {
  await field(page, '/name/ar').fill('ليلى أحمد');
  await field(page, '/name/en').fill('Layla Ahmed');
  await field(page, '/date_of_birth').fill('2023-10-05');
}
async function fillGuardian(page: Page) {
  await field(page, '/guardians/0/profile/full_name').fill('منى سالم');
  await field(page, '/guardians/0/profile/phone').fill('01012345678');
  await field(page, '/guardians/0/relationship').selectOption('MOTHER');
}
async function toPlacement(page: Page) {
  await fillChild(page);
  await next(page);
  await fillGuardian(page);
  await next(page);
  await field(page, '/branch_id').selectOption(BRANCH);
}

for (const locale of ['ar', 'en'] as const) {
  test(`QA-003: admission from the list to the invitation (${locale})`, async ({
    page,
    context,
    baseURL,
  }, info) => {
    await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL ?? '' }]);
    await signIn(context, 'RECEPTIONIST');
    const api = await fakeChildren(context);
    api.answer = (call) => (isAdmission(call) ? admitted : undefined);
    const shot = async (name: string) =>
      info.attach(`${name}-${locale}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: 'image/png',
      });

    await page.goto(ADMISSION);
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    await fillChild(page);
    await page.getByRole('button', { name: /^(إضافة سجل صحي|Add a health record)$/ }).click();
    await field(page, '/medical_records/0/category').selectOption('ALLERGY');
    await field(page, '/medical_records/0/summary').fill('حساسية من الفول السوداني');

    // The first step sits at the start of the line, and the last at its end.
    const [first, last] = await Promise.all(
      [0, 2].map((index) => page.locator('main ol > li').nth(index).boundingBox()),
    );
    expect((first?.x ?? 0) > (last?.x ?? 0)).toBe(locale === 'ar');
    await expectAccessible(page);
    await shot('child');
    await next(page);

    await expect(step(page)).toBeFocused();
    await fillGuardian(page);
    // A phone number reads left to right in both languages.
    await expect(field(page, '/guardians/0/profile/phone')).toHaveCSS('direction', 'ltr');
    await field(page, '/consents/PHOTO_INTERNAL').first().check();
    await field(page, '/consents/PHOTO_GROUP').last().check();
    await expectAccessible(page);
    await shot('guardians');
    await next(page);

    await field(page, '/branch_id').selectOption(BRANCH);
    await field(page, '/classroom_id').selectOption(ROOM);
    await expect(page.locator('html')).toHaveJSProperty(
      'scrollWidth',
      await page.evaluate(() => document.documentElement.clientWidth),
    );
    const back = await page.getByRole('button', { name: /^(السابق|Back)$/ }).boundingBox();
    const send = await page
      .getByRole('button', { name: /^(تسجيل الطفل|Admit the child)$/ })
      .boundingBox();
    expect((back?.x ?? 0) > (send?.x ?? 0)).toBe(locale === 'ar');
    await expectAccessible(page);
    await shot('classroom');
    await submit(page);

    await expect(
      page.getByRole('heading', {
        name: locale === 'ar' ? 'تم تسجيل ليلى أحمد' : 'Layla Ahmed is admitted',
      }),
    ).toBeFocused();
    await expect(
      page.getByRole('link', { name: /^(فتح ملف الطفل|Open the child's record)$/ }),
    ).toHaveAttribute('href', `/console/children/${LAYLA}`);
    await expectAccessible(page);
    await shot('done');

    expect(api.writes.filter(isAdmission).map(({ body }) => body)).toEqual([
      {
        name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' },
        date_of_birth: '2023-10-05',
        branch_id: BRANCH,
        classroom_id: ROOM,
        guardians: [
          {
            profile: { full_name: 'منى سالم', phone: '+201012345678' },
            relationship: 'MOTHER',
            is_primary: true,
          },
        ],
        medical_records: [
          expect.objectContaining({ category: 'ALLERGY', summary: 'حساسية من الفول السوداني' }),
        ],
        consents: [
          { type: 'PHOTO_INTERNAL', granted: true },
          { type: 'PHOTO_GROUP', granted: false },
        ],
      },
    ]);

    // The draft is gone with the admission.
    await page.goto(ADMISSION);
    await expect(field(page, '/name/ar')).toHaveValue('');
  });
}

test('on a phone every group stays inside the form', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  await page.goto(ADMISSION);
  await fillChild(page);
  await page.getByRole('button', { name: 'إضافة سجل صحي' }).click();
  const inside = () =>
    page.locator('main form').evaluate((form) => {
      const outer = form.getBoundingClientRect();
      return [...form.querySelectorAll('fieldset, input, select, textarea')]
        .map((node) => node.getBoundingClientRect())
        .filter(({ width }) => width > 0)
        .every(({ left, right }) => left >= outer.left && right <= outer.right);
    });
  expect(await inside()).toBe(true);
  await page.getByRole('button', { name: 'حذف' }).click();
  await next(page);
  await expect(step(page)).toHaveText('أولياء الأمور');
  expect(await inside()).toBe(true);
});

test('a step does not let a mistake through', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  await page.goto(ADMISSION);
  await next(page);
  await expect(field(page, '/name/ar')).toBeFocused();
  await expect(field(page, '/guardians/0/profile/phone')).toBeHidden();
  await fillChild(page);
  await next(page);

  await fillGuardian(page);
  await field(page, '/guardians/0/is_primary').uncheck();
  await next(page);
  await expect(page.locator('[data-pointer="/guardians"]')).toBeFocused();
  await expect(page.getByText('حدد ولي أمر أساسيًا واحدًا على الأقل.')).toBeVisible();
  await field(page, '/guardians/0/is_primary').check();
  await next(page);
  await expect(step(page)).toHaveText('الفصل والرسوم');
});

test('AC1: an answer from the server leads to the field, in its step', async ({
  page,
  context,
}) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  api.answer = (call) => {
    if (!isAdmission(call)) return undefined;
    const refused = problem(422, 'VALIDATION_FAILED');
    const errors = [{ pointer: '/guardians/0/profile/phone', code: 'invalid', message: 'x' }];
    return { ...refused, json: { ...refused.json, errors } };
  };
  await page.goto(ADMISSION);
  await toPlacement(page);
  await submit(page);
  await expect(step(page)).toHaveText('أولياء الأمور');
  await expect(field(page, '/guardians/0/profile/phone')).toBeFocused();
  await expect(field(page, '/guardians/0/profile/phone')).toHaveAttribute('aria-invalid', 'true');
});

test('AC2: closing the page keeps the draft, without ID numbers', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  await page.goto(ADMISSION);
  await fillChild(page);
  await next(page);
  await fillGuardian(page);
  await field(page, '/guardians/0/profile/national_id').fill('29001011234321');
  await page.getByRole('button', { name: 'إضافة ولي أمر آخر' }).click();
  await field(page, '/guardians/1/profile/full_name').fill('أحمد علي');
  await field(page, '/guardians/1/profile/phone').fill('01112345678');
  await field(page, '/guardians/1/relationship').selectOption('FATHER');
  await field(page, '/consents/PHOTO_GROUP').last().check();
  await next(page);
  await field(page, '/branch_id').selectOption(OTHER_BRANCH);
  const kept = () =>
    page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const open = indexedDB.open('kf-query-cache');
          open.onsuccess = () => {
            const all = open.result.transaction('cache').objectStore('cache').getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(JSON.stringify(all.result));
            };
          };
        }),
    );
  await expect.poll(kept).toContain(OTHER_BRANCH);
  expect(await kept()).not.toContain('29001011234321');
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto(ADMISSION);
  await expect(reopened.getByText('أكمل من حيث توقفت.')).toBeVisible();
  await expect(reopened.getByText('لا تُحفظ أرقام الهوية في المسودة.')).toBeVisible();
  await expect(step(reopened)).toHaveText('الفصل والرسوم');
  await expect(field(reopened, '/branch_id')).toHaveValue(OTHER_BRANCH);
  await submit(reopened);
  await expect.poll(() => api.writes.filter(isAdmission).length).toBe(1);
  expect(api.writes.find(isAdmission)?.body).toMatchObject({
    name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' },
    branch_id: OTHER_BRANCH,
    guardians: [{ is_primary: true }, { profile: { full_name: 'أحمد علي' }, is_primary: false }],
    consents: [{ type: 'PHOTO_GROUP', granted: false }],
  });
});

test('starting over empties the form and the draft', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  await page.goto(ADMISSION);
  await fillChild(page);
  await next(page);
  await expect(step(page)).toHaveText('أولياء الأمور');
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole('button', { name: 'البدء من جديد' }).click();
  await expect(step(page)).toHaveText('الطفل');
  await expect(field(page, '/name/ar')).toHaveValue('');
  await page.reload();
  await expect(field(page, '/name/ar')).toHaveValue('');
});

test('AC3: a full classroom is explained, and the owner may go past it', async ({
  page,
  context,
}) => {
  await signIn(context, 'OWNER');
  const api = await fakeChildren(context);
  api.answer = (call) => {
    if (!isAdmission(call)) return undefined;
    const { placement_override } = call.body as { placement_override?: object };
    return placement_override ? admitted : problem(422, 'CLASSROOM_CAPACITY_EXCEEDED');
  };
  await page.goto(ADMISSION);
  await toPlacement(page);
  await field(page, '/classroom_id').selectOption(FULL_ROOM);
  await submit(page);
  await expect(field(page, '/classroom_id')).toBeFocused();
  await expect(page.locator('main')).not.toContainText('CLASSROOM_CAPACITY_EXCEEDED');
  await field(page, '/placement_override/reason').fill('شقيقته في الفصل نفسه');
  await submit(page);
  await expect(page.getByRole('heading', { name: 'تم تسجيل ليلى أحمد' })).toBeVisible();
  const [refused, accepted] = api.writes.filter(isAdmission);
  expect(accepted?.body).toMatchObject({
    placement_override: { reason: 'شقيقته في الفصل نفسه' },
  });
  // Another request, so another key.
  expect(accepted?.headers['idempotency-key']).not.toBe(refused?.headers['idempotency-key']);
});

test('sending again after a lost answer keeps the key', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  const api = await fakeChildren(context);
  const answers = [problem(500, 'INTERNAL_ERROR'), problem(409, 'DUPLICATE_RESOURCE'), admitted];
  api.answer = (call) => (isAdmission(call) ? answers.shift() : undefined);
  await page.goto(ADMISSION);
  await toPlacement(page);
  await submit(page);
  await expect(page.locator('main form').getByRole('alert')).toBeVisible();
  await submit(page);
  await expect(page.getByRole('heading', { name: 'تم تسجيل ليلى أحمد' })).toBeVisible();
  const keys = api.writes.filter(isAdmission).map(({ headers }) => headers['idempotency-key']);
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
});

test('the parent of a sister is found, not entered again', async ({ page, context }) => {
  await signIn(context, 'RECEPTIONIST');
  const api = await fakeChildren(context);
  await page.goto(ADMISSION);
  await fillChild(page);
  await next(page);
  const search = page.getByLabel('البحث عن ولي أمر مسجل');
  await search.fill('لا أحد');
  await expect(page.getByText('لا توجد نتائج. اكتب بيانات ولي الأمر.')).toBeVisible();
  await search.fill('منى');
  await expectAccessible(page);
  await page.getByRole('button', { name: /منى سالم.*ولي أمر: ليلى أحمد/ }).click();
  const chosen = page.getByRole('group', { name: 'منى سالم مسجل من قبل' });
  await expect(chosen).toBeFocused();
  await expect(field(page, '/guardians/0/profile/full_name')).toHaveCount(0);

  // The draft keeps who was chosen.
  await field(page, '/guardians/0/relationship').selectOption('MOTHER');
  await page.waitForTimeout(500);
  await page.reload();
  await expect(chosen).toBeVisible();
  await expect(field(page, '/guardians/0/relationship')).toHaveValue('MOTHER');
  await next(page);
  await field(page, '/branch_id').selectOption(BRANCH);
  await submit(page);
  await expect.poll(() => api.writes.filter(isAdmission).length).toBe(1);
  expect(api.writes.find(isAdmission)?.body).toMatchObject({
    guardians: [{ guardian_id: MONA, relationship: 'MOTHER', is_primary: true }],
  });
});
