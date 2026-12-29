/** KF-S5-COMM-006 — the rules of an incident, without a database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  checkCall,
  checkTime,
  namesAnother,
} from '../dist/modules/communication/domain/incident.js';

const LAILA = { nameAr: 'ليلى أحمد', nameEn: 'Laila Ahmed' };
const OMAR = { nameAr: 'عمر خالد', nameEn: 'Omar Khaled' };
const WALEED = { nameAr: 'وليد سامي', nameEn: 'Waleed Samy' };
const FATMA = { nameAr: 'فاطمة علي', nameEn: 'Fatma Ali' };

test('a text that names the other child is found, however it is written', () => {
  for (const text of [
    'Omar pushed her.',
    'she fell on OMAR’s foot',
    'دفعها عمر وهي تلعب',
    'لعبت مع عُمَر',
    'كانت تلعب وعمر بجانبها',
    'اصطدمت بعمر',
    'أعطت اللعبة لعمر.',
    'وبعمر أيضًا',
    'عـمـر',
  ])
    assert.equal(namesAnother(text, LAILA, [OMAR]), true, text);
  assert.equal(namesAnother('وقعت وليد بجانبها', LAILA, [WALEED]), true);
  assert.equal(namesAnother('مع فاطمه', LAILA, [FATMA]), true);
});

test('other words are not taken for a name', () => {
  for (const text of [
    'Laila fell in the garden and cried for a minute.',
    'وقعت ليلى في الحديقة',
    'لعبت مع طفل آخر',
    'عمرها ثلاث سنوات',
    'Omaric acid',
    '',
  ])
    assert.equal(namesAnother(text, LAILA, [OMAR]), false, text);
  assert.equal(namesAnother('Omar fell', LAILA, []), false);
  const namesake = { nameAr: 'ليلى سعيد', nameEn: 'Laila Said' };
  assert.equal(namesAnother('Laila fell', LAILA, [namesake]), false, 'her own first name');
});

test('an incident is of the last seven days, and a call comes after it', () => {
  const now = new Date('2026-09-10T10:00:00Z');
  const at = (time) => new Date(time);
  assert.equal(checkTime(at('2026-09-10T10:04:00Z'), now), null, 'a clock that runs ahead');
  assert.equal(checkTime(at('2026-09-10T10:06:00Z'), now).code, 'future');
  assert.equal(checkTime(at('2026-09-03T10:00:00Z'), now), null);
  assert.equal(checkTime(at('2026-09-03T09:59:00Z'), now).code, 'too_old');
  const fell = at('2026-09-10T09:00:00Z');
  assert.equal(checkCall(at('2026-09-10T09:00:00Z'), fell, now), null);
  assert.equal(checkCall(at('2026-09-10T08:59:00Z'), fell, now).code, 'before_incident');
  assert.equal(checkCall(at('2026-09-10T10:06:00Z'), fell, now).code, 'future');
});
