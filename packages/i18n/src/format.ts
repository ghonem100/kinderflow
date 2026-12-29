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
    const written = numberFormat(locale, {
      minimumIntegerDigits: digits,
      useGrouping: false,
    }).format(fraction);
    amount += separator + written;
  }
  return signed(locale, amount_minor < 0, amount) + NO_BREAK_SPACE + label;
}

/**
 * `120 ألف ج.م` or `120K EGP`, for the axis of a chart and nowhere else: it is
 * rounded. Only the digits are isolated, so that the Arabic word follows them.
 */
export function formatMoneyShort({ amount_minor, currency }: Money, locale: Locale): string {
  const { digits, label } = currencyInfo(currency, locale);
  const parts = numberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).formatToParts(Math.abs(amount_minor) / 10 ** digits);
  const isNumber = ({ type }: Intl.NumberFormatPart) =>
    type === 'integer' || type === 'decimal' || type === 'fraction' || type === 'group';
  const join = (list: Intl.NumberFormatPart[]) => list.map(({ value }) => value).join('');
  return (
    signed(locale, amount_minor < 0, join(parts.filter(isNumber))) +
    join(parts.filter((part) => !isNumber(part))) +
    NO_BREAK_SPACE +
    label
  );
}

/** What stands beside an amount: `ج.م`, or `EGP` in English. */
export const currencyLabel = (currency: string, locale: Locale): string =>
  currencyInfo(currency, locale).label;

/** The value of an amount field: `125050` becomes `1250.50`, and whole amounts have no fraction. */
export function amountText(amount_minor: number, currency: string): string {
  const { digits } = currencyInfo(currency, 'en');
  const text = String(Math.abs(amount_minor)).padStart(digits + 1, '0');
  const whole = text.slice(0, text.length - digits);
  const fraction = text.slice(text.length - digits);
  return (amount_minor < 0 ? '-' : '') + whole + (/[1-9]/.test(fraction) ? `.${fraction}` : '');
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

/** `January 2027`, from the `2027-01` of the API. */
export const formatMonth = (month: string, locale: Locale): string =>
  dateFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** `3 January 2027`, from a calendar day of the API. It is the same day in every time zone. */
export const formatDay = (day: string, locale: Locale): string =>
  formatDate(`${day}T00:00:00Z`, locale, { timeZone: 'UTC' });

/** `3 Jan`, for the axis of a chart. */
export const formatDayShort = (day: string, locale: Locale): string =>
  dateFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );

/** `Jan 2027`, for the axis of a chart. */
export const formatMonthShort = (month: string, locale: Locale): string =>
  dateFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/** `Sunday`, of a calendar day of the API. */
export const formatWeekday = (day: string, locale: Locale): string =>
  dateFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

export const formatDateTime = (
  value: Date | string,
  locale: Locale,
  options: DateOptions = {},
): string =>
  [formatDate(value, locale, options), formatTime(value, locale, options)].join(
    locale === 'ar' ? '، ' : ', ',
  );
