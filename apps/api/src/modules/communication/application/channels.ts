/**
 * The ways out of the app (KF-S5-NOTIF-001). A new provider is one class more, in
 * `NotificationChannels`. SMS and WhatsApp have none, because there is no account with a
 * provider yet.
 */
import { Inject, Injectable } from '@nestjs/common';
import type { NotificationCategory, NotificationChannel } from '@kf/contracts';

import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import type { Bilingual, MailLocale } from '../../../shared-kernel/mail/mail-templates.ts';
import { EmailChannel } from './email-channel.ts';
import { PushChannel } from './push-channel.ts';

export interface Delivery {
  readonly tenantId: string;
  readonly type: string;
  readonly category: NotificationCategory;
  readonly person: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly locale: MailLocale;
  };
  readonly nursery: Bilingual;
  /** Inside the app. */
  readonly path: string;
}

/** `UNREACHABLE`: another attempt changes nothing. */
export type Outcome = 'SENT' | 'UNREACHABLE';

export interface OutsideChannel {
  readonly channel: NotificationChannel;
  /** What the provider allows. */
  readonly perSecond: number;
  /** Outside of a transaction. It throws when another attempt may succeed. */
  send(delivery: Delivery): Promise<Outcome>;
}

/** The channels that work in this installation. */
export const channelsOf = ({ push }: AppConfig): NotificationChannel[] => [
  'IN_APP',
  ...(push === null ? [] : ['PUSH' as const]),
  'EMAIL',
];

@Injectable()
export class NotificationChannels {
  /** Those that work. */
  readonly all: readonly OutsideChannel[];

  constructor(@Inject(APP_CONFIG) config: AppConfig, email: EmailChannel, push: PushChannel) {
    const works = channelsOf(config);
    this.all = [push, email].filter(({ channel }) => works.includes(channel));
  }
}
