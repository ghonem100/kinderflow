import { Global, Module } from '@nestjs/common';

import { QueueModule } from '../queue/queue.module.ts';
import { MailTransport } from './mail-transport.ts';
import { MailWorker } from './mail-worker.ts';
import { Mailer } from './mailer.ts';

/** Lets any module queue an email. The transport is for the worker process. */
@Global()
@Module({
  imports: [QueueModule],
  providers: [Mailer, MailTransport],
  exports: [Mailer, MailTransport],
})
export class MailModule {}

/** Sends them. Imported by the worker process only. */
@Module({ imports: [QueueModule], providers: [MailWorker] })
export class MailWorkerModule {}
