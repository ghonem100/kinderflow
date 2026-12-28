/** Sends the queued emails over SMTP. Runs in the worker process. */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'bullmq';
import { createTransport } from 'nodemailer';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import { QueueRegistry } from '../queue/queue.registry.ts';
import { renderMail, SECRET_PARAMS } from './mail-templates.ts';
import { MAIL_QUEUE, type Mail } from './mailer.ts';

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
  ) {}

  onApplicationBootstrap(): void {
    const { host, port, secure, user, password, from } = this.config.smtp;
    const transport = createTransport({
      host,
      port,
      secure,
      // Without TLS from the start, insist on STARTTLS wherever mail leaves the machine.
      requireTLS: !secure && this.config.isDeployed,
      ...(user === undefined ? {} : { auth: { user, pass: password ?? '' } }),
    });
    this.queues.registerWorker(
      MAIL_QUEUE,
      async ({ data }: Job<Mail>) => {
        await transport.sendMail({
          from,
          to: data.to,
          ...renderMail(data.template, data.locale, data.params),
        });
      },
      { redact: withoutSecrets },
    );
  }
}
