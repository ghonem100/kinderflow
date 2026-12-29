/**
 * Writes made on this device that the server has not answered yet
 * (Blueprint §2, API Contract §5).
 *
 * IndexedDB is the queue. The Zustand store is a copy of it for rendering. An
 * event leaves the queue only when the server says it holds that event, so a
 * failure of any kind leaves it in place to be sent again. Whoever is signed in
 * sends everyone's events: each one names the person who recorded it.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { uuidv7 } from './uuid';

/** API Contract §5: events per batch. */
export const MAX_BATCH = 200;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 5 * 60 * 1_000;
/** An event that waits longer than this needs a person (Blueprint §2). It is kept all the same. */
export const MAX_WAIT_MS = 24 * 60 * 60 * 1_000;

/** The resources with a `/sync` endpoint. */
export type SyncEndpoint = 'attendance-events' | 'activity-entries';
/** Who is in the building goes first. One that fails does not hold up the other. */
const ENDPOINTS: readonly SyncEndpoint[] = ['attendance-events', 'activity-entries'];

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
  /** Whom it is about, for messages on this device. Never sent. */
  readonly subject?: Subject | null;
  /** A direct call is under way. Until this time the event stays out of batches. */
  readonly heldUntil?: number | null;
}

export interface Subject {
  readonly id: string;
  readonly name: { readonly ar: string; readonly en: string };
}

export interface HoldOptions {
  /**
   * Saves the event and leaves sending to the caller, who calls `settle`,
   * `release` or `withdraw`. After this time the event joins a batch by itself.
   */
  readonly holdMs?: number;
}

export interface EnqueueOptions extends HoldOptions {
  readonly subject?: Subject;
}

export interface NewEvent {
  readonly payload: Readonly<Record<string, unknown>>;
  readonly subject?: Subject;
}

export interface SyncRequest {
  readonly endpoint: SyncEndpoint;
  readonly idempotencyKey: string;
  readonly deviceTime: string;
  readonly events: readonly Readonly<Record<string, unknown>>[];
}

type ResultCode = 'APPLIED' | 'DUPLICATE' | 'PENDING_REVIEW' | 'REJECTED';

export interface SyncResult {
  readonly client_event_id: string;
  readonly result: ResultCode;
  /** For an event the server had already: what became of it the first time. */
  readonly first_result?: ResultCode;
  readonly server_event_id?: string;
  readonly code?: string;
}

/** After a lost answer the server says DUPLICATE, which alone would hide a pending review. */
export const finalResult = ({ result, first_result }: SyncResult): ResultCode =>
  result === 'DUPLICATE' ? (first_result ?? result) : result;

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
    options?: EnqueueOptions,
  ): Promise<QueuedEvent>;
  /** Several events at once: all of them are on disk, or none is. */
  enqueueAll(
    endpoint: SyncEndpoint,
    items: readonly NewEvent[],
    options?: HoldOptions,
  ): Promise<readonly QueuedEvent[]>;
  /** The server answered a direct call for this event, so it leaves the queue. */
  settle(clientEventId: string): Promise<void>;
  /** The direct call failed: the event goes the usual way. */
  release(clientEventId: string): Promise<void>;
  /** Takes back events that were never sent. Returns how many: one that was sent stays. */
  withdraw(clientEventIds: readonly string[]): Promise<number>;
  /** Sends a rejected event once more. */
  retry(clientEventId: string): Promise<void>;
  /** Removes an answered event from the device. An event without an answer stays. */
  dismiss(clientEventId: string): Promise<void>;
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
  /** The signed-in user, or null when nobody is. */
  readonly currentUser: () => string | null;
  /** Runs before answered events change in the queue, so a screen never shows a gap. */
  readonly onAnswers?: (
    answers: readonly { readonly event: QueuedEvent; readonly result: SyncResult }[],
  ) => Promise<void> | void;
}

/** Counts everyone's events, so that work left by a colleague stays visible. */
export const pendingCount = ({ events }: QueueState): number =>
  events.filter(({ status }) => status === 'queued').length;

/** Events that have waited too long. They stay in the queue until the server answers. */
export const overdue = ({ events }: QueueState, now: number): QueuedEvent[] =>
  events.filter(
    ({ status, deviceRecordedAt }) =>
      status === 'queued' && now - Date.parse(deviceRecordedAt) > MAX_WAIT_MS,
  );

