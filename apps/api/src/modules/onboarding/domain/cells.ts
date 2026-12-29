/** What people type into a cell, as the value that the application keeps. */
import { MAX_AMOUNT_MINOR, mobilePhoneSchema } from '@kf/contracts';

import { dayOfSerial, type CellValue } from '../../../shared-kernel/files/workbook.ts';

/** Marks that change the direction of text, and characters that show nothing. */
const UNSEEN = /[\p{Cc}\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu;

export const westernDigits = (text: string): string =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** On one line, without what nobody sees. */
export const textOf = (value: CellValue | undefined): string =>
  value === undefined
    ? ''
    : String(value)
        .replace(/_x000D_/g, ' ')
        .replace(/[\t\r\n\u00A0]+/g, ' ')
        .replace(UNSEEN, '')
        .replace(/ {2,}/g, ' ')
        .trim();

/** For comparing words: not the spelling of alef, taa marbuta, or yaa, and not accents. */
export const wordKey = (text: string): string =>
  westernDigits(textOf(text))
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640*]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ {2,}/g, ' ')
    .trim();

/** An error that a formula left behind. */
export const isBroken = (text: string): boolean =>
  /^#(REF!|N\/A|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!|SPILL!|CALC!)$/.test(text);

/**
 * YYYY-MM-DD, or null. A text is read as day, month, year, as people in Egypt write it, or as
 * year, month, day. The year needs four digits, so that nobody has to guess the century.
 */
export function dayIn(value: CellValue, from1904: boolean): string | null {
  if (typeof value === 'number') return dayOfSerial(value, from1904);
  if (typeof value === 'boolean') return null;
  const text = westernDigits(textOf(value)).replace(/[T ]00:00(:00(\.0+)?)?Z?$/, '');
  const first = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  const last = /^(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4})$/.exec(text);
  const [year, month, day] = first ? first.slice(1) : last ? last.slice(1).reverse() : [];
  if (!year || !month || !day) return null;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** E.164, or null. A number without a country is Egyptian. */
export function phoneIn(value: CellValue): string | null {
  // Excel shows a long number in its own way and drops the zero that a mobile starts with.
  const typed = typeof value === 'number' ? value.toFixed(0) : westernDigits(textOf(value));
  const digits = typed.replace(/[ ()'.\-/]/g, '');
  const phone = digits.startsWith('+')
    ? digits
    : digits.startsWith('00')
      ? `+${digits.slice(2)}`
      : /^01[0125][0-9]{8}$/.test(digits)
        ? `+2${digits}`
        : /^1[0125][0-9]{8}$/.test(digits)
          ? `+20${digits}`
          : `+${digits}`;
  return mobilePhoneSchema.safeParse(phone).success ? phone : null;
}

/** Whole piastres, or null. Worked out from the digits, because 0.1 is not exact in a number. */
export function piastresIn(value: CellValue): number | null {
  const typed = westernDigits(textOf(value)).replace(/٫/g, '.').replace(/٬/g, ',');
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2})0*)?$/.exec(typed);
  if (!match) return null;
  const amount = Number(`${match[1]!.replaceAll(',', '')}${(match[2] ?? '').padEnd(2, '0')}`);
  return amount >= 1 && amount <= MAX_AMOUNT_MINOR ? amount : null;
}

export function choiceIn<T extends string>(
  value: CellValue,
  words: Readonly<Record<T, readonly string[]>>,
): T | null {
  const key = wordKey(textOf(value));
  const found = (Object.entries(words) as [T, readonly string[]][]).find(
    ([code, texts]) => wordKey(code) === key || texts.some((text) => wordKey(text) === key),
  );
  return found?.[0] ?? null;
}
