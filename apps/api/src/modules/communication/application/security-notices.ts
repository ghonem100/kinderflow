/**
 * What the owners hear whatever they chose. Worker process only.
 *
 * Platform staff opened their nursery (BR-17; SEC-PLAT-001; KF-S7-PLAT-002 AC2): in the app and
 * by email. A full copy of its data was made (SEC-DATA-001; KF-S7-PLAT-005): in the app. Somebody exported data (RBAC §6; SEC-DATA-001; KF-S7-ANLY-005 AC1): in the app.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mailLocale, Mailer } from '../../../shared-kernel/mail/mailer.ts';
import { DomainEvents } from '../../../shared-kernel/outbox/domain-events.ts';
import { BranchLeads } from '../../iam/index.ts';
import { Notifier } from './notifier.ts';

@Injectable()
export class SecurityNotices {
  constructor(
    events: DomainEvents,
    prisma: PrismaService,
    leads: BranchLeads,
    notifier: Notifier,
    mailer: Mailer,
  ) {
    events.on('BreakGlassAccessed', async (event) => {
      const owners = await leads.owners();
      const notify = await notifier.tell(
        'SECURITY',
        event,
        owners.map(({ userId }) => userId),
      );
      const { reason, expiresAt, organization } =
        await prisma.client.breakGlassGrant.findFirstOrThrow({
          where: { id: event.data.grant_id },
          include: { organization: { include: { settings: true } } },
        });
      const { settings } = organization;
      return async () => {
        await notify();
        const queued = await Promise.all(
          owners.map(({ email, fullName, locale }) =>
            mailer.send({
              template: 'nursery-opened-to-staff',
              to: email,
              locale: mailLocale(locale ?? settings?.locale),
              params: {
                name: fullName,
                nursery: { ar: organization.nameAr, en: organization.nameEn },
                reason,
                at: expiresAt.toISOString(),
                timezone: settings?.timezone ?? 'UTC',
              },
            }),
          ),
        );
        // The event comes again. Better the same email twice than none.
        if (queued.includes(false)) throw new Error('a security notice could not be queued');
      };
    });
    events.on('TenantExportCompleted', async (event) => {
      const owners = await leads.owners();
      return notifier.tell(
        'SECURITY',
        event,
        owners.map(({ userId }) => userId),
      );
    });
    events.on('DataExported', async (event) => {
      const owners = (await leads.owners()).map(({ userId }) => userId);
      const tell = await notifier.tell('SECURITY', event, owners);
      const { requested_by: asker } = event.data;
      if (owners.includes(asker)) return tell;
      // Somebody else waits for the file.
      const tellAsker = await notifier.tell('REPORTS', event, [asker]);
      return async () => {
        await tell();
        await tellAsker();
      };
    });
  }
}
