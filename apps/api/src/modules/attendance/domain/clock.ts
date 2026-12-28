/** The clock of a device against ours (API Contract §5; KF-S3-SYNC-004). */
import { DAY_MS } from '../../../shared-kernel/time/calendar.ts';

export interface DeviceClock {
  /** More than a day off. It says nothing then, and a person has to look. */
  readonly isOff: boolean;
  /** When something happened by our clock. Never in the future. */
  at(recorded: Date): Date;
}

/** `sentAt` is what the device's clock said when we received its batch at `receivedAt`. */
export function clockOf(sentAt: Date, receivedAt: Date): DeviceClock {
  const ahead = sentAt.getTime() - receivedAt.getTime();
  return {
    isOff: Math.abs(ahead) > DAY_MS,
    at: (recorded) => new Date(Math.min(recorded.getTime() - ahead, receivedAt.getTime())),
  };
}
