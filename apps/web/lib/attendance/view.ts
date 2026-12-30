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

/** The API's `DAY_ENDS_AT`: until then a child may still be collected from the day before. */
const DAY_ENDS_AT_HOUR = 3;
function isSmallHours(timeZone: string, moment: number): boolean {
  let clock = clocks.get(timeZone);
  if (!clock)
    clocks.set(
      timeZone,
      (clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' })),
    );
  return Number(clock.format(moment)) < DAY_ENDS_AT_HOUR;
}
const clocks = new Map<string, Intl.DateTimeFormat>();

const ABSENT: ChildNow = { state: 'absent', at: null, waiting: false };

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
  // Four hours before any of the small hours it was yesterday, also when the clocks change.
  const eve = isSmallHours(timeZone, now) ? dayIn(timeZone, now - 4 * 3_600_000) : today;
  const counts = (moment: string) => [today, eve].includes(dayIn(timeZone, moment));
  const last = child.today.last_event;
  // A tablet that spent the night offline still has yesterday's states.
  const known: ChildNow =
    last && counts(last.occurred_at)
      ? { state: child.today.state, at: last.occurred_at, waiting: false }
      : ABSENT;

  const result = events.reduce<ChildNow>(
    (state, { endpoint, payload, status, deviceRecordedAt }) => {
      if (endpoint !== 'attendance-events') return state;
      if (payload.child_id !== child.id || status !== 'queued' || payload.blocked_at_gate) {
        return state;
      }
      if (!counts(deviceRecordedAt)) return state;
      return {
        state: stateAfter(payload.direction as Direction),
        at: deviceRecordedAt,
        waiting: true,
      };
    },
    known,
  );
  // Of yesterday only a child who is still here counts.
  return result.at && result.state !== 'present' && dayIn(timeZone, result.at) !== today
    ? ABSENT
    : result;
}

/** BR-01 as far as the device can tell. The server decides again when it gets the event. */
export const mayCollect = (
  { status, valid_until }: RosterPickup,
  timeZone: string,
  now: number = Date.now(),
): boolean => status === 'active' && (!valid_until || dayIn(timeZone, now) <= valid_until);

/** Minutes that the clock in a zone is ahead of UTC at a moment. */
function offsetAt(timeZone: string, moment: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(moment);
  const at = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const local = Date.UTC(at('year'), at('month') - 1, at('day'), at('hour'), at('minute'));
  return Math.round((local - moment) / 60_000);
}

/** A moment as `<input type="datetime-local">` holds it, on the nursery's clock. */
export const toLocalInput = (moment: string, timeZone: string): string => {
  const at = Date.parse(moment);
  return new Date(at + offsetAt(timeZone, at) * 60_000).toISOString().slice(0, 16);
};

/** The way back. Text that is no time comes back as it is, for the form to refuse. */
export function fromLocalInput(text: string, timeZone: string): string {
  const asUtc = Date.parse(`${text}Z`);
  if (Number.isNaN(asUtc)) return text;
  const guess = asUtc - offsetAt(timeZone, asUtc) * 60_000;
  // The first guess is an hour off when the clocks change in between.
  return new Date(asUtc - offsetAt(timeZone, guess) * 60_000).toISOString();
}