export function createWriteQueue({
  name,
  send,
  currentUser,
  onAnswers,
}: WriteQueueOptions): WriteQueue {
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

  async function enqueueAll(
    endpoint: SyncEndpoint,
    items: readonly NewEvent[],
    { holdMs }: HoldOptions = {},
  ): Promise<readonly QueuedEvent[]> {
    const deviceRecordedAt = new Date().toISOString();
    const events = items.map(({ payload, subject }): Omit<QueuedEvent, 'seq'> => ({
      clientEventId: uuidv7(),
      deviceRecordedAt,
      userId: currentUser(),
      endpoint,
      payload,
      status: 'queued',
      batch: null,
      code: null,
      subject: subject ?? null,
      heldUntil: holdMs === undefined ? null : Date.now() + holdMs,
    }));
    const tx = await write();
    // IndexedDB fills in `seq`, which the store's type cannot express.
    const [seqs] = await Promise.all([
      Promise.all(events.map((event) => tx.store.add(event as QueuedEvent))),
      tx.done,
    ]);
    await changed();
    if (holdMs === undefined) drainUnlessWaiting();
    else watchHeld();
    return events.map((event, index) => ({ ...event, seq: seqs[index]! }));
  }

  async function enqueue(
    endpoint: SyncEndpoint,
    payload: Readonly<Record<string, unknown>>,
    { subject, ...options }: EnqueueOptions = {},
  ): Promise<QueuedEvent> {
    const [event] = await enqueueAll(
      endpoint,
      [{ payload, ...(subject ? { subject } : {}) }],
      options,
    );
    return event!;
  }

  /** A scheduled retry keeps its delay; a burst of writes must not cut it short. */
  const drainUnlessWaiting = () => {
    if (retryTimer === undefined) void drain();
  };

  /** Changes one event, or removes it when `change` returns null. */
  async function edit(id: string, change: (event: QueuedEvent) => QueuedEvent | null) {
    const tx = await write();
    const event = (await tx.store.getAll()).find(({ clientEventId }) => clientEventId === id);
    if (event) {
      const next = change(event);
      await (next ? tx.store.put(next) : tx.store.delete(event.seq));
    }
    await tx.done;
    await changed();
  }

  const settle = (id: string) => edit(id, () => null);

  async function release(id: string) {
    await edit(id, (event) => ({ ...event, heldUntil: null }));
    drainUnlessWaiting();
  }

  async function withdraw(ids: readonly string[]): Promise<number> {
    const tx = await write();
    const unsent = (await tx.store.getAll()).filter(
      ({ clientEventId, status, batch }) =>
        ids.includes(clientEventId) && status === 'queued' && batch === null,
    );
    await Promise.all([...unsent.map(({ seq }) => tx.store.delete(seq)), tx.done]);
    await changed();
    return unsent.length;
  }

  async function retry(id: string) {
    await edit(id, (event) =>
      event.status === 'rejected' ? { ...event, status: 'queued', code: null } : event,
    );
    await drain();
  }

  const dismiss = (id: string) => edit(id, (event) => (event.status === 'queued' ? event : null));

  let heldTimer: ReturnType<typeof setTimeout> | undefined;
  /** Sends an event whose direct call never came back, once its time is up. */
  function watchHeld() {
    clearTimeout(heldTimer);
    const times = store
      .getState()
      .events.flatMap(({ heldUntil }) => (heldUntil ? [heldUntil] : []))
      .filter((time) => time > Date.now());
    if (times.length === 0) return;
    heldTimer = setTimeout(
      () => {
        void drain();
        watchHeld();
      },
      Math.min(...times) - Date.now() + 1,
    );
  }

  /** The batch to send next: an unanswered one unchanged, else a new one. */
  async function claim(endpoint: SyncEndpoint): Promise<SyncRequest | null> {
    if (currentUser() === null) return null;
    const tx = await write();
    const now = Date.now();
    const queued = (await tx.store.getAll()).filter(
      (event) =>
        event.endpoint === endpoint &&
        event.status === 'queued' &&
        !(event.heldUntil && event.heldUntil > now),
    );
    const head = queued.find(({ batch }) => batch) ?? queued[0];
    if (!head) return null;

    const batch = head.batch ?? { key: crypto.randomUUID(), deviceTime: new Date().toISOString() };
    const members = head.batch
      ? queued.filter((event) => event.batch?.key === batch.key)
      : queued.slice(0, MAX_BATCH);
    if (!head.batch) await Promise.all(members.map((event) => tx.store.put({ ...event, batch })));
    await tx.done;

    return {
      endpoint,
      idempotencyKey: batch.key,
      deviceTime: batch.deviceTime,
      events: members.map(({ payload, clientEventId, deviceRecordedAt, userId }) => ({
        ...payload,
        // Always there, so a batch stays the same when a colleague sends it again.
        ...(userId ? { recorded_by: userId } : {}),
        client_event_id: clientEventId,
        device_recorded_at: deviceRecordedAt,
      })),
    };
  }

  async function reconcile(idempotencyKey: string, results: readonly SyncResult[]) {
    const byId = new Map(results.map((result) => [result.client_event_id, result]));
    // Before the transaction: IndexedDB closes one that waits for anything else.
    await onAnswers?.(
      (await list()).flatMap((event) => {
        const result = event.batch?.key === idempotencyKey && byId.get(event.clientEventId);
        return result ? [{ event, result }] : [];
      }),
    );
    const tx = await write();
    const members = (await tx.store.getAll()).filter(({ batch }) => batch?.key === idempotencyKey);
    let settled = 0;
    await Promise.all(
      members.map((event) => {
        const answer = byId.get(event.clientEventId);
        if (answer) settled += 1;
        const result = answer && finalResult(answer);
        switch (result) {
          case 'APPLIED':
          case 'DUPLICATE':
            return tx.store.delete(event.seq);
          case 'PENDING_REVIEW':
          case 'REJECTED':
            return tx.store.put({
              ...event,
              status: result === 'REJECTED' ? 'rejected' : 'review',
              batch: null,
              code: answer?.code ?? null,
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

  async function sendEvery(endpoint: SyncEndpoint): Promise<void> {
    for (let request = await claim(endpoint); request; request = await claim(endpoint)) {
      const settled = await reconcile(request.idempotencyKey, await send(request));
      // Asking again at once would loop on a server that answers nothing useful.
      if (settled === 0) throw new Error('The sync response settled no event');
    }
  }

  async function sendAll(): Promise<void> {
    const failed: unknown[] = [];
    for (const endpoint of ENDPOINTS) {
      await sendEvery(endpoint).catch((error: unknown) => failed.push(error));
    }
    if (failed.length > 0) throw failed[0];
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
    void refresh().then(() => {
      resume();
      watchHeld();
    });

    return () => {
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', wake);
      cancelRetry();
      clearTimeout(heldTimer);
      peers?.close();
      peers = undefined;
    };
  }

  return {
    store,
    enqueue,
    enqueueAll,
    settle,
    release,
    withdraw,
    retry,
    dismiss,
    list,
    drain,
    reconcile,
    start,
  };
}
