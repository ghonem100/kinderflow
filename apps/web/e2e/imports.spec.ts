/** KF-S8-PLAT-001: the owner brings the families in from a workbook. */
import type { components } from '@kf/contracts';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { defaults, fakeChildren } from './children-api';
import { expectAccessible, problem, signIn } from './support';

type Schemas = components['schemas'];
type Answer = Schemas['ChildImport'] | 'fails' | 'refused';

const report = (more: Partial<Schemas['ChildImport']> = {}): Schemas['ChildImport'] => ({
  children: { new: 200, existing: 0 },
  guardians: { new: 180, existing: 4 },
  fee_plans: { new: 2, existing: 0 },
  assignments: 200,
  problems: [],
  problem_count: 0,
  written: { children: 0, fee_plans: 0, assignments: 0 },
  remaining: 402,
  ...more,
});

/** Answers one call after the other. The last answer stays. */
async function fakeImport(context: BrowserContext, answers: Answer[]) {
  await signIn(context, 'OWNER');
  return fakeChildren(context, defaults(), ({ path }) => {
    if (path !== '/children/import') return undefined;
    const now = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (now === 'fails') return problem(503, 'SERVICE_UNAVAILABLE');
    if (now === 'refused') {
      const { json, ...rest } = problem(422, 'VALIDATION_FAILED');
      const errors = [{ pointer: '/file', code: 'notAWorkbook', message: 'x' }];
      return { ...rest, json: { ...json, errors } };
    }
    return { json: { data: now } };
  });
}

const choose = (page: Page, name = 'الحضانة.xlsx', label = 'اختر الملف') =>
  page
    .getByLabel(label)
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from('PK') });
const start = (page: Page) => page.getByRole('button', { name: 'استيراد 200 طفل' });

test('the owner sees what a file adds, agrees, and it goes on until all of it is there', async ({
  page,
  context,
}) => {
  const api = await fakeImport(context, [
    report(),
    report({ remaining: 202 }),
    report({ remaining: 40 }),
    report({ remaining: 0 }),
  ]);
  await page.goto('/console/children');
  await page.getByRole('link', { name: 'استيراد من Excel' }).click();
  await expect(page).toHaveURL('/console/import');
  for (const [name, locale] of [
    ['النموذج بالعربية', 'ar'],
    ['النموذج بالإنجليزية', 'en'],
  ] as const) {
    const link = page.getByRole('link', { name });
    await expect(link).toHaveAttribute('href', `/templates/kinderflow-import-${locale}.xlsx`);
    const file = await page.request.get(`/templates/kinderflow-import-${locale}.xlsx`);
    expect((await file.body()).subarray(0, 2).toString()).toBe('PK');
  }

  await choose(page);
  await expect(page.getByText(/180.* جديد، .*4.* موجود بالفعل/)).toBeVisible();
  await expectAccessible(page);
  expect(api.writes.map(({ body }) => body)).toEqual([{ file: 'UEs=', confirm: false }]);

  await start(page).click();
  await expect(page.getByText('تم استيراد 200 طفل')).toBeVisible();
  await expect(page.getByRole('link', { name: 'عرض الأطفال' })).toBeVisible();
  await expectAccessible(page);
  expect(api.writes.slice(1).map(({ body }) => body)).toEqual(
    Array(3).fill({ file: 'UEs=', confirm: true }),
  );
});

test('mistakes are shown with their cells, and nothing can be saved', async ({ page, context }) => {
  const mistake = (row: number): Schemas['ImportProblem'] => ({
    level: 'error',
    sheet: 'children',
    row,
    column: 'guardian1_phone',
    code: 'bad_phone',
  });
  await fakeImport(context, [
    report({
      problems: [
        ...Array.from({ length: 60 }, (_, i) => mistake(i + 2)),
        {
          level: 'warning',
          sheet: 'fee_plans',
          row: 2,
          column: 'plan_name_ar',
          code: 'plan_exists',
        },
      ],
      problem_count: 61,
    }),
    report(),
  ]);
  await page.goto('/console/import');
  await choose(page);
  await expect(page.getByText(/لن يُحفظ شيء/).last()).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  const table = page.getByRole('table');
  await expect(table.getByRole('row').nth(1)).toContainText(/الأطفال · صف .?2/);
  await expect(table.getByRole('row').nth(1)).toContainText('موبايل ولي الأمر الأول');
  await expect(table.getByRole('row')).toHaveCount(51);
  await page.getByRole('button', { name: 'عرض الكل (61)' }).click();
  await expect(table.getByRole('row')).toHaveCount(62);
  await expectAccessible(page);

  // Corrected, and chosen again.
  await choose(page, 'الحضانة.xlsx', 'اختر ملفًا آخر');
  await expect(start(page)).toBeVisible();
  await expect(table).toHaveCount(0);
});

test('after a failure it goes on, and what is no workbook is refused', async ({
  page,
  context,
}) => {
  const api = await fakeImport(context, [
    'refused',
    report(),
    report({ remaining: 100 }),
    'fails',
    report({ remaining: 0 }),
  ]);
  await page.goto('/console/import');
  await choose(page, 'list.csv');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('لا يمكن قراءة هذا الملف');
  expect(api.writes).toEqual([]);
  await choose(page, 'list.xlsx');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('لا يمكن قراءة هذا الملف');

  await choose(page, 'list.xlsx', 'اختر ملفًا آخر');
  await start(page).click();
  await page.getByRole('button', { name: 'متابعة' }).click();
  await expect(page.getByText('تم استيراد 200 طفل')).toBeVisible();
});

test('a file that is there already adds nothing, and one that stands still ends', async ({
  page,
  context,
}) => {
  await fakeImport(context, [
    report({ children: { new: 0, existing: 200 }, remaining: 0 }),
    report(),
  ]);
  await page.goto('/console/import');
  await choose(page);
  await expect(page.getByText('كل ما في هذا الملف موجود في KinderFlow بالفعل.')).toBeVisible();
  await choose(page, 'other.xlsx', 'اختر ملفًا آخر');
  await start(page).click();
  await expect(page.getByRole('button', { name: 'متابعة' })).toBeVisible();
});

test('a branch manager has no import', async ({ page, context }) => {
  await signIn(context, 'BRANCH_MANAGER');
  await fakeChildren(context);
  await page.goto('/console/children');
  await expect(page.getByRole('link', { name: 'إضافة طفل' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'استيراد من Excel' })).toHaveCount(0);
  expect((await page.goto('/console/import'))?.status()).toBe(404);
});
