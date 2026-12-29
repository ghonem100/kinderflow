/**
 * Who hears about an incident (KF-S5-COMM-006, KF-S5-NOTIF-004). Worker process only.
 *
 * It was filed: the branch manager. It was approved: the guardians, and from then on it is
 * NOTIFIED. A guardian acknowledged it: the branch manager. A SERIOUS one goes out as
 * SAFETY, which nobody can switch off, and by email too.
 */
import { Injectable } from '@nestjs/common';
import type { IncidentSeverity, NotificationCategory } from '@kf/contracts';

import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mailLocale, Mailer } from '../../../shared-kernel/mail/mailer.ts';
import { DomainEvents, type DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList } from '../../children/index.ts';
import { BranchLeads } from '../../iam/index.ts';
import { Notifier } from './notifier.ts';

const categoryOf = (severity: IncidentSeverity): NotificationCategory =>
  severity === 'SERIOUS' ? 'SAFETY' : 'INCIDENTS';

interface Reader {
  readonly fullName: string;
  readonly email: string | null;
  readonly userId: string | null;
  readonly locale: string | null;
}

@Injectable()
export class IncidentNotices {
  constructor(
    events: DomainEvents,
    private readonly prisma: PrismaService,
    private readonly contacts: ChildContactList,
    private readonly leads: BranchLeads,
    private readonly notifier: Notifier,
    private readonly mailer: Mailer,
    private readonly audit: AuditWriter,
  ) {
    events.on('IncidentFiled', async (event) =>
      this.tell(event, await this.leads.of(event.data.branch_id), true),
    );
    events.on('IncidentApproved', async (event) => {
      const { guardians } = await this.contacts.of(event.tenantId, event.data.child_id);
      await this.notified(event);
      return this.tell(event, guardians, false);
    });
    events.on('IncidentAcknowledged', async (event) => {
      const leads = await this.leads.of(event.data.branch_id);
      return this.notifier.tell(
        'INCIDENTS',
        event,
        leads.map(({ userId }) => userId),
      );
    });
  }

  private async tell(
    event: DomainEvent<'IncidentFiled' | 'IncidentApproved'>,
    readers: readonly Reader[],
    isStaff: boolean,
  ) {
    const { data, tenantId } = event;
    const notify = await this.notifier.tell(
      categoryOf(data.severity),
      event,
      readers.map(({ userId }) => userId),
    );
    if (data.severity !== 'SERIOUS') return notify;
    const { child, nursery, locale } = await this.contacts.of(tenantId, data.child_id);
    const { occurredAt, branch } = await this.prisma.client.incident.findFirstOrThrow({
      where: { id: data.incident_id },
      select: { occurredAt: true, branch: { select: { timezone: true } } },
    });
    const mails = readers.flatMap(({ email, fullName, locale: own }) =>
      email === null
        ? []
        : [
            {
              template: 'serious-incident' as const,
              to: email,
              locale: mailLocale(own ?? locale),
              params: {
                name: fullName,
                nursery,
                child,
                at: occurredAt.toISOString(),
                timezone: branch.timezone,
                isStaff,
              },
            },
          ],
    );
    return async () => {
      await notify();
      const queued = await Promise.all(mails.map((mail) => this.mailer.send(mail)));
      // The event comes again. Better the same alarm twice than none.
      if (queued.includes(false)) throw new Error('a safety alert could not be queued');
    };
  }

  /** Not a new version: nobody who reads the incident meanwhile has to read it again. */
  private async notified({ data }: DomainEvent<'IncidentApproved'>): Promise<void> {
    const id = data.incident_id;
    const db = this.prisma.client;
    const { count } = await db.incident.updateMany({
      where: { id, notifiedAt: null },
      data: { notifiedAt: new Date() },
    });
    if (count === 0) return;
    // A guardian may have acknowledged it already, or a manager closed it.
    await db.incident.updateMany({
      where: { id, status: 'APPROVED' },
      data: { status: 'NOTIFIED' },
    });
    const { status } = await db.incident.findFirstOrThrow({
      where: { id },
      select: { status: true },
    });
    await this.audit.write({
      action: 'SEC-SAFE-002',
      entityType: 'incidents',
      entityId: id,
      branchId: data.branch_id,
      after: { status, notified: true },
      recordValues: ['status', 'notified'],
    });
  }
}
