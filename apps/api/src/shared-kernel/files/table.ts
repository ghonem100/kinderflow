/** A table as a file for Excel: CSV or XLSX (KF-S4-RPT-005, KF-S7-ANLY-005). */
import { zipOf } from './zip.ts';

export type Cell = string | number | boolean | null;
export interface Table {
  readonly head: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
}

/** So that Excel reads Arabic in a CSV. */
const BYTE_ORDER_MARK = '\uFEFF';
/** Excel takes no longer text in a cell. */
const MAX_TEXT = 32_767;

/** Excel would run a text that starts like a formula. The apostrophe makes it a text. */
function csvCell(value: Cell): string {
  if (typeof value !== 'string') return value === null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const csvOf = ({ head, rows }: Table): Buffer =>
  Buffer.from(
    BYTE_ORDER_MARK + [head, ...rows].map((row) => row.map(csvCell).join(',') + '\r\n').join(''),
  );

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

/** What XML cannot hold is left out, half of a pair of surrogates included. */
const xmlText = (text: string): string =>
  text
    .slice(0, MAX_TEXT)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu, '')
    .replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/** A text is a text here, whatever it starts with, so no formula can come out of it. */
function xlsxCell(value: Cell): string {
  if (value === null || value === '') return '<c/>';
  if (typeof value === 'number') return `<c><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c t="b"><v>${value ? 1 : 0}</v></c>`;
  return `<c t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
}

export function xlsxOf({ head, rows }: Table): Buffer {
  const lines = [head, ...rows].map((row) => `<row>${row.map(xlsxCell).join('')}</row>`);
  const files = {
    '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${LINKS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${LINKS}"><sheets><sheet name="KinderFlow" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${LINKS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${lines.join('')}</sheetData></worksheet>`,
  };
  return zipOf(
    Object.entries(files).map(([name, text]) => ({ name, bytes: Buffer.from(XML + text) })),
  );
}

export const TABLE_FILES = {
  csv: { mime: 'text/csv', write: csvOf },
  xlsx: { mime: `${TYPE}.sheet`, write: xlsxOf },
} as const;
