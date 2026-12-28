/**
 * Which children a caller reaches (RBAC §2.3, FL-02; KF-S2-CHILD-010). Everything about
 * a child comes through here, so there is one place that decides it.
 *
 * Nothing is cached: a guardian who is unlinked sees nothing from the next request on.
 */
import { Inject, Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { MediaFiles } from '../../media/index.ts';
import { mayShowChild } from '../domain/photo-consent.ts';
import { daysBefore, IN_CARE, isInCare } from '../domain/rules.ts';

/** No account has it. */
const NOBODY = '00000000-0000-0000-0000-000000000000';

/** What every answer about a child needs beside the row itself. */
const shown = (access: Access) =>
  ({
    branch: { select: { nameAr: true, nameEn: true } },
    classroom: { select: { nameAr: true, nameEn: true } },
    medicalRecords: {
      where: { isAlert: true, deletedAt: null },
      select: { id: true, category: true, summary: true },
      orderBy: { id: 'asc' },
    },
    // Only the caller's own link.
    guardians: {
      where: { guardian: { userId: access.parentUserId ?? NOBODY, deletedAt: null } },
      select: { guardianId: true },
    },
    consents: { where: { granted: true }, select: { consentType: true } },
  }) satisfies Prisma.ChildInclude;

export type ChildRow = Prisma.ChildGetPayload<{ include: ReturnType<typeof shown> }> & {
  /** A link that expires. Null without a photo, or without the consent to show it. */
  readonly photoThumbUrl: string | null;
};

interface WithPhoto {
  readonly photoMediaId: string | null;
  readonly consents: readonly { readonly consentType: string }[];
}

/** Finds the pictures of a list at once. */
export async function photoThumbs(
  files: MediaFiles,
  rows: readonly WithPhoto[],
): Promise<(row: WithPhoto) => string | null> {
  const allowed = ({ consents }: WithPhoto) => {
    const has = (type: string) => consents.some(({ consentType }) => consentType === type);
    return mayShowChild({ internal: has('PHOTO_INTERNAL'), group: has('PHOTO_GROUP') });
  };
  const links = await files.thumbs(rows.map((row) => (allowed(row) ? row.photoMediaId : null)));
  return (row) => (allowed(row) && row.photoMediaId && links.get(row.photoMediaId)) || null;
}

/** The caller as this child's guardian, if they are one. */
export const ownGuardianId = (child: ChildRow): string | null =>
  child.guardians[0]?.guardianId ?? null;

@Injectable()
export class ChildAccess {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly tripwire: CrossTenantTripwire,
    private readonly files: MediaFiles,
  ) {}

  /** The children that the caller's staff roles reach. */
  staffScope(access: Access): Prisma.ChildWhereInput {
    if (access.tenant) return { deletedAt: null };
    return {
      deletedAt: null,
      OR: [
        { branchId: { in: [...access.branchIds] } },
        // A child who left is no longer in the classroom.
        { classroomId: { in: [...access.classroomIds] }, status: { in: [...IN_CARE] } },
      ],
    };
  }

  /** Those, and the caller's own children. */
  scope(access: Access): Prisma.ChildWhereInput {
    const staff = this.staffScope(access);
    if (access.parentUserId === null || access.tenant) return staff;
    const since = daysBefore(new Date(), this.config.children.parentWithdrawnDays);
    return {
      OR: [
        staff,
        {
          deletedAt: null,
          guardians: { some: { guardian: { userId: access.parentUserId, deletedAt: null } } },
          OR: [
            { status: { in: [...IN_CARE] } },
            ...(this.config.children.parentWithdrawnDays > 0
              ? [{ withdrawnOn: { gte: since } }]
              : []),
          ],
        },
      ],
    };
  }

  async findMany(
    access: Access,
    where: Prisma.ChildWhereInput,
    page: Pick<Prisma.ChildFindManyArgs, 'take'> = {},
  ): Promise<ChildRow[]> {
    const rows = await this.prisma.client.child.findMany({
      where: { AND: [this.scope(access), where] },
      include: shown(access),
      orderBy: { id: 'asc' },
      ...page,
    });
    const thumbs = await photoThumbs(this.files, rows);
    return rows.map((row) => ({ ...row, photoThumbUrl: thumbs(row) }));
  }

  /** Inside a unit of work. A child out of reach is answered like one that is missing. */
  async find(access: Access, id: string): Promise<ChildRow> {
    const [child] = await this.findMany(access, { id });
    if (child) return child;
    const exists = await this.prisma.client.child.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('children', id)
      : await this.tripwire.notFound('children', id);
  }

  /** For a change to anything about the child: one at a time, and only while in care. */
  async hold(access: Access, id: string): Promise<ChildRow> {
    const child = await this.lock(access, id);
    if (!isInCare(child.status)) throw new AppError('STATE_TRANSITION_INVALID');
    return child;
  }

  /** `hold`, for what may still change after the child left. */
  async lock(access: Access, id: string): Promise<ChildRow> {
    await this.find(access, id);
    const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
    await tx.$queryRaw`SELECT id FROM children WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
    return this.find(access, id);
  }

  /** For what a parent's permission does not cover although its code is the same. */
  requireStaff(access: Access, child: ChildRow): void {
    if (access.rolesAt(child).size === 0) throw new AppError('SCOPE_DENIED');
  }
}
