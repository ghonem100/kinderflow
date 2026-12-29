/** An .xlsx file with the given sheets, for tests of the import. */
import { Buffer } from 'node:buffer';

import { zipOf } from '../../dist/shared-kernel/files/zip.js';
import { SHEETS } from '../../dist/modules/onboarding/domain/columns.js';

const escape = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cell = (value) => {
  if (value === undefined || value === null || value === '') return '<c/>';
  if (typeof value === 'number') return `<c><v>${value}</v></c>`;
  return `<c t="inlineStr"><is><t xml:space="preserve">${escape(String(value))}</t></is></c>`;
};
const NS = 'http://schemas.openxmlformats.org';

export const zip = (parts) =>
  zipOf(Object.entries(parts).map(([name, text]) => ({ name, bytes: Buffer.from(text) })));

/** `sheets`: names with rows of values. */
export function workbook(sheets, { workbookPr = '', parts = {} } = {}) {
  const names = Object.keys(sheets);
  return zip({
    'xl/workbook.xml': `<workbook xmlns:r="${NS}/officeDocument/2006/relationships">${workbookPr}<sheets>${names
      .map((name, i) => `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`)
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names
      .map((_, i) => `<Relationship Id="r${i + 1}" Target="worksheets/s${i + 1}.xml"/>`)
      .join('')}</Relationships>`,
    ...Object.fromEntries(
      Object.values(sheets).map((rows, i) => [
        `xl/worksheets/s${i + 1}.xml`,
        `<worksheet><sheetData>${rows
          .map((row) => `<row>${row.map(cell).join('')}</row>`)
          .join('')}</sheetData></worksheet>`,
      ]),
    ),
    ...parts,
  });
}

/** Rows of objects by column id, under the headings of a language. */
export const table = (sheet, rows, locale = 'ar') => {
  const columns = Object.entries(SHEETS[sheet].columns);
  return [
    columns.map(([, column]) => column[locale]),
    ...rows.map((row) => columns.map(([id]) => row[id])),
  ];
};

export const importFile = ({ children = [], plans, locale = 'ar' }) =>
  workbook({
    [SHEETS.children[locale]]: table('children', children, locale),
    ...(plans ? { [SHEETS.fee_plans[locale]]: table('fee_plans', plans, locale) } : {}),
  });
