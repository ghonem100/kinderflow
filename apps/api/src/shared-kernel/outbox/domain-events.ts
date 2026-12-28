/**
 * What the worker does when a domain event arrives.
 *
 *   events.on('PickupListChanged', async ({ data }) => { … });
 *
 * A handler runs in a unit of work of the event's tenant. It may return a function,
 * which is called after the commit: that is the place for an email. An event can arrive
 * again after a failure, so a handler has to bear a second run.
 */
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { DomainEventPayloads, EmittedEventName } from '@kf/contracts';
import type { Job } from 'bullmq';

import { runWithAuditContext } from '../audit/audit-context.ts';
import { PrismaService } from '../database/prisma.service.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';

export const DOMAIN_EVENTS_QUEUE = 'domain-events';

export interface DomainEvent<T extends EmittedEventName = EmittedEventName> {
  /** The outbox row's id: a consumer's dedupe key. */
  readonly id: string;
  readonly tenantId: string;
  readonly type: T;
  readonly version: number;
  readonly occurred_at: string;
  readonly data: DomainEventPayloads[T];
}

type AfterCommit = () => Promise<unknown>;
export type EventHandler<T extends EmittedEventName> = (
  event: DomainEvent<T>,
) => Promise<AfterCommit | void>;

@Injectable()
export class DomainEvents implements OnApplicationBootstrap {
  private readonly handlers = new Map<string, EventHandler<never>[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueRegistry,
  ) {}

  /** Call it from a constructor or `onModuleInit`, before the worker starts. */
  on<T extends EmittedEventName>(type: T, handler: EventHandler<T>): void {
    const handlers = this.handlers.get(type) ?? [];
    this.handlers.set(type, [...handlers, handler as unknown as EventHandler<never>]);
  }

  onApplicationBootstrap(): void {
    this.queues.registerWorker(DOMAIN_EVENTS_QUEUE, ({ data }: Job<DomainEvent>) =>
      this.handle(data),
    );
  }

  private async handle(event: DomainEvent): Promise<void> {
    const context = { actorId: null, traceId: `event-${event.id}`, ip: null };
    await runWithAuditContext(context, async () => {
      for (const handler of this.handlers.get(event.type) ?? []) {
        const after = await this.prisma.unitOfWork(event.tenantId, () => handler(event as never));
        await after?.();
      }
    });
  }
}
