/**
 * Domain events, written in the transaction of the change they report (SAD §3.2;
 * Blueprint "Outbox"; KF-S2-CHILD-012).
 *
 *   await this.outbox.publish('ChildEnrolled', { child_id, branch_id, classroom_id });
 *
 * Call it inside the unit of work. When that rolls back, the event was never there; when
 * it commits, the worker sends the event however often it crashes on the way.
 */
import { Injectable } from '@nestjs/common';
import type { DomainEventPayloads, EmittedEventName } from '@kf/contracts';

import { PrismaService } from '../database/prisma.service.ts';
import { getTenantStore } from '../tenancy/tenant-context.ts';

const EVENT_VERSION = 1;

@Injectable()
export class Outbox {
  constructor(private readonly prisma: PrismaService) {}

  async publish<T extends EmittedEventName>(type: T, data: DomainEventPayloads[T]): Promise<void> {
    await this.prisma.client.outboxEvent.create({
      data: { tenantId: getTenantStore()!.tenantId!, type, version: EVENT_VERSION, data },
    });
  }
}
