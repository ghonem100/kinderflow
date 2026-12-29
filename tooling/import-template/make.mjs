#!/usr/bin/env node
/**
 * Writes the two workbooks that a nursery fills in for the data import (KF-S8-PLAT-001).
 *
 *   pnpm build && node tooling/import-template/make.mjs
 *
 * The columns and the words in the lists come from the API, so a template always has the
 * names that the import reads. `apps/api/test/import-file.test.mjs` fails when the committed
 * files are older than the columns.
 */
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import {
  ITEM_TYPES,
  PERIODS,
  RELATIONSHIPS,
  SHEETS,
} from '../../apps/api/dist/modules/onboarding/domain/columns.js';
import { zipOf } from '../../apps/api/dist/shared-kernel/files/zip.js';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
/** Rows that get lists and formats. The import takes a thousand children. */
const LAST_ROW = 1001;

/** Indexes of `cellXfs` in the styles below. */
const STYLE = { plain: 0, required: 1, optional: 2, text: 3, date: 4, title: 5, wrapped: 6 };

const LISTS = {
  guardian1_relationship: RELATIONSHIPS,
  guardian2_relationship: RELATIONSHIPS,
  item_type: ITEM_TYPES,
  item_period: PERIODS,
};
const DATES = new Set(['date_of_birth', 'fee_starts_on']);
const NUMBERS = new Set(['item_amount']);

const GUIDE = {
  ar: {
    sheet: 'تعليمات',
    lines: [
      ['كيف تملأ هذا الملف', STYLE.title],
      [
        'اكتب بيانات كل طفل في صف واحد في ورقة «الأطفال». لا تغيّر أسماء الأعمدة ولا أسماء الأوراق.',
      ],
      ['الأعمدة ذات الخلفية الداكنة مطلوبة، والباقي اختياري.'],
      ['', STYLE.plain],
      ['ورقة الأطفال', STYLE.title],
      [
        'الفرع والفصل: اكتب الاسم كما هو في KinderFlow. إذا كان للحضانة فرع واحد يمكنك ترك الفرع فارغًا. الطفل بلا فصل يُسجَّل وينتظر التسكين.',
      ],
      ['التواريخ: يوم/شهر/سنة، مثل 15/03/2023.'],
      [
        'ولي الأمر الأول هو المسؤول الرئيسي، ويُضاف تلقائيًا إلى من يستلمون الطفل. ولي الأمر الثاني لا يُضاف إلى قائمة الاستلام إلا إذا أضفته من التطبيق.',
      ],
      [
        'الموبايل: لكل ولي أمر رقم خاص به. الإخوة: اكتب اسم ولي الأمر ورقمه بنفس الطريقة مع كل طفل ليُربطوا معًا.',
      ],
      [
        'الحساسية والحالة الصحية: اكتب ما يجب أن تعرفه المعلمة فقط، في 200 حرف. يظهر تنبيهًا بجوار اسم الطفل.',
      ],
      ['خطة الرسوم: اسم خطة من ورقة «خطط الرسوم» أو من التطبيق، ومعها تاريخ بدايتها.'],
      ['', STYLE.plain],
      ['ورقة خطط الرسوم', STYLE.title],
      [
        'كل صف بند واحد. البنود التي لها اسم الخطة نفسه تكوّن خطة واحدة، مثل مصروفات شهرية ورسوم تسجيل لمرة واحدة.',
      ],
      ['المبلغ بالجنيه، مثل 2500 أو 2500.50.'],
      ['', STYLE.plain],
      [
        'لا تكتب أرقامًا قومية في هذا الملف. احذف نسخك منه بعد الاستيراد لأنه يحتوي على بيانات أطفال.',
      ],
      ['يمكنك رفع الملف نفسه أكثر من مرة: لا يتكرر أي طفل.'],
    ],
  },
  en: {
    sheet: 'Instructions',
    lines: [
      ['How to fill in this file', STYLE.title],
      [
        'Write each child on one row of the sheet “Children”. Do not change the names of the columns or the sheets.',
      ],
      ['Columns with a dark heading are required. The others are optional.'],
      ['', STYLE.plain],
      ['The sheet Children', STYLE.title],
      [
        'Branch and classroom: the name as it is in KinderFlow. With one branch only, you can leave the branch empty. A child without a classroom is registered and waits for a place.',
      ],
      ['Dates: day/month/year, such as 15/03/2023.'],
      [
        'The first guardian is the primary one, and may collect the child from the start. The second one is not on the pickup list until you add them in the application.',
      ],
      [
        'Mobile: each guardian needs a number of their own. For siblings, write the name and the number of the guardian in the same way for each child, and they are linked.',
      ],
      [
        'Allergies and health condition: only what the teacher must know, in 200 letters. It shows as an alert beside the name of the child.',
      ],
      [
        'Fee plan: the name of a plan in the sheet “Fee plans” or in the application, with the day it starts.',
      ],
      ['', STYLE.plain],
      ['The sheet Fee plans', STYLE.title],
      [
        'Each row is one item. Items with the same plan name make one plan, such as a monthly tuition and a registration fee that is paid once.',
      ],
      ['Amounts in Egyptian pounds, such as 2500 or 2500.50.'],
      ['', STYLE.plain],
      [
        'Write no national ID numbers in this file. Delete your copies after the import, because they hold data of children.',
      ],
      ['You can upload the same file more than once: no child is added twice.'],
    ],
  },
};

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cell = (text, style) =>
  text === ''
    ? `<c s="${style}"/>`
    : `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(text)}</t></is></c>`;

