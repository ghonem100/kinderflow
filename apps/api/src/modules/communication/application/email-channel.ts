/** Notifications by email. What it is about stays in the app: an email is read over shoulders. */
import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { renderMail } from '../../../shared-kernel/mail/mail-templates.ts';
import { MailTransport } from '../../../shared-kernel/mail/mail-transport.ts';
import { isLocked } from '../domain/notification.ts';
import type { Delivery, Outcome, OutsideChannel } from './channels.ts';

@Injectable()
export class EmailChannel implements OutsideChannel {
  readonly channel = 'EMAIL';
  readonly perSecond: number;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly transport: MailTransport,
  ) {
    this.perSecond = config.smtp.perSecond;
  }

  async send({ category, person, nursery, path }: Delivery): Promise<Outcome> {
    // The handler of such an event sends an email of its own, which says what happened.
    if (isLocked(category)) return 'UNREACHABLE';
    const mail = renderMail('notification', person.locale, {
      name: person.name,
      nursery,
      about: category,
      link: this.config.web.origin + path,
    });
    await this.transport.send(person.email, mail);
    return 'SENT';
  }
}
