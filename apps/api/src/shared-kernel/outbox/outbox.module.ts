import { Global, Module } from '@nestjs/common';

import { QueueModule } from '../queue/queue.module.ts';
import { DomainEvents } from './domain-events.ts';
import { OutboxDispatcher } from './outbox-dispatcher.ts';
import { Outbox } from './outbox.ts';

/** Lets any module publish an event. */
@Global()
@Module({ providers: [Outbox], exports: [Outbox] })
export class OutboxModule {}

/** Sends the events, and hands them to their handlers. Worker process only. */
@Global()
@Module({
  imports: [QueueModule, OutboxModule],
  providers: [DomainEvents, OutboxDispatcher],
  exports: [DomainEvents],
})
export class OutboxWorkerModule {}
