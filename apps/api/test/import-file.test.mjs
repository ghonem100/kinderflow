/**
 * KF-S8-PLAT-001 — reading a workbook: the file, its cells, its rows, and the rules of the
 * nursery. NEEDS NOTHING BUT `pnpm build`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

import * as cells from '../dist/modules/onboarding/domain/cells.js';
import { checkPlans, place, report } from '../dist/modules/onboarding/domain/check.js';
import { SHEETS } from '../dist/modules/onboarding/domain/columns.js';
import { readWorkbook } from '../dist/modules/onboarding/domain/read.js';
import { setupSteps } from '../dist/modules/platform/domain/setup.js';
import { unzip } from './support/unzip.mjs';
import {
  BadWorkbookError,
  dayOfSerial,
  openWorkbook,
} from '../dist/shared-kernel/files/workbook.js';
import { partsOf, templateFile } from '../../../tooling/import-template/make.mjs';
import { importFile, table, workbook, zip } from './support/workbook.mjs';

const CHILD = {
  child_name_ar: 'ليلى أحمد',
  child_name_en: 'Laila Ahmed',
  date_of_birth: '15/03/2023',
  guardian1_name: 'منى علي',
  guardian1_relationship: 'الأم',
  guardian1_phone: '01001234567',
};
const PLAN = {
  plan_name_ar: 'الباقة الشهرية',
  item_name_ar: 'مصروفات',
  item_type: 'مصروفات',
  item_amount: 2500,
  item_period: 'شهري',
};
const read = (file) => readWorkbook(openWorkbook(file));
const found = ({ problems }) =>
  problems.map(({ row, column, code }) => [row, column, code].join(' '));
const child = (more) => found(read(importFile({ children: [{ ...CHILD, ...more }] })));
const grid = (file, index = 0) =>
  openWorkbook(file)
    .sheets[index].read()
    .map(({ number, cells: row }) => [number, ...row.entries()]);

test('files that Excel libraries and LibreOffice wrote', () => {
  for (const name of ['openpyxl', 'libreoffice']) {
    const file = readFileSync(new URL(`fixtures/workbooks/${name}.xlsx`, import.meta.url));
    const { families, plans, problems } = read(file);
    assert.deepEqual(problems, [], name);
    assert.deepEqual(
      families.map((it) => [it.name.ar, it.dateOfBirth, it.guardians.map(({ phone }) => phone)]),
      [
        ['ليلى أحمد', '2023-03-15', ['+201001234567', '+201112345678']],
        ['يوسف أحمد', '2024-01-01', ['+201001234567']],
      ],
      name,
    );
    assert.deepEqual(
      plans.map((it) => it.components.map(({ amount_minor: minor }) => minor)),
      [[250_050, 100_000]],
      name,
    );
  }
});

test('the templates are up to date, empty, and have every column', () => {
  for (const locale of ['ar', 'en']) {
    const file = readFileSync(templateFile(locale));
    const parts = unzip(file);
    for (const [name, text] of Object.entries(partsOf(locale)))
      assert.ok(parts[name]?.endsWith(text), `run tooling/import-template/make.mjs (${name})`);
    assert.deepEqual(found(read(file)), [' ' + ' no_rows']);
    const [children, plans] = openWorkbook(file).sheets.map((sheet) => [
      ...sheet.read()[0].cells.values(),
    ]);
    for (const [names, id] of [
      [children, 'children'],
      [plans, 'fee_plans'],
    ])
      assert.deepEqual(
        names,
        Object.values(SHEETS[id].columns).map((it) => it[locale]),
      );
  }
});

test('cells: shared strings, rich text, gaps, entities, prefixes', () => {
  const file = (sheet, shared = '') =>
    workbook(
      { a: [] },
      {
        parts: {
          'xl/worksheets/s1.xml': sheet,
          'xl/sharedStrings.xml': shared,
        },
      },
    );
  assert.deepEqual(
    grid(
      file(
        '<x:worksheet><x:row r="3"><x:c r="B3" t="s"><x:v>1</x:v></x:c><x:c r="AA3"><x:f>1+1</x:f><x:v>2</x:v></x:c></x:row></x:worksheet>',
        '<sst><si><t>no</t></si><si><r><t>A &amp; </t></r><r><t>&#x628;</t></r><rPh><t>zz</t></rPh></si></sst>',
      ),
    ),
    [[3, [1, 'A & ب'], [26, 2]]],
  );
  assert.deepEqual(
    grid(
      file(
        '<worksheet><!-- <row> --><row><c t="b"><v>1</v></c><c t="e"><v>#REF!</v></c><c t="str"><v><![CDATA[<b>]]></v></c><c><v> </v></c></row></worksheet>',
      ),
    ),
    [[1, [0, true], [1, '#REF!'], [2, '<b>']]],
  );
});

test('a file that is damaged, locked, or something else is refused', () => {
  const good = importFile({ children: [CHILD] });
  const encrypted = Buffer.from(good);
  const directory = good.indexOf('PK\x01\x02', 0, 'latin1');
  encrypted.writeUInt16LE(encrypted.readUInt16LE(directory + 8) | 1, directory + 8);
  const entity =
    '<!DOCTYPE x [<!ENTITY a "aaaa">]><worksheet><row><c><v>&a;</v></c></row></worksheet>';
  for (const [name, file] of Object.entries({
    empty: Buffer.alloc(0),
    text: Buffer.from('name,phone\nx,y'),
    // What Excel writes for a workbook with a password.
    ole: Buffer.from('d0cf11e0a1b11ae1', 'hex'),
    'other zip': zip({ 'word/document.xml': '<w/>' }),
    encrypted,
    entity: workbook({ الأطفال: [] }, { parts: { 'xl/worksheets/s1.xml': entity } }),
    'open tag': workbook({ الأطفال: [] }, { parts: { 'xl/worksheets/s1.xml': '<row a="' } }),
    bomb: workbook(
      { الأطفال: [] },
      { parts: { 'xl/worksheets/s1.xml': Buffer.alloc(41_000_000, 32) } },
    ),
  }))
    assert.throws(() => read(file), BadWorkbookError, name);
  // Whatever is cut off or changed, it is never another kind of error.
  for (let at = 0; at < good.length; at += 7)
    for (const file of [good.subarray(0, at), flipped(good, at)])
      try {
        read(file);
      } catch (error) {
        assert.ok(error instanceof BadWorkbookError, `at ${at}: ${error.stack}`);
      }
});
const flipped = (file, at) => {
  const copy = Buffer.from(file);
  copy[at] ^= 0xff;
  return copy;
};

test('dates', () => {
  assert.equal(dayOfSerial(45000, false), '2023-03-15');
  assert.equal(dayOfSerial(45000.75, false), '2023-03-15');
  assert.equal(dayOfSerial(45000 - 1462, true), '2023-03-15');
  assert.equal(dayOfSerial(12, false), null);
  for (const text of ['15/3/2023', '15-03-2023', '٢٠٢٣-٠٣-١٥', '١٥/٣/٢٠٢٣', '2023-03-15T00:00:00'])
    assert.equal(cells.dayIn(text, false), '2023-03-15', text);
  for (const text of ['30/02/2023', '15/3/23', '3/15/2023', 'March', true, ''])
    assert.equal(cells.dayIn(text, false), null, String(text));
});

test('phones, amounts and choices as people type them', () => {
  for (const typed of [
    '01001234567',
    1001234567,
    201001234567,
    '+20 100 123 4567',
    '00201001234567',
    '٠١٠٠١٢٣٤٥٦٧',
    '\u200e010-0123-4567',
  ])
    assert.equal(cells.phoneIn(typed), '+201001234567', String(typed));
  for (const typed of ['0100123456', '022345678', 'none', '', 5])
    assert.equal(cells.phoneIn(typed), null, String(typed));

  for (const [typed, minor] of [
    [2500, 250_000],
    [0.1, 10],
    ['2,500.5', 250_050],
    ['٢٬٥٠٠٫٥٠', 250_050],
    ['1.10', 110],
    ['1.234', null],
    [0, null],
    [-5, null],
    ['2500 EGP', null],
    ['2,50', null],
    [1e15, null],
  ])
    assert.equal(cells.piastresIn(typed), minor, String(typed));

  const words = { MOTHER: ['الأم', 'Mother'] };
  for (const typed of ['الام', ' mother ', 'MOTHER'])
    assert.equal(cells.choiceIn(typed, words), 'MOTHER');
  assert.equal(cells.choiceIn('aunt', words), null);
  assert.equal(cells.wordKey(' فَصْل  النجمة* '), cells.wordKey('فصل النجمه'));
});

test('a family with all it can have, and one with the least', () => {
  const file = importFile({
    children: [
      CHILD,
      {
        ...CHILD,
        child_name_ar: 'يوسف أحمد',
        child_name_en: '',
        guardian2_name: 'أحمد سمير',
        guardian2_relationship: 'father',
        guardian2_phone: '01112345678',
        guardian2_email: 'Ahmed@Example.com',
        allergies: 'فول سوداني',
        fee_plan: 'الباقة الشهرية',
        fee_starts_on: '1/1/2027',
      },
    ],
    plans: [PLAN, { ...PLAN, item_name_ar: 'تسجيل', item_type: 'تسجيل', item_period: 'مرة واحدة' }],
  });
  const { families, plans, problems } = read(file);
  assert.deepEqual(problems, []);
  assert.deepEqual(families[0], {
    row: 2,
    name: { ar: 'ليلى أحمد', en: 'Laila Ahmed' },
    dateOfBirth: '2023-03-15',
    branch: '',
    classroom: '',
    guardians: [
      { full_name: 'منى علي', relationship: 'MOTHER', phone: '+201001234567', email: null },
    ],
    allergies: '',
    condition: '',
    fee: null,
  });
  assert.equal(families[1].name.en, 'يوسف أحمد');
  assert.equal(families[1].guardians[1].email, 'ahmed@example.com');
  assert.deepEqual(families[1].fee, { plan: 'الباقة الشهرية', startsOn: '2027-01-01' });
  assert.deepEqual(
    plans.map((plan) => plan.components.map(({ type, period }) => [type, period])),
    [
      [
        ['TUITION', 'MONTHLY'],
        ['REGISTRATION', 'ONCE'],
      ],
    ],
  );
  assert.equal(read(importFile({ children: [CHILD], locale: 'en' })).problems.length, 0);
});

test('every mistake of a row is named at once, with its cell', () => {
  assert.deepEqual(child({ child_name_ar: '' }), ['2 child_name_ar missing']);
  assert.deepEqual(child({ child_name_ar: 'x'.repeat(201) }), ['2 child_name_ar too_long']);
  assert.deepEqual(child({ child_name_ar: '#REF!' }), ['2 child_name_ar bad_value']);
  assert.deepEqual(
    child({ date_of_birth: '3/15/2023', guardian1_phone: '12', guardian1_email: 'x' }),
    ['2 guardian1_phone bad_phone', '2 guardian1_email bad_email', '2 date_of_birth bad_date'],
  );
  assert.deepEqual(child({ guardian1_relationship: 'neighbour' }), [
    '2 guardian1_relationship bad_choice',
  ]);
  assert.deepEqual(child({ guardian2_name: 'أحمد' }), [
    '2 guardian2_relationship missing',
    '2 guardian2_phone missing',
  ]);
  assert.deepEqual(
    child({
      guardian2_name: 'منى علي',
      guardian2_relationship: 'الأم',
      guardian2_phone: '01001234567',
    }),
    ['2 guardian2_phone same_guardian_twice'],
  );
  assert.deepEqual(child({ fee_plan: 'x' }), ['2 fee_starts_on missing']);
  assert.deepEqual(child({ fee_starts_on: '1/1/2027' }), ['2 fee_plan missing']);
});

test('mistakes between rows, and of the file', () => {
  const both = (more) => found(read(importFile({ children: [CHILD, { ...CHILD, ...more }] })));
  assert.deepEqual(both({}), ['3 child_name_ar duplicate_child']);
  assert.deepEqual(both({ child_name_ar: 'ليلي احمد' }), ['3 child_name_ar duplicate_child']);
  assert.deepEqual(both({ child_name_ar: 'يوسف', guardian1_name: 'سارة' }), [
    '3 guardian1_phone phone_of_another',
  ]);
  assert.deepEqual(both({ child_name_ar: 'يوسف', guardian1_name: 'مني على' }), []);

  assert.deepEqual(found(read(workbook({ Sheet1: [] }))), ['  sheet_missing']);
  assert.deepEqual(found(read(importFile({}))), ['  no_rows']);
  assert.deepEqual(
    found(read(importFile({ children: Array.from({ length: 1001 }, () => CHILD) }))),
    ['  too_many_rows'],
  );
  const [head, row] = table('children', [CHILD]);
  assert.deepEqual(found(read(workbook({ الأطفال: [head.slice(1), row.slice(1)] }))), [
    '1 child_name_ar column_missing',
  ]);
  // Columns in another order, with one of their own, and a note under the table.
  const mixed = [head, row].map((it, i) => [i ? 'x' : 'ملاحظات', ...it.toReversed()]);
  assert.deepEqual(read(workbook({ الأطفال: [...mixed, ['a note']] })).families.length, 1);
});

const room = (more) => ({
  id: 'r1',
  nameAr: 'فصل النجوم',
  nameEn: 'Stars',
  status: 'ACTIVE',
  capacity: 2,
  ageMinMonths: 24,
  ageMaxMonths: 48,
  seated: 1,
  ...more,
});
const branch = (more) => ({
  id: 'b1',
  nameAr: 'المعادي',
  nameEn: 'Maadi',
  today: new Date('2026-06-01T00:00:00Z'),
  classrooms: [room()],
  ...more,
});
const family = (more) => ({
  ...read(importFile({ children: [CHILD] })).families[0],
  ...more,
});

test('places: by either name, with an age and a seat that fit', () => {
  const at = (families, branches = [branch()]) => {
    const problems = [];
    const placed = place(families, branches, problems);
    return [placed.map((it) => [it.branchId, it.classroomId]), found({ problems })];
  };
  assert.deepEqual(at([family()]), [[['b1', null]], []]);
  assert.deepEqual(at([family({ branch: 'maadi', classroom: 'STARS' })]), [[['b1', 'r1']], []]);
  const full = family({ classroom: 'فصل النجوم' });
  assert.deepEqual(at([full, { ...full, row: 3 }]), [
    [['b1', 'r1']],
    ['3 classroom classroom_full'],
  ]);
  const two = [branch(), branch({ id: 'b2', nameAr: 'الدقي', nameEn: 'Dokki' })];
  assert.deepEqual(at([family()], two), [[], ['2 branch branch_needed']]);
  assert.deepEqual(at([family()], []), [[], ['2 branch branch_needed']]);
  for (const [more, problem, rooms = room()] of [
    [{ branch: 'x' }, 'branch unknown_branch'],
    [{ classroom: 'x' }, 'classroom unknown_classroom'],
    [{ classroom: 'Stars' }, 'classroom classroom_closed', room({ status: 'ARCHIVED' })],
    [{ classroom: 'Stars', dateOfBirth: '2025-06-01' }, 'classroom age_outside'],
    [{ dateOfBirth: '2026-06-02' }, 'date_of_birth bad_date'],
    [{ dateOfBirth: '1999-12-31' }, 'date_of_birth bad_date'],
  ])
    assert.deepEqual(at([family(more)], [branch({ classrooms: [rooms] })]), [[], [`2 ${problem}`]]);
});

test('plans must be in the file or in the nursery, and errors come first', () => {
  const { plans } = read(importFile({ children: [CHILD], plans: [PLAN] }));
  const of = (plan) => {
    const problems = [];
    const fee = { plan, startsOn: '2027-01-01' };
    checkPlans([family({ fee })], plans, new Set(['old']), problems);
    return found({ problems });
  };
  assert.deepEqual(of('الباقه الشهريه'), []);
  assert.deepEqual(of('OLD'), []);
  assert.deepEqual(of('new'), ['2 fee_plan unknown_plan']);

  const problem = (level, row) => ({
    level,
    sheet: 'children',
    row,
    column: null,
    code: 'missing',
  });
  const many = Array.from({ length: 600 }, (_, i) => problem('warning', i + 2));
  const { problems, problem_count: count } = report([...many, problem('error', 900)]);
  assert.deepEqual([problems.length, count, problems[0].level], [500, 601, 'error']);
});

test('the steps of setting up', () => {
  const none = {
    owners: 0,
    branches: 0,
    classrooms: 0,
    other_staff: 0,
    children: 0,
    fee_plans: 0,
    with_plan: 0,
    first_invoice_at: null,
  };
  const done = (more) =>
    setupSteps({ ...none, ...more })
      .filter((it) => it.done)
      .map((it) => it.step);
  assert.deepEqual(done({}), []);
  assert.deepEqual(done({ owners: 1, children: 3, with_plan: 2 }), ['owner', 'children']);
  assert.deepEqual(done({ children: 3, with_plan: 3, first_invoice_at: new Date() }), [
    'children',
    'assignments',
    'first_invoice',
  ]);
});
