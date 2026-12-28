/**
 * Writes made on this device that the server has not answered yet
 * (Blueprint §2, API Contract §5).
 *
 * IndexedDB is the queue. The Zustand store is a copy of it for rendering. An
 * event leaves the queue only when the server says it holds that event, so a
 * failure of any kind leaves it in place to be sent again.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { uuidv7 } from './uuid';

/** API Contract §5: events per batch. */
export const MAX_BATCH = 200;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 5 * 60 * 1_000;

/** The resources with a `/sync` endpoint. */
export type SyncEndpoint = 'attendance-events' | 'activity-entries';

/** Fixed when a batch is first sent, so that every retry repeats it exactly. */
interface Batch {
  readonly key: string;
  readonly deviceTime: string;
}

export interface QueuedEvent {
  /** Assigned by IndexedDB. Orders events even if the device clock moves back. */
  readonly seq: number;
  readonly clientEventId: string;
  readonly deviceRecordedAt: string;
  /** Who recorded it. A shared tablet holds events of more than one person. */
  readonly userId: string | null;
  readonly endpoint: SyncEndpoint;
  readonly payload: Readonly<Record<string, unknown>>;
  /** `review` and `rejected` are answered, and kept so that staff see them. */
  readonly status: 'queued' | 'review' | 'rejected';
  readonly batch: Batch | null;
  /** The server's reason for `review` or `rejected`. */
  readonly code: string | null;
}

export interface SyncRequest {
  readonly endpoint: SyncEndpoint;
  readonly idempotencyKey: string;
  readonly deviceTime: string;
  readonly events: readonly Readonly<Record<string, unknown>>[];
}

export interface SyncResult {
  readonly client_event_id: string;
  readonly result: 'APPLIED' | 'DUPLICATE' | 'PENDING_REVIEW' | 'REJECTED';
  readonly server_event_id?: string;
  readonly code?: string;
}

/** Rejects on any failure. Resolves with one result per event. */
export type SendBatch = (request: SyncRequest) => Promise<readonly SyncResult[]>;

export interface QueueState {
  readonly events: readonly QueuedEvent[];
  /** `retrying`: the last attempt failed and another one is scheduled. */
  readonly sync: 'idle' | 'sending' | 'retrying';
}

export interface WriteQueue {
  readonly store: StoreApi<QueueState>;
  /** Resolves once the event is on disk. */
  enqueue(
    endpoint: SyncEndpoint,
    payload: Readonly<Record<string, unknown>>,
  ): Promise<{ clientEventId: string }>;
  list(): Promise<readonly QueuedEvent[]>;
  /** Sends every queued event. Never rejects: a failure schedules a retry. */
  drain(): Promise<void>;
  /** Applies the server's results to one batch. Returns how many it settled. */
  reconcile(idempotencyKey: string, results: readonly SyncResult[]): Promise<number>;
  /** Starts sending on reconnect. Returns the function that stops it. */
  start(): () => void;
}

interface QueueDb extends DBSchema {
  events: { key: number; value: QueuedEvent };
}

export interface WriteQueueOptions {
  /** Names the database, so each surface has its own queue. */
  readonly name: string;
  readonly send: SendBatch;
  /** The signed-in user. Only their events are sent: the API records the sender as the author. */
  readonly currentUser: () => string | null;
}

/** Counts everyone's events, so that work left by a colleague stays visible. */
export const pendingCount = ({ events }: QueueState): number =>
  events.filter(({ status }) => status === 'queued').length;

