/**
 * What a guardian owes and has (KF-S6-PAY-003, -005). Worked out when it is asked for, and
 * kept nowhere.
 */
import { Injectable } from '@nestjs/common';
import { Money } from '@kf/shared';

import type { Guardian, TenantSettings } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { daysSince } from '../domain/aging.ts';
import { CURRENCY } from '../domain/terms.ts';
import { GuardianSight } from './guardian-sight.ts';
import { Ledger, type OpenInvoiceRow } from './ledger.ts';
import { NurseryClock } from './nursery-clock.ts';

export interface Balance {
  readonly guardian: Guardian;
  readonly owed: Money;
  readonly overdue: Money;
  readonly credit: Money;
  readonly openInvoices: readonly OpenInvoiceRow[];
  readonly settings: TenantSettings;
}

@Injectable()
export class BalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guardians: GuardianSight,
    private readonly ledger: Ledger,
    private readonly clock: NurseryClock,
  ) {}

  of(tenantId: string, access: Access, guardianId: string): Promise<Balance> {
    return this.prisma.unitOfWork(tenantId, async () =>
      this.read(await this.guardians.find(access, guardianId)),
    );
  }

  /** For a parent. An account that is no guardian owes nothing here. */
  mine(tenantId: string, userId: string): Promise<Balance> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const guardian = await this.prisma.client.guardian.findFirst({
        where: { userId, deletedAt: null },
      });
      if (!guardian) throw new AppError('RESOURCE_NOT_FOUND');
      return this.read(guardian);
    });
  }

  /** Inside a unit of work. */
  async read(guardian: Guardian): Promise<Balance> {
    const openInvoices = await this.ledger.openInvoices(guardian.id);
    const sources = await this.ledger.credit(guardian.id);
    const settings = await this.clock.settings();
    const today = todayIn(settings.timezone);
    const sum = (rows: readonly OpenInvoiceRow[]) =>
      Money.sum(
        rows.map(({ balanceMinor }) => Money.of(balanceMinor, CURRENCY)),
        CURRENCY,
      );
    return {
      guardian,
      owed: sum(openInvoices),
      overdue: sum(openInvoices.filter(({ dueDate }) => daysSince(dueDate!, today) > 0)),
      credit: Money.sum(
        sources.map(({ left }) => left),
        CURRENCY,
      ),
      openInvoices,
      settings,
    };
  }
}
