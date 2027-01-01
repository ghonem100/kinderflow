/**
 * The line in the log that somebody is alerted from when passwords are tried out
 * (docs/09_Deployment/Alerts.md; RBAC §7). The audit log has the entry of each refusal.
 *
 * An address is personal data and never in the log, so `from` is a keyed hash of it: the
 * same for everything that comes from one place, and nobody can work the address out of it.
 * Where it was is in the audit log, under the same `trace_id`.
 */
import { createHmac, hkdfSync, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import type { Device } from './session.service.ts';

/** `locked`: the address was closed already, so nothing was checked. */
type Reason = 'password' | 'code' | 'locked';

@Injectable()
export class FailedSignIns {
  private readonly key: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FailedSignIns.name);
    const secret = config.jwt.privateKeyPem ?? randomBytes(32);
    this.key = Buffer.from(hkdfSync('sha256', secret, '', 'kf-failed-sign-in', 32));
  }

  report({ ip }: Pick<Device, 'ip'>, reason: Reason): void {
    const from = ip && createHmac('sha256', this.key).update(ip).digest('hex').slice(0, 16);
    this.logger.warn({ security_event: 'SEC-AUTH-002', reason, from }, 'a sign-in failed');
  }
}
