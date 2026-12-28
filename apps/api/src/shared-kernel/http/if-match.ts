/** Optimistic locking (API Contract §1): the `version` a client read, from `If-Match`. */
import type { Request } from 'express';

import { AppError } from '../errors/app-error.ts';

/** A missing header is refused, because the write could undo someone else's change. */
export function versionOf(req: Request): number {
  const match = /^"([1-9][0-9]{0,8})"$/.exec(req.header('if-match') ?? '');
  if (!match)
    throw new AppError('REQUEST_MALFORMED', {
      detail: 'Send If-Match with the version you read, in double quotes.',
    });
  return Number(match[1]);
}
