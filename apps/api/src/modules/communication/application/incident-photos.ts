/**
 * Photos of an incident (KF-S5-COMM-006; BR-19): who may add one and who sees it.
 * Registered with the Media module, which knows nothing about incidents.
 */
import { Injectable } from '@nestjs/common';

import type { Incident, MediaAsset } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { ChildAccess, mayShowChild, PhotoConsent } from '../../children/index.ts';
import { MediaFiles, MediaOwners, type OwnedFile, type Sight } from '../../media/index.ts';
import { isWaiting } from '../domain/incident.ts';

const INCIDENT_PHOTO = 'incident';

export interface PhotoRef {
  readonly id: string;
  /** Null until the photo is READY. */
  readonly thumbUrl: string | null;
}

/** One that came after the approval is not what was approved, so nobody sees it. */
const wasApproved = (
  { attachedAt }: Pick<MediaAsset, 'attachedAt'>,
  { approvedAt }: Pick<Incident, 'approvedAt'>,
): boolean => attachedAt !== null && (approvedAt === null || attachedAt <= approvedAt);

@Injectable()
export class IncidentPhotos {
  constructor(
    owners: MediaOwners,
    private readonly prisma: PrismaService,
    private readonly files: MediaFiles,
    private readonly children: ChildAccess,
    private readonly consent: PhotoConsent,
    private readonly tripwire: CrossTenantTripwire,
  ) {
    owners.register(INCIDENT_PHOTO, {
      create: 'incident:create',
      read: 'incident:read',
      standalone: true,
      mayAdd: async (access, incidentId) => {
        const incident = await this.find(incidentId);
        if (!incident) throw await this.tripwire.notFound('incidents', incidentId);
        const child = await this.children.lock(access, incident.childId);
        this.children.requireStaff(access, child);
        const { status } = (await this.find(incidentId))!;
        if (!isWaiting(status)) throw new AppError('STATE_TRANSITION_INVALID');
        await this.consent.require([child.id], mayShowChild);
        return { branchId: incident.branchId };
      },
      sight: (access, file) => this.sight(access, file),
      removed: () => Promise.resolve(),
    });
  }

  /** Inside a unit of work. Only those that may be shown, whoever is looking. */
  async of(
    incidents: readonly Pick<Incident, 'id' | 'childId' | 'approvedAt'>[],
  ): Promise<(incidentId: string) => readonly PhotoRef[]> {
    const photos = await this.files.photosOf(
      INCIDENT_PHOTO,
      incidents.map(({ id }) => id),
    );
    if (photos.length === 0) return () => [];
    const answersOf = await this.consent.of(incidents.map(({ childId }) => childId));
    const byId = new Map(incidents.map((incident) => [incident.id, incident]));
    return (id) => {
      const incident = byId.get(id)!;
      if (!mayShowChild(answersOf(incident.childId))) return [];
      return photos
        .filter((photo) => photo.ownerId === id && wasApproved(photo, incident))
        .map((photo) => ({
          id: photo.id,
          thumbUrl: this.files.linksTo(photo)?.thumb?.url ?? null,
        }));
    };
  }

  private async sight(access: Access, { id, ownerId }: OwnedFile): Promise<Sight | null> {
    const incident = await this.find(ownerId);
    const photo = await this.prisma.client.mediaAsset.findFirst({ where: { id } });
    if (!incident || !photo || !wasApproved(photo, incident)) return null;
    const child = await this.children.find(access, incident.childId);
    if (access.rolesAt(child).size === 0 && incident.approvedAt === null) return null;
    const consented = mayShowChild((await this.consent.of([child.id]))(child.id));
    return { branchId: incident.branchId, childIds: [child.id], consented };
  }

  private find(id: string): Promise<Incident | null> {
    return this.prisma.client.incident.findFirst({ where: { id } });
  }
}
