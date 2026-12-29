/**
 * Who hears about attendance (KF-S3-ATT-009). Worker process only.
 *
 * A child came, left or was corrected: the guardians. A late pickup, a day that misses a
 * check-out: the branch manager. Somebody tried to collect a child without permission
 * (SEC-SAFE-001): the primary guardians and the branch manager, by email too, always.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mailLocale, Mailer } from '../../../shared-kernel/mail/mailer.ts';
import { DomainEvents, type DomainEvent } from '../../../shared-kernel/outbox/domain-events.ts';
import { ChildContactList, PickupNames } from '../../children/index.ts';
import { BranchLeads } from '../../iam/index.ts';
import { Notifier } from './notifier.ts';

type AboutChild = 'ChildCheckedIn' | 'ChildCheckedOut' | 'AttendanceAmended';

@Injectable()
export class AttendanceNotices {
  constructor(
    events: DomainEvents,
    private readonly prisma: PrismaService,
    private readonly contacts: ChildContactList,
    private readonly people: PickupNames,
    private readonly leads: BranchLeads,
    private readonly notifier: Notifier,
    private readonly mailer: Mailer,
  ) {
    events.on('ChildCheckedIn', (event) => this.tellGuardians(event));
    events.on('ChildCheckedOut', (event) => this.tellGuardians(event));
    events.on('AttendanceAmended', (event) => this.tellGuardians(event));
    events.on('LatePickupFlagged', (event) => this.tellLeads(event));
    events.on('AttendanceDayClosed', async (event) => {
      if (event.data.needs_review_count > 0) return this.tellLeads(event);
    });
    events.on('UnauthorizedPickupAttempted', (event) => this.alarm(event));
  }

  private async tellGuardians(event: DomainEvent<AboutChild>) {
    const { guardians } = await this.contacts.of(event.tenantId, event.data.child_id);
    const users = guardians.map(({ userId }) => userId);
    return this.notifier.tell('ATTENDANCE', event, users);
  }

  private async tellLeads(event: DomainEvent<'LatePickupFlagged' | 'AttendanceDayClosed'>) {
    const leads = await this.leads.of(event.data.branch_id);
    const users = leads.map(({ userId }) => userId);
    return this.notifier.tell('ATTENDANCE', event, users);
  }

  private async alarm(event: DomainEvent<'UnauthorizedPickupAttempted'>) {
    const { data, tenantId } = event;
    const { child, nursery, locale, guardians } = await this.contacts.of(tenantId, data.child_id);
    const primary = guardians.filter(({ isPrimary }) => isPrimary);
    const leads = await this.leads.of(data.branch_id);
    const notify = await this.notifier.tell(
      'SAFETY',
      event,
      [...primary, ...leads].map(({ userId }) => userId),
    );
    const { timezone } = await this.prisma.client.branch.findFirstOrThrow({
      where: { id: data.branch_id },
      select: { timezone: true },
    });
    const person =
      data.pickup_person_id === null
        ? null
        : await this.people.onListOf(data.child_id, data.pickup_person_id);
    const mails = new Map(
      [
        ...leads.map((it) => ({ ...it, isStaff: true })),
        ...primary.map((it) => ({ ...it, isStaff: false })),
      ].flatMap(({ email, fullName, isStaff, locale: own }) =>
        email === null
          ? []
          : [
              [
                `${isStaff} ${email}`,
                {
                  template: 'pickup-refused' as const,
                  to: email,
                  locale: mailLocale(own ?? locale),
                  params: {
                    name: fullName,
                    nursery,
                    child,
                    person,
                    at: data.occurred_at,
                    timezone,
                    blocked: data.blocked,
                    isStaff,
                  },
                },
              ] as const,
            ],
      ),
    );
    return async () => {
      await notify();
      const queued = await Promise.all([...mails.values()].map((mail) => this.mailer.send(mail)));
      // The event comes again. Better the same alarm twice than none.
      if (queued.includes(false)) throw new Error('a safety alert could not be queued');
    };
  }
}
