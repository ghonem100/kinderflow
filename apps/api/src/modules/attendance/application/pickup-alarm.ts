/**
 * SEC-SAFE-001: somebody came for a child who may not collect them. The audit entry says
 * who; the event tells the guardians and the manager (KF-S3-ATT-009). Once for each
 * attempt, however often a device reports it.
 */
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';

export interface Attempt {
  readonly childId: string;
  readonly branchId: string;
  readonly clientEventId: string;
  readonly occurredAt: Date;
  readonly refusal: string;
  /** As the device said it. It may name nobody the nursery knows. */
  readonly claimedPickupId: string | null;
  readonly knownPickupId: string | null;
  readonly presentedPerson: string | null;
  /** The child stayed. */
  readonly blocked: boolean;
  readonly offline: boolean;
}

@Injectable()
export class PickupAlarm {
  constructor(
    private readonly outbox: Outbox,
    private readonly audit: AuditWriter,
    private readonly logger: PinoLogger,
  ) {}

  /** Last in the unit of work, which must then commit. */
  async raise(attempt: Attempt): Promise<void> {
    const { childId, branchId, clientEventId, claimedPickupId, presentedPerson, blocked } = attempt;
    const isNew = await this.outbox.publishOnce(
      JSON.stringify([clientEventId, claimedPickupId, presentedPerson, blocked]),
      'UnauthorizedPickupAttempted',
      {
        child_id: childId,
        branch_id: branchId,
        client_event_id: clientEventId,
        occurred_at: attempt.occurredAt.toISOString(),
        pickup_person_id: attempt.knownPickupId,
        offline: attempt.offline,
        blocked,
      },
    );
    if (!isNew) return;
    // The nursery is told by the event. This line is for the volume of all nurseries
    // (docs/09_Deployment/Alerts.md), so it names nobody.
    this.logger.warn({ security_event: 'SEC-SAFE-001', blocked }, 'unauthorized pickup attempt');
    const after = {
      child_id: childId,
      client_event_id: clientEventId,
      refusal: attempt.refusal,
      pickup_person_id: claimedPickupId,
      presented_person: presentedPerson,
      blocked,
      offline: attempt.offline,
    };
    await this.audit.write({
      action: 'SEC-SAFE-001',
      entityType: 'children',
      entityId: childId,
      branchId,
      after,
      // Who it was is the point of this record.
      recordValues: Object.keys(after),
    });
  }
}
