/** `X-Device-Time` (API Contract §5): the device's clock at the moment of sending. */
import { isISO8601 } from 'class-validator';
import type { Request } from 'express';

/**
 * A batch that is sent again repeats its body, so the time in it may be old. This counts
 * first. Undefined when it is missing or no time at all.
 */
export function deviceTimeOf(req: Request): string | undefined {
  const time = req.header('x-device-time');
  return time !== undefined && isISO8601(time, { strict: true }) && !Number.isNaN(Date.parse(time))
    ? time
    : undefined;
}
