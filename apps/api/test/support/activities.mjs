/** What a teacher logs during the day, over HTTP like the tablet does. */
import { randomUUID } from 'node:crypto';

const DEVICE = '0195a5d0-0000-7000-8000-000000000001';
export const PAYLOADS = {
  MEAL: { meal: 'LUNCH', amount_eaten: 'ALL', items: 'Rice and chicken' },
  DIAPER: { kind: 'WET' },
  MOOD: { mood: 'HAPPY' },
  LEARNING: { area: 'ART', text: 'Painted a boat' },
  NOTE: { text: 'Asked for more water than usual' },
};

/** An activity as a device keeps it. */
export const activity = (child, type = 'MEAL', more = {}) => ({
  client_event_id: randomUUID(),
  child_id: child.id,
  type,
  payload: PAYLOADS[type],
  device_recorded_at: new Date().toISOString(),
  ...more,
});
const keyed = (key = randomUUID()) => ({ 'idempotency-key': key });

export const log = (client, child, type, more, key) =>
  client.post('/activity-entries', activity(child, type, more), undefined, keyed(key));
export const logAll = (client, children, { type = 'MEAL', ...more } = {}) =>
  client.post(
    '/activity-entries/batch',
    {
      type,
      payload: PAYLOADS[type],
      device_recorded_at: new Date().toISOString(),
      items: children.map(({ id }) => ({ client_event_id: randomUUID(), child_id: id })),
      ...more,
    },
    undefined,
    keyed(),
  );
export const syncActivities = (client, events, { deviceTime = new Date(), key } = {}) =>
  client.post(
    '/activity-entries/sync',
    { device_id: DEVICE, device_time: deviceTime.toISOString(), events },
    undefined,
    keyed(key),
  );
