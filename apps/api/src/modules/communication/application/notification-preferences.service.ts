/** What a person is told and how, for that person only (KF-S5-NOTIF-002). */
import { Inject, Injectable } from '@nestjs/common';
import { NOTIFICATION_CATEGORY, NOTIFICATION_CHANNEL, type components } from '@kf/contracts';

import type { Principal } from '../../../shared-kernel/auth/principal.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { isLocked, isOn, type Choice } from '../domain/notification.ts';
import { channelsOf } from './channels.ts';

type Person = Pick<Principal, 'userId' | 'roles'>;
type Preferences = components['schemas']['NotificationPreferences'];

@Injectable()
export class NotificationPreferencesService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  get(tenantId: string, person: Person): Promise<Preferences> {
    return this.prisma.unitOfWork(tenantId, () => this.read(person));
  }

  /** The next notification asks for it, and so does one that is still waiting. */
  update(tenantId: string, person: Person, changes: readonly Choice[]): Promise<Preferences> {
    const { userId } = person;
    const refused = changes.findIndex(({ category, enabled }) => isLocked(category) && !enabled);
    if (refused >= 0)
      requireValid({
        pointer: `/preferences/${refused}`,
        code: 'locked',
        message: 'this one cannot be switched off',
      });
    return this.prisma.unitOfWork(tenantId, async () => {
      for (const { category, channel, enabled } of changes)
        await this.prisma.client.notificationPreference.upsert({
          where: {
            tenantId_userId_channel_category: { tenantId, userId, channel, category },
          },
          create: { tenantId, userId, channel, category, enabled },
          update: { enabled, version: { increment: 1 } },
        });
      return this.read(person);
    });
  }

  private async read({ userId, roles }: Person): Promise<Preferences> {
    const choices = await this.prisma.client.notificationPreference.findMany({
      where: { userId },
    });
    return {
      channels: channelsOf(this.config),
      push_public_key: this.config.push?.publicKey ?? null,
      preferences: NOTIFICATION_CATEGORY.filter(
        // Only the owners are told who was let into the nursery.
        (category) => category !== 'SECURITY' || roles.includes('OWNER'),
      ).flatMap((category) =>
        NOTIFICATION_CHANNEL.map((channel) => ({
          category,
          channel,
          enabled: isOn(category, channel, choices),
          is_locked: isLocked(category),
        })),
      ),
    };
  }
}
