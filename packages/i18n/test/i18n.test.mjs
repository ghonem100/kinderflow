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
  formatMoney,
  formatNumber,
  formatPercent,
  formatTime,
  parseAmount,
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

test('an amount is read the way people type it, and never guessed', () => {
  for (const [typed, minor] of [
    ['1250', 125000],
    ['1,250.5', 125050],
    [' 1 250.05 ', 125005],
    ['١٬٢٥٠٫٥٠', 125050],
    ['۱۲۵۰', 125000],
    ['0.29', 29],
    ['0', 0],
    // 12.5 or 125? Nobody knows.
    ['12,5', null],
    ['1,25,000', null],
    ['1.005', null],
    ['-5', null],
    ['', null],
    ['abc', null],
    ['99999999999999999', null],
  ]) {
    assert.equal(parseAmount(typed, 'EGP'), minor, typed);
  }
  assert.equal(parseAmount('1.005', 'KWD'), 1005);
});

test('an amount in a field reads back as the same amount', () => {
  for (const minor of [0, 1, 29, 100, 125050, 125000]) {
    assert.equal(parseAmount(amountText(minor, 'EGP'), 'EGP'), minor);
  }
  assert.equal(amountText(125000, 'EGP'), '1250');
  assert.equal(amountText(-50, 'EGP'), '-0.50');
});
