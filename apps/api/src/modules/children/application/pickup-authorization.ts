/**
 * The gate's question (BR-01), for the attendance module in Sprint 3: may this person
 * collect this child now? Always read from the database.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { mayCollect } from '../domain/pickups.ts';
import { IN_CARE } from '../domain/rules.ts';

@Injectable()
export class PickupAuthorization {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. An entry of another child is a no, like a missing one. */
  async allows(childId: string, pickupId: string): Promise<boolean> {
    const entry = await this.prisma.client.authorizedPickup.findFirst({
      where: { id: pickupId, childId, child: { deletedAt: null, status: { in: [...IN_CARE] } } },
      select: { isActive: true, approvedAt: true, deletedAt: true },
    });
    return entry !== null && mayCollect(entry);
  }
}
