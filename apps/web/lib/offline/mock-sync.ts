/**
 * MOCK. Sends batches to `/stub-sync`, which answers only when
 * KF_WEB_STUB_AUTH=1. KF-S3-SYNC-007 replaces this file with a call to
 * `POST /{endpoint}/sync` through `useApi()`.
 */
import type { SendBatch, SyncResult } from './queue';

const DEVICE_KEY = 'kf-device-id';

function deviceId(): string {
  const known = localStorage.getItem(DEVICE_KEY);
  if (known) return known;
  const created = crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, created);
  return created;
}

export const mockSync: SendBatch = async ({ endpoint, idempotencyKey, deviceTime, events }) => {
  const response = await fetch(`/stub-sync/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      // The body repeats exactly on a retry. The clock check needs the time now.
      'X-Device-Time': new Date().toISOString(),
    },
    body: JSON.stringify({ device_id: deviceId(), device_time: deviceTime, events }),
  });
  if (!response.ok) throw new Error(`Sync answered ${response.status}`);
  const { data } = (await response.json()) as { data: readonly SyncResult[] };
  return data;
};
