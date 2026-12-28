/** The three calls behind the gate and the classroom (API Contract §2.6 and §5). */
import type { RequestBodyOf } from '@kf/contracts';
import type { Api } from '../api/client';
import type { SendBatch } from '../offline/queue';
import type { RosterOptions } from './roster';
import type { SendEvent } from './record';

const DEVICE_KEY = 'kf-device-id';
/** A batch of 200 on a weak connection. Without a limit, one lost answer would stop the queue. */
const BATCH_WITHIN_MS = 30_000;

/** Tells the manager which tablet an event came from. */
function deviceId(): string {
  const known = localStorage.getItem(DEVICE_KEY);
  if (known) return known;
  const created = crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, created);
  return created;
}

type SyncBody = RequestBodyOf<'/attendance-events/sync', 'post'>;
type EventBody = RequestBodyOf<'/attendance-events', 'post'>;

/** The queue holds events as they were written, so their type is the endpoint's by promise. */
export function attendanceApi(api: () => Api): {
  readonly syncState: RosterOptions['load'];
  readonly sync: SendBatch;
  readonly record: SendEvent;
} {
  return {
    syncState: async ({ branchId, since }) => {
      const { data } = await api().request('get', '/sync/state', {
        query: { branch_id: branchId, since },
        signal: AbortSignal.timeout(BATCH_WITHIN_MS),
      });
      return data;
    },
    sync: async ({ endpoint, idempotencyKey, deviceTime, events }) => {
      // Sprint 4 adds the second endpoint.
      if (endpoint !== 'attendance-events') throw new Error(`No sync for ${endpoint} yet`);
      const { data } = await api().request('post', '/attendance-events/sync', {
        idempotencyKey,
        signal: AbortSignal.timeout(BATCH_WITHIN_MS),
        body: {
          device_id: deviceId(),
          device_time: deviceTime,
          events: events as unknown as SyncBody['events'],
        },
      });
      return data;
    },
    record: async (body, idempotencyKey, signal) => {
      const { data } = await api().request('post', '/attendance-events', {
        idempotencyKey,
        signal,
        body: { ...body, device_id: deviceId() } as unknown as EventBody,
      });
      return data;
    },
  };
}
