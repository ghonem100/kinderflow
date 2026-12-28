/** Children at the gate, driven over HTTP like the tablet does. */
import { randomUUID } from 'node:crypto';

/** A time zone in which it is about noon now, so that no test runs into midnight. */
export const noonZone = () => {
  // The signs of these zones are the other way round.
  const ahead = 12 - new Date().getUTCHours();
  return ahead === 0 ? 'Etc/GMT' : `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
};

const DEVICE = '0195a5d0-0000-7000-8000-000000000001';
const HOUR = 3_600_000;
export const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();

export function attendanceKit(kf) {
  /** An event as a device keeps it while offline. */
  const offline = (child, direction, hours, more = {}) => ({
    client_event_id: randomUUID(),
    child_id: child.id,
    direction,
    device_recorded_at: ago(hours),
    ...more,
  });
  const sync = (client, events, { deviceTime, header, key = randomUUID() } = {}) =>
    client.post(
      '/attendance-events/sync',
      { device_id: DEVICE, device_time: deviceTime ?? new Date().toISOString(), events },
      undefined,
      { 'idempotency-key': key, ...(header && { 'x-device-time': header }) },
    );

  /** One event, sent while online. `client` is somebody of `nurseryKit`. */
  const gate = (client, child, direction, more = {}, key = randomUUID()) =>
    client.post(
      '/attendance-events',
      {
        child_id: child.id,
        direction,
        client_event_id: randomUUID(),
        device_recorded_at: new Date().toISOString(),
        ...more,
      },
      undefined,
      { 'idempotency-key': key },
    );
  /** The id of a person on the child's list, approved unless `columns` say otherwise. */
  const pickupOf = async (child, columns = { approved_at: new Date(), is_active: true }) => {
    const [{ tenant_id: tenantId }] = await kf.sql('SELECT tenant_id FROM children WHERE id = $1', [
      child.id,
    ]);
    const entry = {
      tenant_id: tenantId,
      child_id: child.id,
      full_name: 'Samir',
      relationship: 'Uncle',
      phone: '+201009876543',
      ...columns,
    };
    const keys = Object.keys(entry);
    const [{ id }] = await kf.sql(
      `INSERT INTO authorized_pickups (${keys.join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(entry),
    );
    return id;
  };
  const eventRows = (child) =>
    kf.sql('SELECT * FROM attendance_events WHERE child_id = $1 ORDER BY id', [child.id]);
  return { gate, offline, sync, pickupOf, eventRows };
}
