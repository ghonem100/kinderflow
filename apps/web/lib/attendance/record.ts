/**
 * Records a check-in or check-out (BR-01, BR-05, BR-11).
 *
 * The event is saved on the device first. With a network it then goes to the
 * server directly, because the person at the door needs the answer now: refused,
 * already in, or done. Without an answer in time it joins the sync queue under
 * the same id, so the server never counts it twice.
 */
import { ApiError } from '../api/error';
import type { QueuedEvent, Subject, WriteQueue } from '../offline/queue';
import type { Roster } from './roster';
import type { Direction, LastEvent, Receipt } from './types';
import { stateAfter } from './view';

/** Longer than this at a door feels broken. */
const ANSWER_WITHIN_MS = 4_000;
/** The event stays out of batches for longer than the call can take. */
const HOLD_MS = ANSWER_WITHIN_MS * 2;

export interface EventInput {
  readonly child: Subject;
  readonly direction: Direction;
  readonly pickupId?: string;
  /** The person was refused here, so the child did not leave. */
  readonly blocked?: boolean;
  readonly presentedPerson?: string;
  readonly acknowledgedAlerts?: readonly string[];
}

export type Outcome =
  | { readonly kind: 'recorded'; readonly receipt: Receipt }
  /** Saved here, and not confirmed by the server yet. */
  | { readonly kind: 'waiting' }
  /** BR-01: this person may not collect the child. */
  | { readonly kind: 'denied' }
  /** BR-11: the child is already in, or already out. */
  | { readonly kind: 'conflict'; readonly existing: LastEvent | null }
  | { readonly kind: 'failed'; readonly error: ApiError };

/** One event, as both endpoints take it. */
export type SendEvent = (
  body: Readonly<Record<string, unknown>>,
  idempotencyKey: string,
  signal: AbortSignal,
) => Promise<Receipt>;

interface RecorderOptions {
  readonly queue: WriteQueue;
  readonly roster: Pick<Roster, 'applyToday' | 'refresh'>;
  readonly send: SendEvent;
}

const bodyOf = (input: EventInput): Record<string, unknown> => ({
  child_id: input.child.id,
  direction: input.direction,
  ...(input.pickupId ? { pickup_person_id: input.pickupId } : {}),
  ...(input.blocked ? { blocked_at_gate: true } : {}),
  ...(input.presentedPerson ? { presented_person: input.presentedPerson } : {}),
  ...(input.acknowledgedAlerts?.length ? { acknowledged_alert_ids: input.acknowledgedAlerts } : {}),
});

/** No answer, or one that says nothing about this event: the queue tries again. */
const isPassing = (error: ApiError): boolean =>
  error.status === null || error.status >= 500 || error.status === 429 || error.status === 408;

const within = <T>(work: Promise<T>, ms: number): Promise<T | 'late'> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

export function createRecorder({ queue, roster, send }: RecorderOptions) {
  const isWaiting = (childId: string) =>
    queue.store
      .getState()
      .events.some(
        ({ endpoint, status, payload }) =>
          endpoint === 'attendance-events' && status === 'queued' && payload.child_id === childId,
      );

  /** The server must know of the check-in before it can judge the check-out. */
  async function catchUp(childId: string): Promise<boolean> {
    if (isWaiting(childId)) await within(queue.drain(), ANSWER_WITHIN_MS);
    return !isWaiting(childId);
  }

  async function ask(event: QueuedEvent, input: EventInput): Promise<Outcome> {
    const id = event.clientEventId;
    try {
      const answer = await within(
        send(
          {
            ...bodyOf(input),
            client_event_id: id,
            device_recorded_at: event.deviceRecordedAt,
          },
          id,
          AbortSignal.timeout(ANSWER_WITHIN_MS),
        ),
        ANSWER_WITHIN_MS,
      );
      if (answer === 'late') {
        await queue.release(id);
        return { kind: 'waiting' };
      }
      const last_event = {
        event_id: answer.id,
        direction: input.direction,
        occurred_at: answer.occurred_at,
      };
      await roster.applyToday(
        new Map([[input.child.id, { state: stateAfter(input.direction), last_event }]]),
      );
      await queue.settle(id);
      return { kind: 'recorded', receipt: answer };
    } catch (error) {
      if (!(error instanceof ApiError) || isPassing(error)) {
        await queue.release(id);
        return { kind: 'waiting' };
      }
      await queue.settle(id);
      // The device was wrong about this child, so it asks what is true.
      void roster.refresh();
      if (error.code === 'PICKUP_NOT_AUTHORIZED') return { kind: 'denied' };
      if (error.code === 'ATTENDANCE_SEQUENCE_CONFLICT') {
        return { kind: 'conflict', existing: conflictOf(error) };
      }
      return { kind: 'failed', error };
    }
  }

  async function submit(input: EventInput): Promise<Outcome> {
    const direct = navigator.onLine && (await catchUp(input.child.id));
    const event = await queue.enqueue('attendance-events', bodyOf(input), {
      subject: input.child,
      ...(direct ? { holdMs: HOLD_MS } : {}),
    });
    return direct ? ask(event, input) : { kind: 'waiting' };
  }

  return async function record(input: EventInput): Promise<Outcome> {
    const outcome = await submit(input);
    // The person at the gate was refused, whether or not the server knows it yet.
    return input.blocked && outcome.kind === 'waiting' ? { kind: 'denied' } : outcome;
  };
}

export type Recorder = ReturnType<typeof createRecorder>;

/** The entry in the way. The API sends it with this one code. */
const conflictOf = ({ problem }: ApiError): LastEvent | null =>
  (problem as { readonly conflict?: LastEvent } | null)?.conflict ?? null;
