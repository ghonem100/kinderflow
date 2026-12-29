/** KF-S3 — the rules of attendance that need no database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  clashOf,
  isSmallHours,
  judge,
  lateBy,
  repeatedBy,
  stateOf,
} from '../dist/modules/attendance/domain/day.js';
import { dayOf, minutesIn, todayIn } from '../dist/shared-kernel/time/calendar.js';

const at = (time) => new Date(`2026-09-01T${time}Z`);
const entry = (direction, time) => ({ direction, occurredAt: at(time) });
const IN = 'CHECK_IN';
const OUT = 'CHECK_OUT';
const DAY = [entry(IN, '07:00'), entry(OUT, '12:00'), entry(IN, '13:00')];

test('BR-11 — an event fits between its neighbours or names the one in the way', () => {
  const cases = [
    [[], IN, '07:00', null],
    [[], OUT, '07:00', { with: null }],
    [DAY, OUT, '14:00', null],
    [DAY, IN, '14:00', { with: DAY[2] }],
    [DAY, OUT, '10:00', { with: DAY[1] }],
    [DAY, IN, '10:00', { with: DAY[0] }],
    [DAY, IN, '06:00', { with: DAY[0] }],
    [DAY, OUT, '06:00', { with: null }],
  ];
  for (const [entries, direction, time, expected] of cases)
    assert.deepEqual(clashOf(entries, entry(direction, time)), expected, `${direction} ${time}`);
  assert.equal(stateOf([]), 'absent');
  assert.equal(stateOf(DAY), 'present');
  assert.equal(stateOf(DAY.slice(0, 2)), 'left');
});

test('KF-S3-SYNC-003 — the same thing within two minutes is a repeat, later it is a clash', () => {
  const repeat = (time, direction = IN) => repeatedBy(DAY, entry(direction, time));
  assert.equal(repeat('07:00:40'), DAY[0]);
  assert.equal(repeat('06:58:00'), DAY[0]);
  assert.equal(repeat('07:02:01'), null);
  assert.equal(repeat('07:00:40', OUT), null);
});

test('a child who leaves and is back within two minutes is not a repeat', () => {
  const day = [entry(IN, '08:00:00'), entry(OUT, '08:01:00')];
  const back = entry(IN, '08:01:30');
  const judged = (entries, event) =>
    judge({ event, entries, refused: null, mayRecord: true, dayClosed: false, clockIsOff: false });
  assert.deepEqual(judged(day, back), { kind: 'apply' });
  assert.deepEqual(judged(day, entry(OUT, '08:01:30')), { kind: 'repeats', entry: day[1] });
  assert.deepEqual(judged([...day, back], entry(IN, '08:01:40')), {
    kind: 'repeats',
    entry: back,
  });
});

test('the first reason that applies is the one a manager sees', () => {
  const plain = {
    event: entry(OUT, '14:00'),
    entries: DAY,
    refused: null,
    mayRecord: true,
    dayClosed: false,
    clockIsOff: false,
  };
  const codeOf = (more) => judge({ ...plain, ...more }).code;
  assert.deepEqual(judge(plain), { kind: 'apply' });
  assert.deepEqual(judge({ ...plain, event: entry(IN, '13:01') }), {
    kind: 'repeats',
    entry: DAY[2],
  });
  const everything = {
    refused: 'PICKUP_NOT_AUTHORIZED',
    mayRecord: false,
    clockIsOff: true,
    dayClosed: true,
    event: entry(IN, '14:00'),
  };
  assert.equal(codeOf(everything), 'PICKUP_NOT_AUTHORIZED');
  assert.equal(codeOf({ ...everything, refused: null }), 'PERMISSION_DENIED');
  const own = { ...everything, refused: null, mayRecord: true };
  assert.equal(codeOf(own), 'SYNC_CLOCK_SKEW');
  const closed = { ...own, clockIsOff: false };
  assert.equal(codeOf(closed), 'STATE_TRANSITION_INVALID');
  assert.equal(codeOf({ ...closed, dayClosed: false }), 'ATTENDANCE_SEQUENCE_CONFLICT');
});

test('a late pickup counts from closing time on the wall, past midnight and in summer time', () => {
  const cairo = { timezone: 'Africa/Cairo', closesAt: 16 * 60, graceMinutes: 15 };
  const day = dayOf('2026-01-10');
  const late = (iso) => lateBy(cairo, day, new Date(iso));
  assert.equal(late('2026-01-10T14:15:59Z'), null, 'within the grace, UTC+2');
  assert.equal(late('2026-01-10T14:16:00Z'), 16);
  assert.equal(late('2026-01-10T22:30:00Z'), 8 * 60 + 30, 'after midnight');
  // UTC+3 in July.
  assert.equal(lateBy(cairo, dayOf('2026-07-10'), new Date('2026-07-10T13:30:00Z')), 30);
  assert.equal(minutesIn('Africa/Cairo', new Date('2026-01-10T22:00:00Z')), 0);
  assert.deepEqual(todayIn('Africa/Cairo', new Date('2026-01-10T22:00:00Z')), dayOf('2026-01-11'));
  assert.equal(isSmallHours('Africa/Cairo', new Date('2026-01-11T00:59:00Z')), true);
  assert.equal(isSmallHours('Africa/Cairo', new Date('2026-01-11T01:00:00Z')), false);
});
