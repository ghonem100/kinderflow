/** The one connection to the email provider. */
import { Inject, Injectable } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

import { APP_CONFIG, type AppConfig } from '../config/config.schema.ts';
import type { RenderedMail } from './mail-templates.ts';

@Injectable()
export class MailTransport {
  private readonly transport: Transporter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    const { host, port, secure, user, password } = config.smtp;
    this.transport = createTransport({
      host,
      port,
      secure,
      // Without TLS from the start, insist on STARTTLS wherever mail leaves the machine.
      requireTLS: !secure && config.isDeployed,
      connectionTimeout: 10_000,
      socketTimeout: 30_000,
      ...(user === undefined ? {} : { auth: { user, pass: password ?? '' } }),
    });
  }

  async send(to: string, mail: RenderedMail): Promise<void> {
    await this.transport.sendMail({ from: this.config.smtp.from, to, ...mail });
  }
}
