// VIOLATION: @kf/shared imports a Node built-in, so it is no longer isomorphic.
import { createHash } from 'node:crypto';

export const sha = (text: string) => createHash('sha256').update(text).digest('hex');
