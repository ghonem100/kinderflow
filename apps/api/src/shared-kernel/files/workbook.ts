/**
 * Reads the cells of an .xlsx file (KF-S8-PLAT-001), as Excel, Google Sheets and LibreOffice
 * write it. Values only: a formula gives what it last came to, and formats are ignored, so a
 * date is the number that Excel keeps for it (`dayOfSerial`).
 *
 * Written by hand, because the libraries for it unpack whatever they are given. The scanner
 * looks at each character once and knows no entities but the five of XML, so neither a ZIP
 * bomb nor an entity bomb gets anywhere.
 */
import { BadZipError, ZipReader } from './unzip.ts';

export type CellValue = string | number | boolean;
export interface SheetRow {
  /** As the spreadsheet counts, from 1. */
  readonly number: number;
  /** By column, from 0. An empty cell is missing. */
  readonly cells: ReadonlyMap<number, CellValue>;
}
export interface Workbook {
  readonly sheets: readonly { readonly name: string; readonly read: () => readonly SheetRow[] }[];
  /** Files from an old Excel for Mac count their days from 1904. */
  readonly from1904: boolean;
}
export class BadWorkbookError extends Error {}

const MAX_UNPACKED = 40_000_000;
const MAX_COLUMNS = 200;

interface Tag {
  readonly kind: 'open' | 'close' | 'empty';
  /** Without the prefix of a namespace. */
  readonly name: string;
  readonly attributes: string;
}

const local = (name: string): string => name.slice(name.indexOf(':') + 1);

/** Calls back for each tag and each text between two tags. */
function scan(xml: string, onTag: (tag: Tag) => void, onText: (raw: string) => void): void {
  let at = 0;
  while (at < xml.length) {
    const open = xml.indexOf('<', at);
    if (open < 0) break;
    if (open > at) onText(unescape(xml.slice(at, open)));
    if (xml.startsWith('<!--', open)) at = after(xml, '-->', open);
    else if (xml.startsWith('<?', open)) at = after(xml, '?>', open);
    else if (xml.startsWith('<![CDATA[', open)) {
      at = after(xml, ']]>', open);
      onText(xml.slice(open + 9, at - 3));
    } else if (xml.startsWith('<!', open)) throw new BadWorkbookError('a DOCTYPE');
    else {
      const end = endOfTag(xml, open);
      const inner = xml.slice(open + 1, end);
      const closing = inner.startsWith('/');
      const empty = inner.endsWith('/');
      const body = inner.slice(closing ? 1 : 0, empty ? -1 : undefined);
      const space = body.search(/\s/);
      onTag({
        kind: closing ? 'close' : empty ? 'empty' : 'open',
        name: local(space < 0 ? body : body.slice(0, space)),
        attributes: space < 0 ? '' : body.slice(space),
      });
      at = end + 1;
    }
  }
}

function after(xml: string, mark: string, from: number): number {
  const end = xml.indexOf(mark, from);
  if (end < 0) throw new BadWorkbookError('damaged');
  return end + mark.length;
}

/** A `>` inside quotes does not end a tag. */
function endOfTag(xml: string, from: number): number {
  let quote = '';
  for (let i = from + 1; i < xml.length; i += 1) {
    const c = xml[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  throw new BadWorkbookError('damaged');
}

const ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};
const unescape = (text: string): string =>
  text.includes('&')
    ? text.replace(
        /&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z]{2,4}));/gi,
        (all, hex, dec, name) => {
          if (name) return ENTITIES[(name as string).toLowerCase()] ?? all;
          const code = hex ? parseInt(hex as string, 16) : Number(dec);
          return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        },
      )
    : text;

