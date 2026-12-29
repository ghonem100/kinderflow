/**
 * Queues an email; the worker process sends it (`mail-worker.ts`).
 *
 * Call it AFTER the unit of work commits: an email cannot be rolled back.
 *
 * Emailed links are credentials, so a job leaves Redis as soon as it is done, and
 * the dead-letter copy of a failed one has its link removed. It cannot be replayed;
 * the user asks for a new link.
 */
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { QueueRegistry } from '../queue/queue.registry.ts';
import type { MailLocale, MailParams, MailTemplate } from './mail-templates.ts';

export const MAIL_QUEUE = 'mail';
/** Tried for longer, and operations hear of it when they stay undelivered (KF-S5-NOTIF-004). */
export const SAFETY_TEMPLATES: ReadonlySet<MailTemplate> = new Set([
  'pickup-refused',
  'serious-incident',
  'nursery-opened-to-staff',
  'audit-chain-broken',
]);

export interface Mail<T extends MailTemplate = MailTemplate> {
  readonly template: T;
  readonly to: string;
  readonly locale: MailLocale;
  readonly params: MailParams[T];
}

@Injectable()
export class Mailer {
  constructor(
    private readonly queues: QueueRegistry,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(Mailer.name);
  }

  /**
   * Never fails, so a request need not wait for it. Resolves to whether the email
   * was queued.
   */
  send<T extends MailTemplate>(mail: Mail<T>): Promise<boolean> {
    return this.queues
      .queue<Mail>(MAIL_QUEUE)
      .add(mail.template, mail, {
        ...(SAFETY_TEMPLATES.has(mail.template) && this.queues.toProvider()),
        removeOnComplete: true,
        removeOnFail: true,
      })
      .then(
        () => true,
        (err: unknown) => {
          this.logger.error({ err, template: mail.template }, 'could not queue an email');
          return false;
        },
      );
  }
}

/** Arabic unless the user or the nursery chose another language. */
export const mailLocale = (tag: string | null | undefined): MailLocale =>
  tag && !tag.toLowerCase().startsWith('ar') ? 'en' : 'ar';
