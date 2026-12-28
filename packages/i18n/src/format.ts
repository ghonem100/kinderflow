/**
 * Number, money and date formatting. Every number and date in the product goes
 * through here, so the two founder decisions below each stay a one-line change.
 */
import type { Locale } from './locale.js';

/**
 * UXD-02 — Western digits (0-9) in Arabic too. DISC-007: not yet confirmed by
 * the founder; this is the documented recommendation (Design §20). `arab`
 * switches the Arabic interface to ٠١٢.
 */
export const ARABIC_DIGITS: 'latn' | 'arab' = 'latn';

/**
 * UXD-03 — Gregorian dates only. DISC-007: not yet confirmed by the founder;
 * this is the documented recommendation (Design §20).
 */
export const CALENDAR = 'gregory';

/** Used until a tenant's own time zone is passed in (API Contract §2.2). */
export const DEFAULT_TIME_ZONE = 'Africa/Cairo';

/** `ar-EG` gives Egyptian month names. `en-GB` puts the day first, as Arabic does. */
const TAGS: Readonly<Record<Locale, string>> = {
  ar: `ar-EG-u-ca-${CALENDAR}-nu-${ARABIC_DIGITS}`,
  en: `en-GB-u-ca-${CALENDAR}-nu-latn`,
};

/** The API's money shape: an integer count of the currency's minor unit. */
export interface Money {
  readonly amount_minor: number;
  readonly currency: string;
}

// Intl constructors are slow enough to notice in a table, so instances are kept.
const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, make: () => T): T {
  const existing = cache.get(key) as T | undefined;
  if (existing) return existing;
  const created = make();
  cache.set(key, created);
  return created;
}

const numberFormat = (locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat =>
  cached(
    `n:${locale}:${JSON.stringify(options)}`,
    () => new Intl.NumberFormat(TAGS[locale], options),
  );

const dateFormat = (locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  cached(
    `d:${locale}:${JSON.stringify(options)}`,
    () => new Intl.DateTimeFormat(TAGS[locale], options),
  );

const LEFT_TO_RIGHT_ISOLATE = '\u2066';
const POP_ISOLATE = '\u2069';
const NO_BREAK_SPACE = '\u00A0';
const MINUS = '\u2212';

/**
 * Digits with a leading minus. The isolate keeps the sign on the left of the
 * number inside right-to-left text, where it would otherwise jump to the end.
 */
function signed(locale: Locale, negative: boolean, digits: string): string {
  if (locale === 'en') return negative ? MINUS + digits : digits;
  return `${LEFT_TO_RIGHT_ISOLATE}${negative ? MINUS : ''}${digits}${POP_ISOLATE}`;
}

export function formatNumber(
  value: number,
  locale: Locale,
  options: Intl.NumberFormatOptions = {},
): string {
  return signed(locale, value < 0, numberFormat(locale, options).format(Math.abs(value)));
}

/** `0.87` becomes `87%`. */
export const formatPercent = (ratio: number, locale: Locale): string =>
  formatNumber(ratio, locale, { style: 'percent', maximumFractionDigits: 1 });

function currencyInfo(currency: string, locale: Locale): { digits: number; label: string } {
  const format = numberFormat(locale, { style: 'currency', currency });
  const label =
    locale === 'en'
      ? currency
      : (format.formatToParts(0).find(({ type }) => type === 'currency')?.value ?? currency);
  return {
    digits: format.resolvedOptions().maximumFractionDigits ?? 2,
    // Intl writes the Arabic abbreviation as "ج.م."; the product writes "ج.م".
    label: label.replace(/\.$/, ''),
  };
}

/**
 * Design §03: the amount, then the currency label, in both languages. Whole
 * amounts drop the fraction. The value never becomes a float: the minor units
 * are split as integers and only the whole part is formatted as a number.
 */
export function formatMoney({ amount_minor, currency }: Money, locale: Locale): string {
  if (!Number.isSafeInteger(amount_minor)) {
    throw new RangeError(`amount_minor must be an integer, got ${amount_minor}`);
  }
  const { digits, label } = currencyInfo(currency, locale);
  const minor = Math.abs(amount_minor);
  const unit = 10 ** digits;
  const fraction = minor % unit;
  const whole = numberFormat(locale, { maximumFractionDigits: 0 }).format(
    (minor - fraction) / unit,
  );

  let amount = whole;
  if (fraction !== 0) {
    const parts = numberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(0);
    const separator = parts.find(({ type }) => type === 'decimal')?.value ?? '.';
    const minorDigits = numberFormat(locale, {
      minimumIntegerDigits: digits,
      useGrouping: false,
    }).format(fraction);
    amount += separator + minorDigits;
  }
  return signed(locale, amount_minor < 0, amount) + NO_BREAK_SPACE + label;
}

export interface DateOptions {
  /** IANA name. Pass the tenant's zone once it is known. */
  readonly timeZone?: string;
}

const toDate = (value: Date | string): Date =>
  typeof value === 'string' ? new Date(value) : value;

/** `18 July 2026`. */
export const formatDate = (
  value: Date | string,
  locale: Locale,
  { timeZone = DEFAULT_TIME_ZONE }: DateOptions = {},
): string => dateFormat(locale, { dateStyle: 'long', timeZone }).format(toDate(value));

/** `07:42`, 24-hour, as in the Design System's own examples. */
export const formatTime = (
  value: Date | string,
  locale: Locale,
  { timeZone = DEFAULT_TIME_ZONE }: DateOptions = {},
): string =>
  dateFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(toDate(value));

export const formatDateTime = (
  value: Date | string,
  locale: Locale,
  options: DateOptions = {},
): string =>
  [formatDate(value, locale, options), formatTime(value, locale, options)].join(
    locale === 'ar' ? '، ' : ', ',
  );
