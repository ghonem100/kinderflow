/**
 * The files that belong to children (KF-S2-MEDIA-004): who may add one, who sees it, and
 * what happens to the record when it is deleted. Registered with the Media module, which
 * knows nothing about children.
 */
import { Injectable } from '@nestjs/common';
import type { MediaOwnerType } from '@kf/contracts';

import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { MediaFiles, MediaOwners, type MediaOwnerPolicy } from '../../media/index.ts';
import { Places } from '../../tenancy/index.ts';
import { mayShowChild, mayShowClassroom, type PhotoAnswers } from '../domain/photo-consent.ts';
import { IN_CARE } from '../domain/rules.ts';
import { ChildAccess } from './child-access.ts';

const NO_ANSWER: PhotoAnswers = { internal: false, group: false };

@Injectable()
export class ChildMedia {
  constructor(
    owners: MediaOwners,
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly places: Places,
    private readonly files: MediaFiles,
    private readonly tripwire: CrossTenantTripwire,
  ) {
    const register = (type: MediaOwnerType, policy: MediaOwnerPolicy): void =>
      owners.register(type, policy);
    register('child_photo', this.childPhoto());
    register('pickup_photo', this.pickupPhoto());
    register('child_document', this.document());
    register('classroom_photo', this.classroomPhoto());
  }

  /**
   * Before a child or a pickup person points to a photo. The one it replaces is
   * discarded. Null takes the photo away.
   */
  async replacePhoto(
    type: 'child_photo' | 'pickup_photo',
    childId: string,
    { from, to }: { readonly from: string | null; readonly to: string | null },
  ): Promise<void> {
    if (from === to) return;
    if (to !== null) {
      const result = await this.files.attach(to, { type, id: childId });
      if (result !== 'attached')
        requireValid({
          pointer: '/photo_media_id',
          code: result,
          message: {
            unknown: 'there is no such uploaded photo of this child',
            waiting: 'confirm the upload first',
            taken: 'this photo is in use',
            rejected: 'the photo did not pass the check',
          }[result],
        });
    }
    if (from !== null) await this.files.discard(from);
  }

  private childPhoto(): MediaOwnerPolicy {
    return {
      create: 'child:update',
      read: 'child:read',
      mayAdd: async (access, childId) => {
        const child = await this.children.hold(access, childId);
        await this.requireConsent([childId], mayShowChild);
        return child;
      },
      sight: async (access, { ownerId }) => {
        const { branchId } = await this.children.find(access, ownerId);
        const [answers] = await this.answers([ownerId]);
        return { branchId, childIds: [ownerId], consented: mayShowChild(answers!) };
      },
      removed: async (photoMediaId) => {
        await this.prisma.client.child.updateMany({
          where: { photoMediaId },
          data: { photoMediaId: null, version: { increment: 1 } },
        });
      },
    };
  }

  /** An adult's photo, which the consents of the family do not cover. */
  private pickupPhoto(): MediaOwnerPolicy {
    return {
      create: 'pickup:create',
      read: 'pickup:read',
      mayAdd: (access, childId) => this.children.hold(access, childId),
      sight: async (access, { ownerId }) => {
        const { branchId } = await this.children.find(access, ownerId);
        return { branchId, childIds: [ownerId], consented: true };
      },
      removed: async (photoMediaId) => {
        await this.prisma.client.authorizedPickup.updateMany({
          where: { photoMediaId },
          data: { photoMediaId: null, version: { increment: 1 } },
        });
      },
    };
  }

  private document(): MediaOwnerPolicy {
    return {
      create: 'document:create',
      read: 'document:read',
      pdf: true,
      mayAdd: (access, childId) => this.children.hold(access, childId),
      sight: async (access, { ownerId }) => {
        const { branchId } = await this.children.find(access, ownerId);
        return { branchId, childIds: [ownerId], consented: true };
      },
      removed: async (mediaAssetId) => {
        await this.prisma.client.childDocument.updateMany({
          where: { mediaAssetId, deletedAt: null },
          data: { deletedAt: new Date() },
        });
      },
    };
  }

  private classroomPhoto(): MediaOwnerPolicy {
    return {
      create: 'media:create',
      read: 'media:read',
      depictsChildren: true,
      standalone: true,
      mayAdd: async (access, classroomId, childIds) => {
        const place = await this.places.classroom(classroomId);
        if (!place) throw await this.tripwire.notFound('classrooms', classroomId);
        if (!access.coversClassroom({ id: classroomId, branchId: place.branchId }))
          throw await this.tripwire.outOfScope('classrooms', classroomId);
        if (place.archived) throw new AppError('STATE_TRANSITION_INVALID');
        const known = await this.within(access, childIds, place.branchId);
        const unknown = childIds.findIndex((id) => !known.includes(id));
        if (unknown >= 0)
          requireValid({
            pointer: `/child_ids/${unknown}`,
            code: 'unknown',
            message: 'there is no such child here',
          });
        await this.requireConsent(childIds, (_, all) => mayShowClassroom(all, false));
        return place;
      },
      sight: async (access, { ownerId, childIds }) => {
        const place = await this.places.classroom(ownerId);
        if (!place) return null;
        const staff = access.coversClassroom({ id: ownerId, branchId: place.branchId });
        const known = await this.within(access, childIds);
        // A family sees it when their child is in it.
        if (!staff && known.length === 0) return null;
        const consented = mayShowClassroom(await this.answers(childIds), !staff);
        return { branchId: place.branchId, childIds: known, consented };
      },
      removed: () => Promise.resolve(),
    };
  }

  /** Those of the children whom the caller reaches; for a new photo, only children in care. */
  private async within(
    access: Access,
    childIds: readonly string[],
    branchId?: string,
  ): Promise<string[]> {
    const rows = await this.prisma.client.child.findMany({
      where: {
        AND: [
          this.children.scope(access),
          { id: { in: [...childIds] } },
          ...(branchId === undefined ? [] : [{ branchId, status: { in: [...IN_CARE] } }]),
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map(({ id }) => id);
  }

  private async requireConsent(
    childIds: readonly string[],
    rule: (first: PhotoAnswers, all: readonly PhotoAnswers[]) => boolean,
  ): Promise<void> {
    const answers = await this.answers(childIds);
    if (!rule(answers[0] ?? NO_ANSWER, answers)) throw new AppError('CONSENT_REQUIRED');
  }

  /** One for each child, in the same order. */
  private async answers(childIds: readonly string[]): Promise<PhotoAnswers[]> {
    const granted = await this.prisma.client.consent.findMany({
      where: { childId: { in: [...childIds] }, granted: true },
      select: { childId: true, consentType: true },
    });
    const has = (id: string, type: string) =>
      granted.some(({ childId, consentType }) => childId === id && consentType === type);
    return childIds.map((id) => ({
      internal: has(id, 'PHOTO_INTERNAL'),
      group: has(id, 'PHOTO_GROUP'),
    }));
  }
}
