/**
 * S3 reachability (KF-S0-API-001 requirement 3: "PG, Redis, S3 reachability").
 *
 * REACHABILITY, deliberately — not an authenticated `HeadBucket`. Any HTTP
 * response from the endpoint, including 403, proves the object store is up and
 * routable from this host, which is what an orchestrator's readiness decision
 * needs. An authenticated check needs the AWS SDK (a large dependency no task
 * has introduced yet) and would turn a credential rotation into "API not
 * ready". Credential correctness is the media module's concern (Sprint 2,
 * `MED-*`), where a failed upload is reported as `STORAGE_UNAVAILABLE`.
 *
 * No credentials are sent: the request is unsigned.
 */
import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';

@Injectable()
export class S3Probe {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async ping(): Promise<void> {
    const res = await fetch(this.config.s3.endpoint, {
      method: 'HEAD',
      signal: AbortSignal.timeout(this.config.health.timeoutMs),
    });
    // Drain so the socket is released; status is irrelevant (see header).
    await res.arrayBuffer().catch(() => undefined);
  }
}
