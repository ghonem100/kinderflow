/**
 * The people who may collect a child (KF-S2-CHILD-005; BR-01).
 *
 * What a parent adds or changes counts for nothing until a manager approves it. Nothing
 * here is cached, and every change is audited and told to the primary guardian.
 */
import { Injectable } from '@nestjs/common';
import type { DomainEventPayloads, GuardianRelationship } from '@kf/contracts';

import type {
  AuthorizedPickup,
  Child,
  Guardian,
  Prisma,
} from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import type { Bilingual } from '../../../shared-kernel/mail/mail-templates.ts';
import { mailLocale } from '../../../shared-kernel/mail/mailer.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { MediaFiles } from '../../media/index.ts';
import { pickupStatus, type PickupStatus } from '../domain/pickups.ts';
import { dayOf, IN_CARE } from '../domain/rules.ts';
import { mayApprovePickup, mayReadNationalId } from '../domain/views.ts';
import { ChildAccess, type ChildRow } from './child-access.ts';
import { ChildMedia } from './child-media.ts';
import { nationalIdColumns } from './national-id.ts';

export interface PickupFields {
  readonly full_name: string;
  readonly relationship: string;
  readonly phone: string;
  readonly national_id?: string | null;
  readonly identity_descriptor?: string | null;
  readonly photo_media_id?: string | null;
  readonly valid_until?: string | null;
}
export interface PickupChanges extends Partial<PickupFields> {
  readonly is_active?: boolean;
}

export interface PickupRow extends AuthorizedPickup {
  readonly photoThumbUrl: string | null;
  /** Only where it was asked for and allowed. */
  readonly nationalId?: string | null;
}

const WITH_CHILD = {
  child: { select: { id: true, nameAr: true, nameEn: true, branchId: true } },
} satisfies Prisma.AuthorizedPickupInclude;
export type ListedPickup = PickupRow &
  Prisma.AuthorizedPickupGetPayload<{ include: typeof WITH_CHILD }>;

/** The relationship on a pickup list is free text, so it is written like a person would. */
const RELATIONSHIPS: Readonly<Record<GuardianRelationship, Bilingual>> = {
  MOTHER: { ar: 'الأم', en: 'Mother' },
  FATHER: { ar: 'الأب', en: 'Father' },
  GRANDPARENT: { ar: 'الجد أو الجدة', en: 'Grandparent' },
  SIBLING: { ar: 'الأخ أو الأخت', en: 'Sibling' },
  RELATIVE: { ar: 'قريب', en: 'Relative' },
  LEGAL_GUARDIAN: { ar: 'الوصي القانوني', en: 'Legal guardian' },
  OTHER: { ar: 'ولي أمر', en: 'Guardian' },
};

const FIELD = 'authorized_pickups.national_id';
const WITH_STATUS: Readonly<Record<PickupStatus, Prisma.AuthorizedPickupWhereInput>> = {
  pending_approval: { approvedAt: null },
  active: { isActive: true },
  inactive: { isActive: false, approvedAt: { not: null } },
};

