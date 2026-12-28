/**
 * The offline breach list: about 49,000 leaked passwords, shipped as data by
 * `@zxcvbn-ts/language-common`.
 *
 * Offline on purpose. A lookup service would see part of a hash of every password
 * a nursery sets, and would make sign-up depend on someone else's uptime. The
 * price is a shorter list; the function type is the seam if that changes.
 */
import { dictionary } from '@zxcvbn-ts/language-common';

import type { BreachList } from '../domain/password-policy.ts';

const COMMON: ReadonlySet<string> = new Set(
  (dictionary['passwords-common'] as readonly string[]).map((word) => word.toLowerCase()),
);

export const isCommonPassword: BreachList = (candidate) => COMMON.has(candidate);
