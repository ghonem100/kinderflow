import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BATCH,
  createWriteQueue,
  overdue,
  pendingCount,
  type SendBatch,
  type SyncRequest,
  type SyncResult,
} from '@/lib/offline/queue';
import { uuidv7 } from '@/lib/offline/uuid';

let online = true;
let name = '';
let user: string | null = 'user-1';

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

  it('sends activities while attendance fails, and the other way round', async () => {
    for (const broken of ['attendance-events', 'activity-entries'] as const) {
      name = crypto.randomUUID();
      const { queue } = setup((request) =>
        request.endpoint === broken ? Promise.reject(new Error('503')) : answer('APPLIED')(request),
      );
      online = false;
      await queue.enqueue('attendance-events', {});
      await queue.enqueue('activity-entries', {});
      online = true;
      await queue.drain();
      expect((await queue.list()).map(({ endpoint }) => endpoint)).toEqual([broken]);
      expect(queue.store.getState().sync).toBe('retrying');
    }
  });

  it('saves several events at once, and takes them back while nothing was sent', async () => {
    const { queue, send } = setup();
    const events = await queue.enqueueAll(
      'activity-entries',
      [{ payload: { n: 1 } }, { payload: { n: 2 } }],
      { holdMs: 5_000 },
    );
    const added = events.map(({ clientEventId }) => clientEventId);
    expect((await queue.list()).map(({ clientEventId }) => clientEventId)).toEqual(added);
    await queue.drain();
    expect(send).not.toHaveBeenCalled();
    expect(await queue.withdraw(added)).toBe(2);
    expect(await queue.list()).toEqual([]);
  });

  it('does not take back an event that a batch already claimed', async () => {
    const { queue } = setup(() => Promise.reject(new Error('503')));
    const added = await enqueueOffline(queue, 1);
    await queue.drain();
    expect(await queue.withdraw(added)).toBe(0);
    expect(await queue.list()).toHaveLength(1);
  });

  it("sends a colleague's events too, each with who recorded it", async () => {
    const { queue, send } = setup();
    const theirs = await enqueueOffline(queue, 1);
    user = 'user-2';
    const mine = await enqueueOffline(queue, 1);
    await queue.drain();
    expect(send.mock.calls.map(([request]) => ids(request))).toEqual([[...theirs, ...mine]]);
    expect(send.mock.calls[0]![0].events.map((event) => event.recorded_by)).toEqual([
      'user-1',
      'user-2',
    ]);
    expect(await queue.list()).toEqual([]);
  });

  it('sends nothing while nobody is signed in', async () => {
    const { queue, send } = setup();
    await enqueueOffline(queue, 1);
    user = null;
    await queue.drain();
    expect(send).not.toHaveBeenCalled();
    expect(await queue.list()).toHaveLength(1);
  });

  it('keeps an event out of batches while a direct call is under way', async () => {
    const { queue, send } = setup();
    const settled = await queue.enqueue('attendance-events', { n: 1 }, { holdMs: 5_000 });
    const failed = await queue.enqueue('attendance-events', { n: 2 }, { holdMs: 5_000 });
    await queue.drain();
    expect(send).not.toHaveBeenCalled();
    expect(pendingCount(queue.store.getState())).toBe(2);
    await queue.settle(settled.clientEventId);
    await queue.release(failed.clientEventId);
    await vi.waitFor(async () => expect(await queue.list()).toEqual([]));
    expect(send.mock.calls.map(([request]) => ids(request))).toEqual([[failed.clientEventId]]);
  });

  it('sends a held event after a crash, once its time is up', async () => {
    const first = setup();
    const { clientEventId } = await first.queue.enqueue('attendance-events', {}, { holdMs: 50 });
    // The crash: the timer of the first queue is a faked one, and it is dropped here.
    // Left running, it would sometimes send the event before the second queue does.
    vi.useRealTimers();
    const second = setup();
    const stop = second.queue.start();
    await vi.waitFor(() => expect(second.send).toHaveBeenCalledTimes(1));
    expect(ids(second.send.mock.calls[0]![0])).toEqual([clientEventId]);
    expect(first.send).not.toHaveBeenCalled();
    stop();
  });

  it('names what has waited more than a day, and still keeps it', async () => {
    const { queue } = setup(() => Promise.reject(new Error('503')));
    online = false;
    const subject = { id: 'child-1', name: { ar: 'ليلى', en: 'Layla' } };
    await queue.enqueue('attendance-events', {}, { subject });
    const hour = 60 * 60_000;
    expect(overdue(queue.store.getState(), Date.now() + 23 * hour)).toEqual([]);
    expect(overdue(queue.store.getState(), Date.now() + 25 * hour)).toMatchObject([{ subject }]);
    expect(await queue.list()).toHaveLength(1);
  });

  it('retries or dismisses a rejected event, and never dismisses a waiting one', async () => {
    let result: SyncResult['result'] = 'REJECTED';
    const { queue, send } = setup((request) => answer(result, 'RESOURCE_NOT_FOUND')(request));
    const { clientEventId } = await queue.enqueue('attendance-events', {});
    await vi.waitFor(async () => expect((await queue.list())[0]?.status).toBe('rejected'));
    result = 'APPLIED';
    await queue.retry(clientEventId);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await queue.list()).toEqual([]);

    const [waiting = ''] = await enqueueOffline(queue, 1);
    await queue.dismiss(waiting);
    expect(await queue.list()).toHaveLength(1);
  });

  it('reports each answer before the event leaves the queue', async () => {
    const seen: [string, string, number][] = [];
    const queue = createWriteQueue({
      name,
      send: answer('APPLIED'),
      currentUser: () => user,
      onAnswers: async (answers) => {
        for (const { event, result } of answers) {
          seen.push([event.clientEventId, result.result, (await queue.list()).length]);
        }
      },
    });
    const { clientEventId } = await queue.enqueue('attendance-events', {});
    await vi.waitFor(async () => expect(await queue.list()).toEqual([]));
    expect(seen).toEqual([[clientEventId, 'APPLIED', 1]]);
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

  it('still shows a pending review when the first answer was lost', async () => {
    const { queue } = setup(async (request) =>
      (await answer('DUPLICATE', 'SYNC_DUPLICATE')(request)).map((result) => ({
        ...result,
        first_result: 'PENDING_REVIEW',
      })),
    );
    await queue.enqueue('attendance-events', {});
    await vi.waitFor(async () => expect((await queue.list())[0]?.status).toBe('review'));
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
