/** What a screen shows about a child now: the server's answer, then what this device recorded since. */
import type { QueuedEvent } from '../offline/queue';
import type { Direction, Presence, RosterChild, RosterPickup } from './types';

export interface ChildNow {
  readonly state: Presence;
  /** When the last event happened. */
  readonly at: string | null;
  /** Recorded here, and not yet confirmed by the server. */
  readonly waiting: boolean;
}

/** A calendar day where the nursery is, as `YYYY-MM-DD`. */
export function dayIn(timeZone: string, moment: Date | string | number): string {
  // Building a formatter is slow, and a roster asks hundreds of times for one zone.
  let format = formats.get(timeZone);
  if (!format) formats.set(timeZone, (format = new Intl.DateTimeFormat('en-CA', { timeZone })));
  return format.format(new Date(moment));
}
const formats = new Map<string, Intl.DateTimeFormat>();

const AFTER = { CHECK_IN: 'present', CHECK_OUT: 'left' } as const satisfies Record<
  Direction,
  Presence
>;

export const stateAfter = (direction: Direction): Presence => AFTER[direction];

export function childNow(
  child: RosterChild,
  events: readonly QueuedEvent[],
  timeZone: string,
  now: number = Date.now(),
): ChildNow {
  const today = dayIn(timeZone, now);
  const last = child.today.last_event;
  // A tablet that spent the night offline still has yesterday's states.
  const known =
    last && dayIn(timeZone, last.occurred_at) === today
      ? { state: child.today.state, at: last.occurred_at, waiting: false }
      : { state: 'absent' as const, at: null, waiting: false };

  return events.reduce<ChildNow>((state, { payload, status, deviceRecordedAt }) => {
    if (payload.child_id !== child.id || status !== 'queued' || payload.blocked_at_gate) {
      return state;
    }
    if (dayIn(timeZone, deviceRecordedAt) !== today) return state;
    return {
      state: stateAfter(payload.direction as Direction),
      at: deviceRecordedAt,
      waiting: true,
    };
  }, known);
}

/** BR-01 as far as the device can tell. The server decides again when it gets the event. */
export const mayCollect = (
  { status, valid_until }: RosterPickup,
  timeZone: string,
  now: number = Date.now(),
): boolean => status === 'active' && (!valid_until || dayIn(timeZone, now) <= valid_until);