function attribute({ attributes }: Tag, name: string): string | null {
  const match = new RegExp(`\\s(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match ? unescape(match[1] ?? match[2] ?? '') : null;
}

/** The texts that cells point at, in order. How it is pronounced (`rPh`) is left out. */
function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let text = '';
  let inText = false;
  let spoken = false;
  scan(
    xml,
    ({ kind, name }) => {
      if (name === 'si') {
        if (kind !== 'open') strings.push(text);
        text = '';
      } else if (name === 't') inText = kind === 'open';
      else if (name === 'rPh') spoken = kind === 'open';
    },
    (raw) => {
      if (inText && !spoken) text += raw;
    },
  );
  return strings;
}

/** `BC12` is column 54. Null for what is not such a name. */
function columnOf(reference: string | null): number | null {
  const letters = /^([A-Z]{1,3})[0-9]/.exec(reference ?? '')?.[1];
  if (!letters) return null;
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function valueOf(type: string | null, raw: string, shared: readonly string[]): CellValue | null {
  if (type === 's') return shared[Number(raw)] ?? null;
  if (type === 'b') return raw.trim() === '1';
  // `e` is an error such as #REF!, which no column accepts.
  if (type === 'str' || type === 'inlineStr' || type === 'e' || type === 'd') return raw;
  if (raw.trim() === '') return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : raw;
}

function rowsOf(xml: string, shared: readonly string[]): SheetRow[] {
  const rows: SheetRow[] = [];
  let row = 0;
  let column = -1;
  let cells = new Map<number, CellValue>();
  let type: string | null = null;
  let text = '';
  let inCell = false;
  let inValue = false;
  const endCell = () => {
    const value = inCell ? valueOf(type, text, shared) : null;
    if (value !== null && value !== '' && column < MAX_COLUMNS) cells.set(column, value);
    inCell = false;
  };
  const endRow = () => {
    if (cells.size > 0) rows.push({ number: row, cells });
    cells = new Map();
  };
  scan(
    xml,
    (tag) => {
      const { kind, name } = tag;
      if (name === 'row') {
        if (kind === 'close') return endRow();
        row = Number(attribute(tag, 'r') ?? row + 1);
        column = -1;
      } else if (name === 'c') {
        if (kind === 'close') return endCell();
        column = columnOf(attribute(tag, 'r')) ?? column + 1;
        type = attribute(tag, 't');
        text = '';
        inCell = kind === 'open';
      } else if (name === 'v' || name === 't') inValue = kind === 'open';
    },
    (raw) => {
      if (inCell && inValue) text += raw;
    },
  );
  return rows;
}

export function openWorkbook(file: Buffer): Workbook {
  try {
    const zip = new ZipReader(file, MAX_UNPACKED);
    const xml = (name: string): string | null => zip.read(name)?.toString('utf8') ?? null;
    const targets = new Map<string, string>();
    scan(
      xml('xl/_rels/workbook.xml.rels') ?? '',
      (tag) => {
        if (tag.name !== 'Relationship') return;
        const target = attribute(tag, 'Target') ?? '';
        targets.set(
          attribute(tag, 'Id') ?? '',
          target.startsWith('/') ? target.slice(1) : `xl/${target}`,
        );
      },
      () => undefined,
    );
    const book = xml('xl/workbook.xml');
    if (book === null) throw new BadWorkbookError('no workbook in it');
    let from1904 = false;
    let shared: readonly string[] | undefined;
    const sheets: { name: string; read: () => readonly SheetRow[] }[] = [];
    scan(
      book,
      (tag) => {
        if (tag.name === 'workbookPr')
          from1904 = ['1', 'true'].includes(attribute(tag, 'date1904') ?? '');
        if (tag.name !== 'sheet') return;
        const target = targets.get(attribute(tag, 'id') ?? '');
        if (target === undefined) return;
        sheets.push({
          name: attribute(tag, 'name') ?? '',
          read: () =>
            guarded(() => {
              shared ??= sharedStrings(xml('xl/sharedStrings.xml') ?? '');
              return rowsOf(xml(target) ?? '', shared);
            }),
        });
      },
      () => undefined,
    );
    return { sheets, from1904 };
  } catch (error) {
    throw asBad(error);
  }
}

const asBad = (error: unknown): unknown =>
  error instanceof BadZipError ? new BadWorkbookError(error.message, { cause: error }) : error;
function guarded<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw asBad(error);
  }
}

const DAY_MS = 86_400_000;
/** The day of an Excel date, as YYYY-MM-DD. Null for a number that is none. */
export function dayOfSerial(serial: number, from1904: boolean): string | null {
  const days = Math.floor(serial) + (from1904 ? 1462 : 0);
  // Before March 1900 Excel counts a day that never was.
  if (days < 61 || days > 109_574) return null;
  return new Date(Date.UTC(1899, 11, 30) + days * DAY_MS).toISOString().slice(0, 10);
}
