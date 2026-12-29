/** Sends the queued emails over SMTP. Runs in the worker process. */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { isFinalAttempt } from '../queue/queue-policy.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';
import { renderMail, SECRET_PARAMS } from './mail-templates.ts';
import { MailTransport } from './mail-transport.ts';
import { MAIL_QUEUE, SAFETY_TEMPLATES, type Mail } from './mailer.ts';

const withoutSecrets = (mail: Mail): Mail => ({
  ...mail,
  params: Object.fromEntries(
    Object.entries(mail.params).map(([key, value]) => [
      key,
      SECRET_PARAMS.has(key) ? '[removed]' : value,
    ]),
  ) as unknown as Mail['params'],
});

@Injectable()
export class MailWorker implements OnApplicationBootstrap {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queues: QueueRegistry,
    private readonly transport: MailTransport,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MailWorker.name);
  }

  onApplicationBootstrap(): void {
    this.queues.registerWorker(MAIL_QUEUE, (job: Job<Mail>) => this.send(job), {
      redact: withoutSecrets,
      perSecond: this.config.smtp.perSecond,
    });
  }

  private async send(job: Job<Mail>): Promise<void> {
    const { template, to, locale, params } = job.data;
    try {
      await this.transport.send(to, renderMail(template, locale, params));
    } catch (err) {
      // Operations are alerted by errors in the log. Nobody reads a dead-letter queue at night.
      if (SAFETY_TEMPLATES.has(template) && isFinalAttempt(job, err))
        this.logger.error({ template, jobId: job.id }, 'a safety alert was not delivered by email');
      throw err;
    }
  }
}
