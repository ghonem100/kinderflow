/**
 * The gate's question (BR-01; KF-S3-ATT-002): may this person collect this child? Every
 * path that checks a child out asks it here, and it is always read from the database.
 */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { refusalOf, type PickupRefusal } from '../domain/pickups.ts';
import { isInCare, todayIn } from '../domain/rules.ts';

export interface PickupDecision {
  /** Null: the person may collect the child. */
  readonly refusal: PickupRefusal | null;
  /** The person, if the nursery knows them, on whatever list they are. */
  readonly person: { readonly id: string; readonly fullName: string } | null;
}

@Injectable()
export class PickupAuthorization {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Inside a unit of work. Lock the child first (`ChildAccess.hold`): a change to its
   * list then comes before this question or after the check-out, never between.
   */
  async decide(
    childId: string,
    pickupId: string | null,
    at: Date = new Date(),
  ): Promise<PickupDecision> {
    const child = await this.prisma.client.child.findFirst({
      where: { id: childId },
      select: { id: true, status: true, deletedAt: true, branch: { select: { timezone: true } } },
    });
    if (!child) return { refusal: 'CHILD_NOT_IN_CARE', person: null };
    const entry =
      pickupId === null
        ? undefined
        : await this.prisma.client.authorizedPickup.findFirst({
            where: { id: pickupId },
            select: {
              id: true,
              childId: true,
              fullName: true,
              isActive: true,
              approvedAt: true,
              deletedAt: true,
              validUntil: true,
            },
          });
    return {
      refusal: refusalOf({
        child: { id: child.id, inCare: child.deletedAt === null && isInCare(child.status) },
        entry,
        today: todayIn(child.branch.timezone, at),
      }),
      person: entry ? { id: entry.id, fullName: entry.fullName } : null,
    };
  }
}