export function createWriteQueue({ name, send, currentUser }: WriteQueueOptions): WriteQueue {
  const id = `kf-write-queue-${name}`;
  const store = createStore<QueueState>(() => ({ events: [], sync: 'idle' }));

  let opened: Promise<IDBPDatabase<QueueDb>> | undefined;
  const db = () =>
    (opened ??= openDB<QueueDb>(id, 1, {
      upgrade: (database) => {
        database.createObjectStore('events', { keyPath: 'seq', autoIncrement: true });
      },
    }).catch((error: unknown) => {
      opened = undefined;
      throw error;
    }));

  /** `strict`: the browser reports success only after the write reaches disk. */
  const write = async () =>
    (await db()).transaction('events', 'readwrite', { durability: 'strict' });

  let peers: BroadcastChannel | undefined;
  const refresh = async () => store.setState({ events: await list() });
  const changed = async () => {
    await refresh();
    peers?.postMessage(null);
  };

  const list = async () => (await db()).getAll('events');

  async function enqueue(endpoint: SyncEndpoint, payload: Readonly<Record<string, unknown>>) {
    const event: Omit<QueuedEvent, 'seq'> = {
      clientEventId: uuidv7(),
      deviceRecordedAt: new Date().toISOString(),
      userId: currentUser(),
      endpoint,
      payload,
      status: 'queued',
      batch: null,
      code: null,
    };
    const tx = await write();
    // IndexedDB fills in `seq`, which the store's type cannot express.
    await Promise.all([tx.store.add(event as QueuedEvent), tx.done]);
    await changed();
    // A scheduled retry keeps its delay; a burst of writes must not cut it short.
    if (retryTimer === undefined) void drain();
    return { clientEventId: event.clientEventId };
  }

  /** The batch to send next: an unanswered one unchanged, else a new one. */
  async function claim(): Promise<SyncRequest | null> {
    const user = currentUser();
    const tx = await write();
    const queued = (await tx.store.getAll()).filter(
      ({ status, userId }) => status === 'queued' && userId === user,
    );
    const head = queued.find(({ batch }) => batch) ?? queued[0];
    if (!head) return null;

    const batch = head.batch ?? { key: crypto.randomUUID(), deviceTime: new Date().toISOString() };
    const members = head.batch
      ? queued.filter((event) => event.batch?.key === batch.key)
      : queued.filter(({ endpoint }) => endpoint === head.endpoint).slice(0, MAX_BATCH);
    if (!head.batch) await Promise.all(members.map((event) => tx.store.put({ ...event, batch })));
    await tx.done;

    return {
      endpoint: head.endpoint,
      idempotencyKey: batch.key,
      deviceTime: batch.deviceTime,
      events: members.map(({ payload, clientEventId, deviceRecordedAt }) => ({
        ...payload,
        client_event_id: clientEventId,
        device_recorded_at: deviceRecordedAt,
      })),
    };
  }

  async function reconcile(idempotencyKey: string, results: readonly SyncResult[]) {
    const byId = new Map(results.map((result) => [result.client_event_id, result]));
    const tx = await write();
    const members = (await tx.store.getAll()).filter(({ batch }) => batch?.key === idempotencyKey);
    let settled = 0;
    await Promise.all(
      members.map((event) => {
        const answer = byId.get(event.clientEventId);
        if (answer) settled += 1;
        switch (answer?.result) {
          case 'APPLIED':
          case 'DUPLICATE':
            return tx.store.delete(event.seq);
          case 'PENDING_REVIEW':
          case 'REJECTED':
            return tx.store.put({
              ...event,
              status: answer.result === 'REJECTED' ? 'rejected' : 'review',
              batch: null,
              code: answer.code ?? null,
            });
          default:
            // No answer for this event: it goes into a later batch.
            return tx.store.put({ ...event, batch: null });
        }
      }),
    );
    await tx.done;
    await changed();
    return settled;
  }

  /** One tab sends at a time, so a batch is not sent twice in parallel. */
  const exclusively = async (work: () => Promise<void>): Promise<void> => {
    await ('locks' in navigator ? navigator.locks.request(id, work) : work());
  };

  async function sendAll(): Promise<void> {
    for (let request = await claim(); request; request = await claim()) {
      const settled = await reconcile(request.idempotencyKey, await send(request));
      // Asking again at once would loop on a server that answers nothing useful.
      if (settled === 0) throw new Error('The sync response settled no event');
    }
  }

  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let again = false;

  const cancelRetry = () => {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  };

  async function run(): Promise<void> {
    cancelRetry();
    try {
      do {
        again = false;
        store.setState({ sync: 'sending' });
        await exclusively(sendAll);
      } while (again);
      failures = 0;
      store.setState({ sync: 'idle' });
    } catch {
      const delay = Math.min(FIRST_RETRY_MS * 2 ** failures, MAX_RETRY_MS);
      failures += 1;
      // Spread over half the delay, so devices do not all return together.
      retryTimer = setTimeout(() => void drain(), delay * (0.5 + Math.random() / 2));
      store.setState({ sync: 'retrying' });
    }
  }

  function drain(): Promise<void> {
    // Reconnecting drains again, so an attempt that must fail is not made.
    if (!navigator.onLine) return Promise.resolve();
    again = true;
    return (running ??= run().finally(() => {
      running = undefined;
    }));
  }

  function start() {
    peers = new BroadcastChannel(id);
    peers.onmessage = () => void refresh();
    const resume = () => {
      failures = 0;
      void drain();
    };
    // Timers stop while a tablet sleeps, so coming back also counts.
    const wake = () => {
      if (document.visibilityState === 'visible') resume();
    };
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', wake);
    void refresh().then(resume);

    return () => {
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', wake);
      cancelRetry();
      peers?.close();
      peers = undefined;
    };
  }

  return { store, enqueue, list, drain, reconcile, start };
}
