/** The names of people on the pickup list of a child. For the worker. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

@Injectable()
export class PickupNames {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inside a unit of work. Null for somebody of another child's list: that family's
   * people are none of this one's business.
   */
  async onListOf(childId: string, pickupId: string): Promise<string | null> {
    const row = await this.prisma.client.authorizedPickup.findFirst({
      where: { id: pickupId, childId },
      select: { fullName: true },
    });
    return row && row.fullName;
  }
}
