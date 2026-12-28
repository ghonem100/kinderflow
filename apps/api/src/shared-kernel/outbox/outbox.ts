/**
 * Domain events, written in the transaction of the change they report (SAD §3.2;
 * Blueprint "Outbox"; KF-S2-CHILD-012).
 *
 *   await this.outbox.publish('ChildEnrolled', { child_id, branch_id, classroom_id });
 *
 * Call it inside the unit of work. When that rolls back, the event was never there; when
 * it commits, the worker sends the event however often it crashes on the way.
 */
import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { DomainEventPayloads, EmittedEventName } from '@kf/contracts';

import { PrismaService } from '../database/prisma.service.ts';
import { getTenantStore } from '../tenancy/tenant-context.ts';

const EVENT_VERSION = 1;

/** The same UUID (version 8) for the same words. */
function idFrom(...words: readonly string[]): string {
  const hex = createHash('sha256').update(JSON.stringify(words)).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

@Injectable()
export class Outbox {
  constructor(private readonly prisma: PrismaService) {}

  async publish<T extends EmittedEventName>(type: T, data: DomainEventPayloads[T]): Promise<void> {
    await this.prisma.client.outboxEvent.create({
      data: { tenantId: getTenantStore()!.tenantId!, type, version: EVENT_VERSION, data },
    });
  }

  /**
   * For what must be told once although it may be reported again. False: it was already
   * there. `once` names the occasion within the tenant.
   */
  async publishOnce<T extends EmittedEventName>(
    once: string,
    type: T,
    data: DomainEventPayloads[T],
  ): Promise<boolean> {
    const tenantId = getTenantStore()!.tenantId!;
    const { count } = await this.prisma.client.outboxEvent.createMany({
      data: [{ id: idFrom(tenantId, type, once), tenantId, type, version: EVENT_VERSION, data }],
      skipDuplicates: true,
    });
    return count === 1;
  }
}
