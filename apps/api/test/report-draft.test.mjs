/**
 * KF-S4-RPT-002 — what a draft is written from, and what the template makes of it.
 * The shape of the snapshot is a contract: Sprint 5 sends it to a model (SAD §7.2).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { isDraftDue } from '../dist/modules/activities/domain/draft-time.js';
import { firstNameOf, hashOf, snapshotOf } from '../dist/modules/activities/domain/snapshot.js';
import { templateDraft } from '../dist/modules/activities/domain/template-draft.js';
import { toTimeColumn } from '../dist/shared-kernel/time/calendar.js';

const CHILD = {
  id: '01890a5d-ac96-774b-bcce-b302099a8057',
  tenantId: '01890a5d-ac96-774b-bcce-b302099a8058',
  nameAr: 'ليلى أحمد سمير',
  nameEn: 'Laila Ahmed Samir',
};
const DATE = new Date('2026-09-01T00:00:00Z');
const at = (time) => new Date(`2026-09-01T${time}:00Z`);
const SECRET = 'Secret words that a person typed';
const DAY = [
  // Out of order on purpose.
  {
    type: 'MEAL',
    occurredAt: at('09:00'),
    payload: { meal: 'LUNCH', amount_eaten: 'MOST', items: SECRET },
  },
  { type: 'MEAL', occurredAt: at('05:30'), payload: { meal: 'BREAKFAST', amount_eaten: 'ALL' } },
  {
    type: 'NAP',
    occurredAt: at('10:00'),
    payload: { started_at: '2026-09-01T10:00:00Z', ended_at: '2026-09-01T11:30:00Z' },
  },
  { type: 'MOOD', occurredAt: at('08:00'), payload: { mood: 'HAPPY' } },
  { type: 'DIAPER', occurredAt: at('08:10'), payload: { kind: 'WET' } },
  { type: 'LEARNING', occurredAt: at('08:20'), payload: { area: 'ART', text: SECRET } },
  { type: 'NOTE', occurredAt: at('08:30'), payload: { text: SECRET } },
  {
    type: 'MEDICATION_ADMIN',
    occurredAt: at('08:40'),
    payload: { medication_name: SECRET, dose: SECRET },
  },
];
const snapshot = snapshotOf(CHILD, DATE, 'Africa/Cairo', DAY);

describe('snapshot (SAD §7.2)', () => {
  test('is exactly this structure', () => {
    assert.deepEqual(snapshot, {
      version: 1,
      child: {
        pseudonym: snapshot.child.pseudonym,
        first_name: { ar: 'ليلى', en: 'Laila' },
      },
      date: '2026-09-01',
      events: [
        { type: 'MEAL', at: '08:30', meal: 'BREAKFAST', amount_eaten: 'ALL' },
        { type: 'MOOD', at: '11:00', mood: 'HAPPY' },
        { type: 'DIAPER', at: '11:10', kind: 'WET' },
        { type: 'LEARNING', at: '11:20', area: 'ART' },
        { type: 'NOTE', at: '11:30' },
        { type: 'MEAL', at: '12:00', meal: 'LUNCH', amount_eaten: 'MOST' },
        { type: 'NAP', at: '13:00', until: '14:30', minutes: 90 },
      ],
    });
    assert.match(snapshot.child.pseudonym, /^[0-9a-f]{32}$/);
  });
  test('holds no family name, no id, no dose and nothing that a person typed', () => {
    const text = JSON.stringify(snapshot);
    for (const value of [CHILD.id, CHILD.tenantId, 'Ahmed', 'أحمد', SECRET, 'MEDICATION'])
      assert.equal(text.includes(value), false, value);
  });
  test('the pseudonym tells children apart and stays the same', () => {
    const of = (child) => snapshotOf({ ...CHILD, ...child }, DATE, 'UTC', []).child.pseudonym;
    assert.equal(of({}), snapshot.child.pseudonym);
    assert.notEqual(of({ id: CHILD.tenantId }), snapshot.child.pseudonym);
  });
  test('the same day has the same hash, in whatever order it was logged', () => {
    const again = snapshotOf(CHILD, DATE, 'Africa/Cairo', [...DAY].reverse());
    assert.equal(hashOf(again), hashOf(snapshot));
    assert.notEqual(
      hashOf(snapshotOf(CHILD, DATE, 'Africa/Cairo', DAY.slice(1))),
      hashOf(snapshot),
    );
  });
  test('a first name of two words stays whole', () => {
    assert.equal(firstNameOf('عبد الله محمد'), 'عبد الله');
    assert.equal(firstNameOf('Abu Bakr Ali'), 'Abu Bakr');
    assert.equal(firstNameOf('  Omar  Ali '), 'Omar');
    assert.equal(firstNameOf('Abdullah Ali'), 'Abdullah');
  });
});

describe('template', () => {
  test('a day of seven activities reads well in both languages', () => {
    assert.deepEqual(templateDraft(snapshot), {
      ar: [
        'يوم ليلى في الحضانة',
        'الوجبات: الفطور (الكمية كلها)، الغداء (معظم الكمية).',
        'النوم: من 13:00 إلى 14:30 (ساعة و30 دقيقة).',
        'المزاج: سعادة.',
        'التعلّم واللعب: الفن.',
        'تغيير الحفاض: مرة واحدة.',
        'كتبت لكم الحضانة ملاحظة مع أنشطة اليوم.',
      ].join('\n'),
      en: [
        'Laila’s day at nursery',
        'Meals: breakfast (ate all of it), lunch (ate most of it).',
        'Nap: 13:00 to 14:30 (1 hour and 30 minutes).',
        'Mood: happy.',
        'Learning and play: art.',
        'Diaper changes: 1.',
        'The nursery left you a note with today’s activities.',
      ].join('\n'),
    });
  });
  test('an empty day has no text, and a day with only a note has one', () => {
    assert.equal(templateDraft(snapshotOf(CHILD, DATE, 'UTC', [])), null);
    assert.equal(templateDraft(snapshotOf(CHILD, DATE, 'UTC', [DAY[7]])), null);
    assert.ok(templateDraft(snapshotOf(CHILD, DATE, 'UTC', [DAY[6]])));
  });
  test('Arabic counts as Arabic does', () => {
    const changes = (count) =>
      templateDraft(snapshotOf(CHILD, DATE, 'UTC', Array(count).fill(DAY[4]))).ar.split('\n')[1];
    assert.equal(changes(2), 'تغيير الحفاض: مرتان.');
    assert.equal(changes(3), 'تغيير الحفاض: 3 مرات.');
    assert.equal(changes(11), 'تغيير الحفاض: 11 مرة.');
  });
});

test('RPT-006 — a draft is due an hour before the branch closes, and after the day', () => {
  // 15:30 in Cairo, which is UTC+3 on this day.
  const closing = { timezone: 'Africa/Cairo', closingTime: toTimeColumn('15:30') };
  const due = (now, lead = 60) => isDraftDue(DATE, closing, lead, new Date(now));
  assert.equal(due('2026-09-01T11:29:59Z'), false);
  assert.equal(due('2026-09-01T11:30:00Z'), true);
  assert.equal(due('2026-09-01T11:30:00Z', 0), false);
  assert.equal(due('2026-09-01T20:59:59Z'), true);
  assert.equal(due('2026-09-01T21:00:00Z'), true, 'the next day at the branch');
  assert.equal(due('2026-08-31T20:00:00Z'), false, 'the day before');
});
