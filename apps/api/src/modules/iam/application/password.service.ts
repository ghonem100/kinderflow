/**
 * Hashing, verification and policy (KF-S1-AUTH-002).
 */
import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';

import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { checkPassword, type PasswordViolation } from '../domain/password-policy.ts';
import { isCommonPassword } from '../infrastructure/common-passwords.ts';

/**
 * Argon2id at the OWASP baseline: 19 MiB, 2 passes, 1 lane. The parameters are
 * stored inside each hash, so raising them here leaves old hashes readable, and
 * `needsRehash` upgrades them at the next login.
 */
export const ARGON2_PARAMS = Object.freeze({
  algorithm: 2 satisfies Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
});

const CURRENT = `$argon2id$v=19$m=${ARGON2_PARAMS.memoryCost},t=${ARGON2_PARAMS.timeCost},p=${ARGON2_PARAMS.parallelism}$`;

const MESSAGES: Record<PasswordViolation, string> = {
  PASSWORD_TOO_SHORT: 'Use at least 10 characters.',
  PASSWORD_TOO_LONG: 'Use at most 256 characters.',
  PASSWORD_BREACHED: 'This password is on a list of leaked passwords. Choose another one.',
};

@Injectable()
export class PasswordService {
  /** Compared against when there is no account, so both paths do the same work. */
  private readonly decoy = this.hash(randomBytes(32).toString('base64'));

  hash(password: string): Promise<string> {
    return hash(password, ARGON2_PARAMS);
  }

  /**
   * `storedHash` is null when the account does not exist or has no password. The
   * answer is then false, after exactly the work a wrong password costs: a faster
   * refusal would tell a caller which addresses are registered.
   */
  async verify(storedHash: string | null, password: string): Promise<boolean> {
    const matches = await verify(storedHash ?? (await this.decoy), password);
    return matches && storedHash !== null;
  }

  needsRehash(storedHash: string): boolean {
    return !storedHash.startsWith(CURRENT);
  }

  /** Throws `VALIDATION_FAILED` naming the rule. `pointer` is the request field. */
  assertAcceptable(password: string, pointer = '/password'): void {
    const violation = checkPassword(password, isCommonPassword);
    if (violation)
      throw new AppError('VALIDATION_FAILED', {
        errors: [{ pointer, code: violation, message: MESSAGES[violation] }],
      });
  }
}
