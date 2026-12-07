/**
 * `X-Request-Id` → `trace_id` (API Contract §1 "Request IDs"; SAD §9).
 *
 * A client MAY send `X-Request-Id`; the server ALWAYS returns one. A supplied
 * id is reused only if it is a plausible token — it lands in every log line and
 * in the error body, so an unbounded header value would be a log-injection and
 * log-bloat vector. Anything else is replaced by a fresh UUID.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const REQUEST_ID_HEADER = 'x-request-id';

/** UUIDs and similar opaque ids: 8–128 chars of `[A-Za-z0-9._-]`. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
  const supplied = req.headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
  const id = candidate !== undefined && SAFE_REQUEST_ID.test(candidate) ? candidate : randomUUID();
  res.setHeader('X-Request-Id', id);
  return id;
}

/** The trace id pino-http assigned to this request (`req.id`). */
export function traceIdOf(req: unknown): string {
  const id = (req as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : randomUUID();
}
