/** KF-S5-COMM-003 — the quiet hours of BR-18, without a database. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { quietUntil } from '../dist/modules/communication/domain/conversation.js';

const time = (text) => new Date(`1970-01-01T${text}:00Z`);
const hours = (start, end, timezone = 'Africa/Cairo') => ({
  timezone,
  quietHoursStart: time(start),
  quietHoursEnd: time(end),
});
const until = (quiet, at) => quietUntil(quiet, new Date(at))?.toISOString() ?? null;

test('AC1 — at 22:00 with 20:00 to 08:00 a message waits until 08:00 at the branch', () => {
  const night = hours('20:00', '08:00');
  // Cairo is at UTC+2 in winter and at UTC+3 in summer.
  assert.equal(until(night, '2026-12-01T20:00:00Z'), '2026-12-02T06:00:00.000Z');
  assert.equal(until(night, '2026-07-01T19:00:00Z'), '2026-07-02T05:00:00.000Z');
  assert.equal(until(night, '2026-12-02T01:00:00Z'), '2026-12-02T06:00:00.000Z', 'after midnight');
});

test('they begin with their first minute and are over at their last', () => {
  const night = hours('20:00', '08:00');
  assert.equal(until(night, '2026-12-01T17:59:59Z'), null);
  assert.equal(until(night, '2026-12-01T18:00:00Z'), '2026-12-02T06:00:00.000Z');
  assert.equal(until(night, '2026-12-02T05:59:59Z'), '2026-12-02T06:00:00.000Z');
  assert.equal(until(night, '2026-12-02T06:00:00Z'), null);
});

test('within one day, and in another time zone', () => {
  const noon = hours('13:00', '15:00', 'Asia/Riyadh');
  assert.equal(until(noon, '2026-12-01T10:30:00Z'), '2026-12-01T12:00:00.000Z');
  assert.equal(until(noon, '2026-12-01T12:00:00Z'), null);
});

test('the night in which the clocks change still ends at eight', () => {
  const night = hours('20:00', '08:00');
  // Egypt: forward on 24 April 2026 at midnight, back on 29 October at midnight.
  assert.equal(until(night, '2026-04-23T20:00:00Z'), '2026-04-24T05:00:00.000Z');
  assert.equal(until(night, '2026-10-29T19:00:00Z'), '2026-10-30T06:00:00.000Z');
});
