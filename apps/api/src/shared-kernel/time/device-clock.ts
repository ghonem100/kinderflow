/** The clock of a device against ours (API Contract §5; KF-S3-SYNC-004). */
import { DAY_MS } from './calendar.ts';

export interface DeviceClock {
  /** More than a day off. It says nothing then, and a person has to look. */
  readonly isOff: boolean;
  /** When something happened by our clock. Never in the future. */
  at(recorded: Date): Date;
  /** The same for a time that may turn out to be ahead of us, which is a mistake to report. */
  raw(recorded: Date): Date;
}

/**
 * `sentAt` is what the device's clock said when we received its batch at `receivedAt`.
 * A difference of up to `toleranceMs` is the network's, and is left alone.
 */
export function clockOf(
  sentAt: Date,
  receivedAt: Date,
  { toleranceMs = 0 }: { readonly toleranceMs?: number } = {},
): DeviceClock {
  const difference = sentAt.getTime() - receivedAt.getTime();
  const ahead = Math.abs(difference) > toleranceMs ? difference : 0;
  const raw = (recorded: Date): Date => new Date(recorded.getTime() - ahead);
  return {
    isOff: Math.abs(difference) > DAY_MS,
    raw,
    at: (recorded) => new Date(Math.min(raw(recorded).getTime(), receivedAt.getTime())),
  };
}
