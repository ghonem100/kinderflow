/** KF-S4-ACT-002: what each type of activity holds, by version. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTIVITY_PAYLOADS,
  ACTIVITY_PAYLOAD_VERSION,
  ACTIVITY_TYPE,
  LOGGED_ACTIVITY_TYPES,
  activityEntryCreateRequestSchema,
  activityPayloadSchema,
  activitySyncEventSchema,
} from '../dist/index.js';

const ID = '01890a5d-ac96-774b-bcce-b302099a8057';
const entry = (type, payload, more = {}) => ({
  client_event_id: ID,
  child_id: ID,
  type,
  payload,
  device_recorded_at: '2026-12-29T10:00:00Z',
  ...more,
});
const VALID = {
  MEAL: { meal: 'LUNCH', amount_eaten: 'MOST', items: 'Rice' },
  NAP: { started_at: '2026-12-29T10:00:00Z', ended_at: '2026-12-29T13:00:00+02:00' },
  DIAPER: { kind: 'WET' },
  MOOD: { mood: 'HAPPY' },
  LEARNING: { area: 'ART' },
  NOTE: { text: 'Asked for you twice.' },
};
const pathsOf = (result) => result.error.issues.map(({ path }) => path.join('/'));

test('every type has a schema, and its current version is the last one', () => {
  assert.deepEqual(Object.keys(ACTIVITY_PAYLOADS).sort(), [...ACTIVITY_TYPE].sort());
  for (const [type, versions] of Object.entries(ACTIVITY_PAYLOADS))
    assert.equal(ACTIVITY_PAYLOAD_VERSION[type], Math.max(...Object.keys(versions).map(Number)));
});

test('what a teacher can log is accepted, and nothing more', () => {
  for (const type of LOGGED_ACTIVITY_TYPES) {
    assert.ok(activityEntryCreateRequestSchema.safeParse(entry(type, VALID[type])).success, type);
    const more = activityEntryCreateRequestSchema.safeParse(entry(type, { ...VALID[type], x: 1 }));
    assert.equal(more.success, false, type);
  }
  const dose = { administration_id: ID, medication_name: 'x', dose: 'x', route: 'x' };
  assert.equal(
    activityEntryCreateRequestSchema.safeParse(entry('MEDICATION_ADMIN', dose)).success,
    false,
  );
});

test('AC1: a meal without the amount eaten names the field', () => {
  const result = activityEntryCreateRequestSchema.safeParse(entry('MEAL', { meal: 'LUNCH' }));
  assert.deepEqual(pathsOf(result), ['payload/amount_eaten']);
});

test('AC2: a nap does not end before it starts, whatever the offsets', () => {
  const nap = (started_at, ended_at) =>
    activitySyncEventSchema.safeParse(entry('NAP', { started_at, ended_at }));
  assert.deepEqual(pathsOf(nap('2026-12-29T10:00:00Z', '2026-12-29T11:30:00+02:00')), [
    'payload/ended_at',
  ]);
  assert.ok(nap('2026-12-29T10:00:00Z', '2026-12-29T10:00:00Z').success);
});

test('a version that nobody knows has no schema', () => {
  assert.equal(activityPayloadSchema('MEAL', 99), null);
  assert.equal(activityPayloadSchema('MEAL', 'constructor'), null);
});
