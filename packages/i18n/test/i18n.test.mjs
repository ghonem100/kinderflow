import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARABIC_DIGITS,
  CALENDAR,
  DEFAULT_LOCALE,
  MESSAGES,
  amountText,
  directionOf,
  formatDate,
  formatDateTime,
  formatDay,
  formatDayShort,
  formatMoney,
  formatMoneyShort,
  formatMonth,
  formatNumber,
  formatPercent,
  formatTime,
} from '@kf/i18n';

/** Shows invisible characters by name so an expectation can be read. */
const visible = (text) =>
  text.replaceAll('\u2066', '<').replaceAll('\u2069', '>').replaceAll('\u00A0', '_');

test('Arabic is the default and right to left', () => {
  assert.equal(DEFAULT_LOCALE, 'ar');
  assert.equal(directionOf('ar'), 'rtl');
  assert.equal(directionOf('en'), 'ltr');
});

test('UXD-02 and UXD-03 carry the documented recommendation (DISC-007)', () => {
  assert.equal(ARABIC_DIGITS, 'latn');
  assert.equal(CALENDAR, 'gregory');
});

test('money: amount, then the currency label, in both languages', () => {
  const egp = (amount_minor) => ({ amount_minor, currency: 'EGP' });
  assert.equal(visible(formatMoney(egp(150000), 'ar')), '<1,500>_ج.م');
  assert.equal(visible(formatMoney(egp(150000), 'en')), '1,500_EGP');
  assert.equal(visible(formatMoney(egp(150005), 'ar')), '<1,500.05>_ج.م');
  assert.equal(visible(formatMoney(egp(150050), 'en')), '1,500.50_EGP');
  assert.equal(visible(formatMoney(egp(0), 'en')), '0_EGP');
});

test('money: negatives take a leading minus, never parentheses', () => {
  const debt = { amount_minor: -5, currency: 'EGP' };
  assert.equal(visible(formatMoney(debt, 'ar')), '<−0.05>_ج.م');
  assert.equal(visible(formatMoney(debt, 'en')), '−0.05_EGP');
});

test('money: the minor unit follows the currency', () => {
  assert.equal(
    visible(formatMoney({ amount_minor: 1500250, currency: 'KWD' }, 'en')),
    '1,500.250_KWD',
  );
  assert.equal(visible(formatMoney({ amount_minor: 1500, currency: 'JPY' }, 'en')), '1,500_JPY');
  assert.match(formatMoney({ amount_minor: 100, currency: 'SAR' }, 'ar'), /ر\.س$/);
});

test('money: large amounts are exact and a float is refused', () => {
  const large = { amount_minor: Number.MAX_SAFE_INTEGER, currency: 'EGP' };
  assert.equal(visible(formatMoney(large, 'en')), '90,071,992,547,409.91_EGP');
  assert.throws(() => formatMoney({ amount_minor: 10.5, currency: 'EGP' }, 'en'), RangeError);
});

test('numbers use Western digits in Arabic', () => {
  assert.equal(visible(formatNumber(1234567, 'ar')), '<1,234,567>');
  assert.equal(visible(formatNumber(-3, 'ar')), '<−3>');
  assert.equal(formatNumber(-3, 'en'), '−3');
  assert.match(formatPercent(0.87, 'en'), /^87%$/);
});

test('dates are Gregorian, in the nursery time zone, with Western digits', () => {
  // 22:30 UTC is already the next day in Cairo (UTC+3 in July).
  const moment = '2026-07-17T22:30:00Z';
  assert.equal(formatDate(moment, 'ar'), '18 يوليو 2026');
  assert.equal(formatDate(moment, 'en'), '18 July 2026');
  assert.equal(formatTime(moment, 'ar'), '01:30');
  assert.equal(formatTime(moment, 'en', { timeZone: 'Asia/Riyadh' }), '01:30');
  assert.equal(formatTime(moment, 'en', { timeZone: 'UTC' }), '22:30');
  assert.equal(formatDateTime(moment, 'ar'), '18 يوليو 2026، 01:30');
  assert.equal(formatDateTime(moment, 'en'), '18 July 2026, 01:30');
});

const flatten = (tree, prefix = '') =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[prefix + key, value]] : flatten(value, `${prefix}${key}.`),
  );

test('both catalogs hold the same keys and no empty text', () => {
  const [ar, en] = [flatten(MESSAGES.ar), flatten(MESSAGES.en)];
  assert.deepEqual(
    ar.map(([key]) => key),
    en.map(([key]) => key),
  );
  for (const [key, value] of [...ar, ...en]) assert.ok(value.trim(), key);
});

test('the value of an amount field is plain digits that read back as the same amount', () => {
  for (const [minor, text] of [
    [0, '0'],
    [1, '0.01'],
    [29, '0.29'],
    [125050, '1250.50'],
    [125000, '1250'],
    [-50, '-0.50'],
  ]) {
    assert.equal(amountText(minor, 'EGP'), text);
  }
  assert.equal(amountText(1005, 'KWD'), '1.005');
});

test('months and calendar days do not move with the time zone', () => {
  assert.equal(formatMonth('2027-01', 'en'), 'January 2027');
  assert.equal(formatMonth('2027-01', 'ar'), 'يناير 2027');
  assert.equal(formatDay('2027-01-01', 'en'), '1 January 2027');
});

test('the axis of a chart gets short names', () => {
  const amount = { amount_minor: 12_000_000, currency: 'EGP' };
  // The Arabic word is outside the isolate, so it follows the digits.
  assert.match(visible(formatMoneyShort(amount, 'ar')), /^<120>.ألف_ج\.م$/);
  assert.match(visible(formatMoneyShort(amount, 'en')), /^120k_EGP$/i);
  assert.equal(visible(formatMoneyShort({ amount_minor: -50, currency: 'EGP' }, 'en')), '−0.5_EGP');
  assert.equal(formatDayShort('2027-01-03', 'en'), '3 Jan');
});