@Injectable()
export class PickupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly media: ChildMedia,
    private readonly files: MediaFiles,
    private readonly cipher: FieldCipher,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** Of the children in care whom the caller reaches. */
  list(
    tenantId: string,
    access: Access,
    status: PickupStatus | undefined,
    { after, take }: Keyset,
  ): Promise<ListedPickup[]> {
    return this.prisma.unitOfWork(tenantId, async () =>
      this.withPhotos(
        await this.prisma.client.authorizedPickup.findMany({
          where: {
            deletedAt: null,
            child: { AND: [this.children.scope(access), { status: { in: [...IN_CARE] } }] },
            ...(status && WITH_STATUS[status]),
            ...(after === null ? {} : { id: { gt: after } }),
          },
          include: WITH_CHILD,
          orderBy: { id: 'asc' },
          take,
        }),
      ),
    );
  }

  /** `identity`: with the national ids in full, to check a person's papers (FL-06). */
  listOf(
    tenantId: string,
    access: Access,
    childId: string,
    { identity }: { readonly identity: boolean },
  ): Promise<PickupRow[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, childId);
      if (identity && !mayReadNationalId(access.rolesAt(child)))
        throw new AppError('PERMISSION_DENIED');
      const rows = await this.withPhotos(
        await this.prisma.client.authorizedPickup.findMany({
          where: { childId, deletedAt: null },
          orderBy: [{ isActive: 'desc' }, { id: 'asc' }],
        }),
      );
      if (!identity) return rows;
      await this.audit.write({
        action: 'PICKUP-IDENTITY-READ',
        entityType: 'children',
        entityId: childId,
        branchId: child.branchId,
      });
      return rows.map((row) => ({
        ...row,
        nationalId:
          row.nationalIdCiphertext && this.cipher.decrypt(FIELD, row.nationalIdCiphertext),
      }));
    });
  }

  create(
    tenantId: string,
    access: Access,
    childId: string,
    fields: PickupFields,
  ): Promise<PickupRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const approved = mayApprovePickup(access.rolesAt(child));
      const row = await this.prisma.client.authorizedPickup.create({
        data: {
          tenantId,
          childId,
          fullName: fields.full_name,
          relationship: fields.relationship,
          phone: fields.phone,
          identityDescriptor: fields.identity_descriptor ?? null,
          submittedBy: access.userId,
          ...(await this.optional(childId, null, fields)),
          ...(approved ? { isActive: true, ...this.approval(access) } : {}),
        },
      });
      await this.changed('added', child, null, row);
      return this.withPhoto(row);
    });
  }

  /**
   * Inside a unit of work, with the child locked or new: a primary guardian is on the
   * list too (DISC-042). BR-01 holds for them as for everyone: a manager approves, and
   * does so at once when it is the manager who links them. `announce`: the guardians
   * hear of it, which at admission is no news.
   */
  async addGuardian(
    access: Access,
    child: Child,
    guardian: Guardian,
    relationship: GuardianRelationship,
    { announce }: { readonly announce: boolean },
  ): Promise<void> {
    if (await this.ofGuardian(child.id, guardian.id)) return;
    const { settings } = await this.prisma.client.organization.findFirstOrThrow({
      where: { id: child.tenantId },
      select: { settings: { select: { locale: true } } },
    });
    const row = await this.prisma.client.authorizedPickup.create({
      data: {
        tenantId: child.tenantId,
        childId: child.id,
        guardianId: guardian.id,
        fullName: guardian.fullName,
        relationship: RELATIONSHIPS[relationship][mailLocale(settings?.locale)],
        phone: guardian.phone,
        // Enough to compare with their papers. Nobody reads a guardian's id in full (FL-06).
        nationalIdLast4: guardian.nationalIdLast4,
        submittedBy: access.userId,
        ...(mayApprovePickup(access.rolesAt(child))
          ? { isActive: true, ...this.approval(access) }
          : {}),
      },
    });
    await this.changed('added', child, null, row, announce);
  }

  /** Inside a unit of work, with the child locked: no longer a primary guardian. */
  async removeGuardian(child: Child, guardianId: string): Promise<void> {
    const before = await this.ofGuardian(child.id, guardianId);
    if (!before) return;
    const row = await this.write(before, { isActive: false, deletedAt: new Date() });
    await this.changed('removed', child, before, row);
  }

  private ofGuardian(childId: string, guardianId: string): Promise<AuthorizedPickup | null> {
    return this.prisma.client.authorizedPickup.findFirst({
      where: { childId, guardianId, deletedAt: null },
    });
  }

  /** From a parent it also withdraws the approval: the manager saw other details. */
  update(
    tenantId: string,
    access: Access,
    childId: string,
    id: string,
    version: number,
    changes: PickupChanges,
  ): Promise<PickupRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { child, before } = await this.entry(access, childId, id);
      requireVersion(before, version);
      const manages = mayApprovePickup(access.rolesAt(child));
      if (changes.is_active !== undefined) {
        if (!manages) throw new AppError('SCOPE_DENIED');
        if (changes.is_active && before.approvedAt === null)
          throw new AppError('STATE_TRANSITION_INVALID', {
            detail: 'Approve this person first.',
          });
      }
      const data = {
        ...present({
          fullName: changes.full_name,
          relationship: changes.relationship,
          phone: changes.phone,
          identityDescriptor: changes.identity_descriptor,
          isActive: changes.is_active,
        }),
        ...(await this.optional(childId, before.photoMediaId, changes)),
      };
      if (Object.keys(data).length === 0) return this.withPhoto(before);
      const row = await this.write(before, {
        ...data,
        ...(manages
          ? {}
          : { isActive: false, approvedAt: null, approvedBy: null, submittedBy: access.userId }),
      });
      await this.changed('changed', child, before, row);
      return this.withPhoto(row);
    });
  }

  approve(
    tenantId: string,
    access: Access,
    childId: string,
    id: string,
    version: number,
  ): Promise<PickupRow> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { child, before } = await this.entry(access, childId, id);
      if (before.approvedAt !== null) return this.withPhoto(before);
      // So that nobody approves details that changed after they looked.
      requireVersion(before, version);
      const row = await this.write(before, { isActive: true, ...this.approval(access) });
      await this.changed('approved', child, before, row);
      return this.withPhoto(row);
    });
  }

  /** Also how a manager turns down an entry that waits. */
  remove(tenantId: string, access: Access, childId: string, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { child, before } = await this.entry(access, childId, id);
      const row = await this.write(before, { isActive: false, deletedAt: new Date() });
      await this.changed('removed', child, before, row);
    });
  }

  private readonly approval = (access: Access) => ({
    approvedAt: new Date(),
    approvedBy: access.userId,
  });

  /** The columns that may be left out, once the new photo is in place. */
  private async optional(childId: string, from: string | null, fields: Partial<PickupFields>) {
    const { photo_media_id: photoMediaId, valid_until: validUntil } = fields;
    if (photoMediaId !== undefined)
      await this.media.replacePhoto('pickup_photo', childId, { from, to: photoMediaId });
    return {
      ...(photoMediaId !== undefined && { photoMediaId }),
      ...(validUntil !== undefined && { validUntil: validUntil && dayOf(validUntil) }),
      ...nationalIdColumns(this.cipher, FIELD, fields.national_id),
    };
  }

  private async withPhotos<T extends AuthorizedPickup>(
    rows: readonly T[],
  ): Promise<(T & { photoThumbUrl: string | null })[]> {
    const thumbs = await this.files.thumbs(rows.map(({ photoMediaId }) => photoMediaId));
    return rows.map((row) => ({
      ...row,
      photoThumbUrl: (row.photoMediaId && thumbs.get(row.photoMediaId)) || null,
    }));
  }

  private async withPhoto(row: AuthorizedPickup): Promise<PickupRow> {
    const [seen] = await this.withPhotos([row]);
    return seen!;
  }

  /** The child is locked, so changes to its list happen one after another. */
  private async entry(
    access: Access,
    childId: string,
    id: string,
  ): Promise<{ child: ChildRow; before: AuthorizedPickup }> {
    const child = await this.children.hold(access, childId);
    const before = await this.prisma.client.authorizedPickup.findFirst({
      where: { id, childId, deletedAt: null },
    });
    if (!before) throw await this.tripwire.notFound('authorized_pickups', id);
    return { child, before };
  }

  private async write(
    { id, version }: AuthorizedPickup,
    data: Prisma.AuthorizedPickupUncheckedUpdateManyInput,
  ): Promise<AuthorizedPickup> {
    const { count } = await this.prisma.client.authorizedPickup.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return this.prisma.client.authorizedPickup.findFirstOrThrow({ where: { id } });
  }

  private async changed(
    change: DomainEventPayloads['PickupListChanged']['change'],
    child: Child,
    before: AuthorizedPickup | null,
    after: AuthorizedPickup,
    announce = true,
  ): Promise<void> {
    if (announce)
      await this.outbox.publish('PickupListChanged', {
        child_id: child.id,
        pickup_id: after.id,
        change,
      });
    await this.audit.write({
      action: 'SEC-SAFE-003',
      entityType: 'authorized_pickups',
      entityId: after.id,
      branchId: child.branchId,
      before: before && snapshot(before),
      after: snapshot(after),
      recordValues: ['child_id', 'status', 'version'],
    });
  }
}

/** The values of `status` and `version` are recorded; of the rest, that they changed. */
const snapshot = (row: AuthorizedPickup) => ({
  child_id: row.childId,
  status: row.deletedAt === null ? pickupStatus(row) : 'removed',
  version: row.version,
  fullName: row.fullName,
  relationship: row.relationship,
  phone: row.phone,
  nationalIdCiphertext: row.nationalIdCiphertext,
  identityDescriptor: row.identityDescriptor,
  photoMediaId: row.photoMediaId,
  validUntil: row.validUntil,
});