/** 0 is A, 26 is AA. */
const letter = (index) =>
  (index >= 26 ? letter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

const styles = `<styleSheet xmlns="${MAIN}"><fonts count="4"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FF17324D"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF0D7377"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0D7377"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD6ECEC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf fontId="2" fillId="3" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="49" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf fontId="3" applyFont="1"/><xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`;

const view = (locale, more = '') =>
  `<sheetViews><sheetView workbookViewId="0"${locale === 'ar' ? ' rightToLeft="1"' : ''}>${more}</sheetView></sheetViews>`;

function dataSheet(locale, id) {
  const columns = Object.entries(SHEETS[id].columns);
  const index = locale === 'ar' ? 0 : 1;
  const widths = columns.map(([name], i) => {
    const style = DATES.has(name) ? STYLE.date : NUMBERS.has(name) ? STYLE.plain : STYLE.text;
    return `<col min="${i + 1}" max="${i + 1}" width="24" style="${style}" customWidth="1"/>`;
  });
  const head = columns.map(([, column]) =>
    cell(column[locale], column.required ? STYLE.required : STYLE.optional),
  );
  const lists = columns.flatMap(([name], i) => {
    const words = LISTS[name];
    if (!words) return [];
    const options = Object.values(words).map((texts) => texts[index]);
    const range = `${letter(i)}2:${letter(i)}${LAST_ROW}`;
    return `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${range}"><formula1>"${escape(options.join(','))}"</formula1></dataValidation>`;
  });
  return `<worksheet xmlns="${MAIN}">${view(locale, '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>')}<cols>${widths.join('')}</cols><sheetData><row r="1" ht="36" customHeight="1">${head.join('')}</row></sheetData><dataValidations count="${lists.length}">${lists.join('')}</dataValidations></worksheet>`;
}

const guideSheet = (locale) =>
  `<worksheet xmlns="${MAIN}">${view(locale)}<cols><col min="1" max="1" width="110" customWidth="1"/></cols><sheetData>${GUIDE[
    locale
  ].lines
    .map(([text, style = STYLE.wrapped]) => `<row>${cell(text, style)}</row>`)
    .join('')}</sheetData></worksheet>`;

/** The files inside the workbook, by name. */
export function partsOf(locale) {
  const sheets = [
    [SHEETS.children[locale], dataSheet(locale, 'children')],
    [SHEETS.fee_plans[locale], dataSheet(locale, 'fee_plans')],
    [GUIDE[locale].sheet, guideSheet(locale)],
  ];
  const each = (write) => sheets.map(([name], i) => write(i + 1, name)).join('');
  return {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`)}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${LINKS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${LINKS}"><sheets>${each((n, name) => `<sheet name="${escape(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${LINKS}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId9" Type="${LINKS}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    ...Object.fromEntries(sheets.map(([, xml], i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])),
  };
}

export const templateFile = (locale) =>
  new URL(`../../apps/web/public/templates/kinderflow-import-${locale}.xlsx`, import.meta.url);

if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const locale of ['ar', 'en']) {
    const entries = Object.entries(partsOf(locale));
    writeFileSync(
      templateFile(locale),
      zipOf(entries.map(([name, text]) => ({ name, bytes: Buffer.from(XML + text) }))),
    );
    process.stdout.write(`${fileURLToPath(templateFile(locale))}\n`);
  }
