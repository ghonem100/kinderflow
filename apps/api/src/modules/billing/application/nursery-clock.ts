/** What day it is at the nursery. Invoices are the nursery's, so not a branch's day. */
import { Injectable } from '@nestjs/common';

import type { TenantSettings } from '../../../generated/prisma/client.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { todayIn } from '../../../shared-kernel/time/calendar.ts';

@Injectable()
export class NurseryClock {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. Every tenant has settings, so a missing row is a fault. */
  settings(): Promise<TenantSettings> {
    return this.prisma.client.tenantSettings.findFirstOrThrow();
  }

  async today(): Promise<Date> {
    return todayIn((await this.settings()).timezone);
  }
}
