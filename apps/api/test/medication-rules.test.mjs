/** KF-S4-ACT-005, -006 — when a dose may be given, minute by minute. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  checkDays,
  daysToInstants,
  isEffective,
  placeInWindow,
  refusalOf,
} from '../dist/modules/activities/domain/medication.js';
import { startOfDay, todayIn, toTimeColumn } from '../dist/shared-kernel/time/calendar.js';

const timezone = 'Africa/Cairo';
/** 12:00 to 14:00 in Cairo, which is UTC+2 in December. */
const permit = {
  status: 'APPROVED',
  ...daysToInstants('2026-12-01', '2026-12-05', timezone),
  windowStart: toTimeColumn('12:00'),
  windowEnd: toTimeColumn('14:00'),
};
const codeAt = (now, more = {}, givenToday = false) =>
  refusalOf({ ...permit, ...more }, { timezone, now: new Date(now), givenToday })?.code ?? null;

test('the window opens and closes on the minute', () => {
  const place = (now) => placeInWindow(permit, timezone, new Date(now));
  assert.equal(place('2026-12-02T09:59:59Z'), 'before');
  assert.equal(place('2026-12-02T10:00:00Z'), 'inside');
  assert.equal(place('2026-12-02T12:00:59Z'), 'inside');
  assert.equal(place('2026-12-02T12:01:00Z'), 'after');
});

test('the reason of a refusal is the first one that a person can act on', () => {
  const noon = '2026-12-02T11:00:00Z';
  assert.equal(codeAt(noon), null);
  assert.equal(codeAt(noon, { status: 'PENDING' }), 'not_approved');
  assert.equal(codeAt(noon, { status: 'REVOKED' }), 'revoked');
  assert.equal(codeAt('2026-11-30T11:00:00Z'), 'outside_dates');
  assert.equal(codeAt('2026-12-06T11:00:00Z'), 'outside_dates');
  assert.equal(codeAt(noon, {}, true), 'already_given');
  assert.equal(codeAt('2026-12-02T15:00:00Z'), 'outside_window');
  assert.equal(codeAt('2026-12-02T15:00:00Z', {}, true), 'already_given');
  const { message } = refusalOf(permit, {
    timezone,
    now: new Date('2026-12-02T15:00:00Z'),
    givenToday: false,
  });
  assert.match(message, /12:00 to 14:00/);
});

test('the first and the last day are whole, at the nursery', () => {
  assert.equal(permit.startsAt.toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(permit.endsAt.toISOString(), '2026-12-05T21:59:59.999Z');
  assert.equal(isEffective(permit, permit.startsAt), true);
  assert.equal(isEffective(permit, new Date(permit.endsAt.getTime() + 1)), false);
});

test('a day begins at its first moment, also where the clocks change', () => {
  for (const zone of [timezone, 'UTC', 'Asia/Riyadh', 'Pacific/Kiritimati', 'Etc/GMT+12'])
    for (let day = Date.UTC(2026, 0, 1); day < Date.UTC(2027, 0, 1); day += 86_400_000) {
      const start = startOfDay(zone, new Date(day));
      assert.equal(todayIn(zone, start).getTime(), day, `${zone} ${start.toISOString()}`);
      assert.ok(todayIn(zone, new Date(start.getTime() - 1)).getTime() < day);
    }
});

test('the days and the window that a family may ask for', () => {
  const days = {
    valid_from: '2026-12-01',
    valid_until: '2026-12-05',
    window_start: '12:00',
    window_end: '14:00',
  };
  const at = (more) => {
    const problem = checkDays({ ...days, ...more }, new Date('2026-12-02'));
    return problem && `${problem.pointer} ${problem.code}`;
  };
  assert.equal(at({}), null);
  assert.equal(at({ valid_until: '2026-12-02' }), null);
  assert.equal(at({ valid_until: '2027-12-01' }), null);
  assert.equal(at({ valid_until: '2027-12-02' }), '/valid_until too_late');
  assert.equal(at({ valid_until: '2026-12-01' }), '/valid_until in_past');
  assert.equal(at({ valid_until: '2026-11-30' }), '/valid_until too_early');
  assert.equal(at({ window_end: '12:00' }), '/window_end too_early');
});
