import { Global, Module } from '@nestjs/common';

import { QueueRegistry } from './queue.registry.ts';

/**
 * BullMQ module (KF-S0-API-002). Global, like `RedisModule`: queues are
 * infrastructure every module may enqueue onto. Nothing connects until a queue
 * or worker is first requested, so importing it costs a process nothing.
 */
@Global()
@Module({ providers: [QueueRegistry], exports: [QueueRegistry] })
export class QueueModule {}
