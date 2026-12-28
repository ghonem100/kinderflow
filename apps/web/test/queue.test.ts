import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BATCH,
  createWriteQueue,
  pendingCount,
  type SendBatch,
  type SyncRequest,
  type SyncResult,
} from '@/lib/offline/queue';
import { uuidv7 } from '@/lib/offline/uuid';

let online = true;
let name = '';
let user = 'user-1';

beforeEach(() => {
  online = true;
  name = crypto.randomUUID();
  user = 'user-1';
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  // Only the retry timer is faked: fake-indexeddb schedules with setImmediate.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ids = ({ events }: SyncRequest) => events.map((event) => event.client_event_id as string);
const answer =
  (result: SyncResult['result'], code?: string) =>
  (request: SyncRequest): Promise<SyncResult[]> =>
    Promise.resolve(
      ids(request).map((client_event_id) => ({
        client_event_id,
        result,
        ...(code ? { code } : {}),
      })),
    );

function setup(send: SendBatch = answer('APPLIED')) {
  const spy = vi.fn(send);
  return { send: spy, queue: createWriteQueue({ name, send: spy, currentUser: () => user }) };
}

async function enqueueOffline(queue: ReturnType<typeof createWriteQueue>, count: number) {
  online = false;
  const added: string[] = [];
  for (let i = 0; i < count; i += 1) {
    added.push((await queue.enqueue('attendance-events', { n: i })).clientEventId);
  }
  online = true;
  return added;
}

describe('uuidv7', () => {
  it('encodes the time, version and variant', () => {
    const id = uuidv7(0x0198f2c47d1e);
    expect(id).toMatch(/^0198f2c4-7d1e-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidv7()).not.toBe(uuidv7());
  });
});

describe('write queue', () => {
  it('keeps events offline, in order, and sends them as one batch', async () => {
    const { queue, send } = setup();
    const added = await enqueueOffline(queue, 3);
    expect(send).not.toHaveBeenCalled();
    expect(pendingCount(queue.store.getState())).toBe(3);

    await queue.drain();
    expect(send).toHaveBeenCalledTimes(1);
    const [request] = send.mock.calls[0]!;
    expect(ids(request)).toEqual(added);
    expect(request.events[0]).toMatchObject({ n: 0, device_recorded_at: expect.any(String) });
    expect(await queue.list()).toEqual([]);
    expect(queue.store.getState().sync).toBe('idle');
  });

  it('is still there for a new instance', async () => {
    const added = await enqueueOffline(setup().queue, 2);
    const listed = await setup().queue.list();
    expect(listed.map(({ clientEventId }) => clientEventId)).toEqual(added);
  });

  it('splits at the batch limit and uses a key per batch', async () => {
    const { queue, send } = setup();
    await enqueueOffline(queue, MAX_BATCH + 1);
    await queue.drain();
    expect(send.mock.calls.map(([request]) => request.events.length)).toEqual([MAX_BATCH, 1]);
    expect(new Set(send.mock.calls.map(([request]) => request.idempotencyKey)).size).toBe(2);
  });

  it('never mixes endpoints in a batch', async () => {
    const { queue, send } = setup();
    online = false;
    await queue.enqueue('attendance-events', {});
    await queue.enqueue('activity-entries', {});
    await queue.enqueue('attendance-events', {});
    online = true;
    await queue.drain();
    expect(send.mock.calls.map(([r]) => [r.endpoint, r.events.length])).toEqual([
      ['attendance-events', 2],
      ['activity-entries', 1],
    ]);
  });

  it("holds a colleague's events until they sign in again", async () => {
    const { queue, send } = setup();
    const theirs = await enqueueOffline(queue, 1);
    user = 'user-2';
    const mine = await enqueueOffline(queue, 1);
    await queue.drain();
    expect(send.mock.calls.map(([request]) => ids(request))).toEqual([mine]);
    expect(pendingCount(queue.store.getState())).toBe(1);

    user = 'user-1';
    await queue.drain();
    expect(send.mock.calls.map(([request]) => ids(request))).toEqual([mine, theirs]);
    expect(await queue.list()).toEqual([]);
  });

  it('retries with growing delays, the same batch each time, and drops nothing', async () => {
    let down = true;
    const { queue, send } = setup((request) =>
      down ? Promise.reject(new Error('503')) : answer('APPLIED')(request),
    );
    vi.spyOn(Math, 'random').mockReturnValue(1);
    await enqueueOffline(queue, 2);
    await queue.drain();
    expect(queue.store.getState().sync).toBe('retrying');

    // Arrives while the first batch is unanswered: it must not join that batch.
    await queue.enqueue('attendance-events', { late: true });
    expect(send).toHaveBeenCalledTimes(1);

    for (const [attempt, delay] of [1_000, 2_000, 4_000].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(send).toHaveBeenCalledTimes(attempt + 1);
      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => {
        expect(send).toHaveBeenCalledTimes(attempt + 2);
        expect(queue.store.getState().sync).toBe('retrying');
      });
    }
    expect(await queue.list()).toHaveLength(3);
    for (const [request] of send.mock.calls) expect(request).toEqual(send.mock.calls[0]![0]);

    down = false;
    await queue.drain();
    expect(await queue.list()).toEqual([]);
    expect(send.mock.lastCall?.[0].events[0]).toMatchObject({ late: true });
  });

  it('repeats an unanswered batch unchanged after a restart', async () => {
    const first = setup(() => Promise.reject(new Error('closed mid-request')));
    await enqueueOffline(first.queue, 2);
    await first.queue.drain();
    const second = setup();
    await second.queue.drain();
    expect(second.send.mock.calls[0]![0]).toEqual(first.send.mock.calls[0]![0]);
  });

  it('caps the delay at five minutes', async () => {
    const { queue, send } = setup(() => Promise.reject(new Error('503')));
    vi.spyOn(Math, 'random').mockReturnValue(1);
    await enqueueOffline(queue, 1);
    for (let i = 0; i < 12; i += 1) await queue.drain();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(13));
  });

  it('keeps reviewed and rejected events, but does not send them again', async () => {
    for (const [result, status] of [
      ['PENDING_REVIEW', 'review'],
      ['REJECTED', 'rejected'],
    ] as const) {
      const { queue, send } = setup(answer(result, 'SYNC_CLOCK_SKEW'));
      await queue.enqueue('attendance-events', {});
      await vi.waitFor(async () =>
        expect((await queue.list()).at(-1)).toMatchObject({ status, code: 'SYNC_CLOCK_SKEW' }),
      );
      await queue.drain();
      expect(send).toHaveBeenCalledTimes(1);
      expect(pendingCount(queue.store.getState())).toBe(0);
    }
  });

  it('sends an event again when the server gave it no result', async () => {
    const { queue, send } = setup(async (request) =>
      (await answer('DUPLICATE')(request)).slice(0, 1),
    );
    const added = await enqueueOffline(queue, 2);
    await queue.drain();
    expect(send.mock.calls.map(([request]) => ids(request))).toEqual([added, added.slice(1)]);
    expect(await queue.list()).toEqual([]);
  });

  it('backs off when the server settles nothing', async () => {
    const { queue, send } = setup(() => Promise.resolve([]));
    await enqueueOffline(queue, 1);
    await queue.drain();
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.store.getState().sync).toBe('retrying');
    expect(await queue.list()).toHaveLength(1);
  });

  it('sends an event that is added while a batch is in flight', async () => {
    let release = () => {};
    const { queue, send } = setup(async (request) => {
      if (send.mock.calls.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return answer('APPLIED')(request);
    });
    await queue.enqueue('attendance-events', { n: 1 });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await queue.enqueue('attendance-events', { n: 2 });
    release();
    await vi.waitFor(async () => expect(await queue.list()).toEqual([]));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends on reconnect and updates another tab', async () => {
    const { queue, send } = setup();
    const other = setup();
    const stops = [queue.start(), other.queue.start()];
    await enqueueOffline(queue, 1);
    await vi.waitFor(() => expect(pendingCount(other.queue.store.getState())).toBe(1));
    stops.pop()?.();
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    stops.pop()?.();
  });
});
