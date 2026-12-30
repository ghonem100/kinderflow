/**
 * Photos of an activity (KF-S4-ACT-008): who may add one and who sees it. Registered with
 * the Media module, which knows nothing about activities.
 */
import { Injectable } from '@nestjs/common';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { ChildAccess, mayShowChild, PhotoConsent } from '../../children/index.ts';
import { MediaOwners, type OwnedFile, type Sight } from '../../media/index.ts';
import { ActivitiesService } from './activities.service.ts';
import { ACTIVITY_PHOTO, wasApproved } from './day-media.ts';

@Injectable()
export class ActivityMedia {
  constructor(
    owners: MediaOwners,
    private readonly prisma: PrismaService,
    private readonly activities: ActivitiesService,
    private readonly children: ChildAccess,
    private readonly consent: PhotoConsent,
  ) {
    owners.register(ACTIVITY_PHOTO, {
      create: 'media:create',
      read: 'media:read',
      standalone: true,
      mayAdd: async (access, entryId) => {
        const { childId, branchId } = await this.activities.own(access, entryId);
        await this.consent.require([childId], mayShowChild);
        return { branchId };
      },
      sight: (access, file) => this.sight(access, file),
      // Its author, until the approval (DISC-053).
      mayRemoveOwn: async (access, entryId) => {
        await this.activities.own(access, entryId);
      },
      // For a manager also after the approval: taking a photo away harms no one.
      removed: () => Promise.resolve(),
    });
  }

  /** A family sees it with the published report, like the activity (DISC-044). */
  private async sight(access: Access, { id, ownerId }: OwnedFile): Promise<Sight | null> {
    const entry = await this.prisma.client.activityEntry.findFirst({
      where: { id: ownerId, deletedAt: null },
    });
    if (!entry) return null;
    const { childId, date } = entry;
    const child = await this.children.find(access, childId);
    if (access.rolesAt(child).size === 0) {
      const [report, photo] = [
        await this.prisma.client.dailyReport.findFirst({
          where: { childId, date, status: 'PUBLISHED' },
        }),
        await this.prisma.client.mediaAsset.findFirst({ where: { id } }),
      ];
      if (!report || !photo || !wasApproved(photo, report)) return null;
    }
    const consented = mayShowChild((await this.consent.of([childId]))(childId));
    return { branchId: entry.branchId, childIds: [childId], consented };
  }
}
