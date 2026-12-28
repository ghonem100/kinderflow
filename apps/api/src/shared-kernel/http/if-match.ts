/** Optimistic locking (API Contract §1): the `version` a client read, from `If-Match`. */
import type { Request } from 'express';

import { AppError } from '../errors/app-error.ts';

/**
 * A missing header is refused, because the write could undo someone else's change.
 * `min: 0` is for a set that exists, at version 0, before anyone wrote to it.
 */
export function versionOf(req: Request, { min = 1 } = {}): number {
  const match = /^"(0|[1-9][0-9]{0,8})"$/.exec(req.header('if-match') ?? '');
  if (!match || Number(match[1]) < min)
    throw new AppError('REQUEST_MALFORMED', {
      detail: 'Send If-Match with the version you read, in double quotes.',
    });
  return Number(match[1]);
}
