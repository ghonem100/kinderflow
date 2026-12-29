/** Guardians and their links to children (KF-S2-CHILD-004; BR-04). */
import { Injectable } from '@nestjs/common';
import type { GuardianRelationship } from '@kf/contracts';

import type { Child, Guardian, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access, Location } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { FieldCipher } from '../../../shared-kernel/crypto/field-cipher.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  present,
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { ParentAccounts } from '../../iam/index.ts';
import { checkLink } from '../domain/rules.ts';
import { ChildAccess, type ChildRow } from './child-access.ts';
import { inOrder, pageOf, ranked, searchKey } from './name-search.ts';
import { nationalIdColumns } from './national-id.ts';
import { PickupService } from './pickup.service.ts';

export interface GuardianProfile {
  readonly full_name: string;
  readonly phone: string;
  readonly email?: string | null;
  readonly national_id?: string | null;
}

export interface GuardianLink {
  /** Of the guardian that `profile` makes, when they must not be registered twice. */
  readonly new_id?: string;
  readonly guardian_id?: string;
  readonly profile?: GuardianProfile;
  readonly relationship: GuardianRelationship;
  readonly is_primary: boolean;
}

const WITH_ACCOUNT = { user: { select: { status: true } } } satisfies Prisma.GuardianInclude;
const WITH_PLACES = {
  ...WITH_ACCOUNT,
  children: { select: { child: { select: { branchId: true, classroomId: true } } } },
} satisfies Prisma.GuardianInclude;
const LINKED = { guardian: { include: WITH_ACCOUNT } } satisfies Prisma.ChildGuardianInclude;

export type GuardianRow = Prisma.GuardianGetPayload<{ include: typeof WITH_ACCOUNT }>;
export type LinkRow = Prisma.ChildGuardianGetPayload<{ include: typeof LINKED }>;

/** A record, and the staff roles through which the caller sees it. */
export interface Seen<T> {
  readonly row: T;
  readonly roles: ReadonlySet<string>;
}

export interface FoundGuardian extends Seen<GuardianRow> {
  readonly id: string;
  readonly children: readonly {
    readonly id: string;
    readonly nameAr: string;
    readonly nameEn: string;
  }[];
}

/** The caller's staff roles at the places of a guardian's children. */
function rolesOver(access: Access, places: readonly Location[]): ReadonlySet<string> {
  // Where there is no child, only a role for the whole nursery counts.
  const all = [{ branchId: '' }, ...places];
  return new Set(all.flatMap((place) => [...access.rolesAt(place)]));
}

const FIELD = 'guardians.national_id';

@Injectable()
export class GuardianService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly accounts: ParentAccounts,
    private readonly pickups: PickupService,
    private readonly cipher: FieldCipher,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /** Primary guardians first. A parent sees only themself. */
  listOf(tenantId: string, access: Access, childId: string): Promise<Seen<LinkRow>[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, childId);
      const roles = access.rolesAt(child);
      const rows = await this.prisma.client.childGuardian.findMany({
        where: {
          childId,
          ...(roles.size > 0 ? {} : { guardian: { userId: access.parentUserId } }),
        },
        include: LINKED,
        orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
      });
      return rows.map((row) => ({ row, roles }));
    });
  }

  /** To find someone who is registered already, such as the parent of a sibling. */
  list(
    tenantId: string,
    access: Access,
    q: string | undefined,
    { after, take }: Keyset,
  ): Promise<FoundGuardian[]> {
    const scope = this.scope(access);
    return this.prisma.unitOfWork(tenantId, async () => {
      if (q === undefined)
        return this.found(
          access,
          await this.prisma.client.guardian.findMany({
            where: { AND: [scope, after === null ? {} : { id: { gt: after } }] },
            include: this.withChildren(access),
            orderBy: { id: 'asc' },
            take,
          }),
        );
      const key = await searchKey(q);
      const digits = key.replace(/[^0-9]/g, '');
      const matches = await this.prisma.client.guardian.findMany({
        where: {
          AND: [
            scope,
            {
              OR: [
                { searchName: { contains: key } },
                ...(digits.length >= 2 ? [{ phone: { contains: digits } }] : []),
              ],
            },
          ],
        },
        select: { id: true, searchName: true },
      });
      const page = pageOf(
        ranked(
          key,
          matches.map(({ id, searchName }) => ({ id, names: [searchName] })),
        ),
        { after, take },
      );
      const rows = await this.prisma.client.guardian.findMany({
        where: { id: { in: page } },
        include: this.withChildren(access),
      });
      return this.found(access, inOrder(page, rows));
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<Seen<GuardianRow>> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  add(
    tenantId: string,
    access: Access,
    childId: string,
    link: GuardianLink,
  ): Promise<Seen<LinkRow>> {
    requireValid(checkLink(link));
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.hold(access, childId);
      const row = await this.link(access, child, link);
      await this.audited(child, null, row);
      return { row, roles: access.rolesAt(child) };
    });
  }

  /**
   * Inside a unit of work, for a child that the caller may change. The caller audits the
   * link. `pointer`: where it is in the form of an admission.
   */
  async link(access: Access, child: Child, link: GuardianLink, pointer = ''): Promise<LinkRow> {
    const guardianId = link.profile
      ? (await this.create(child.tenantId, link.profile, link.new_id)).id
      : (await this.registered(access, link.guardian_id!, pointer)).id;
    const linked = await this.prisma.client.childGuardian.count({
      where: { childId: child.id, guardianId },
    });
    if (linked > 0) throw new AppError('DUPLICATE_RESOURCE');
    const row = await this.prisma.client.childGuardian.create({
      data: {
        tenantId: child.tenantId,
        childId: child.id,
        guardianId,
        relationship: link.relationship,
        isPrimary: link.is_primary,
      },
      include: LINKED,
    });
    await this.outbox.publish('GuardianLinked', {
      child_id: child.id,
      guardian_id: guardianId,
      is_primary: row.isPrimary,
    });
    if (row.isPrimary)
      await this.pickups.addGuardian(access, child, row.guardian, row.relationship, {
        announce: pointer === '',
      });
    return row;
  }

  changeLink(
    tenantId: string,
    access: Access,
    childId: string,
    guardianId: string,
    changes: Partial<Pick<GuardianLink, 'relationship' | 'is_primary'>>,
  ): Promise<Seen<LinkRow>> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { child, before } = await this.linkOf(access, childId, guardianId);
      if (before.isPrimary && changes.is_primary === false) await this.requireOther(before);
      const data = present({
        relationship: changes.relationship,
        isPrimary: changes.is_primary,
      });
      const row = await this.prisma.client.childGuardian.update({
        where: { id: before.id },
        data,
        include: LINKED,
      });
      if (row.isPrimary && !before.isPrimary)
        await this.pickups.addGuardian(access, child, row.guardian, row.relationship, {
          announce: true,
        });
      if (before.isPrimary && !row.isPrimary) await this.pickups.removeGuardian(child, guardianId);
      await this.audited(child, before, row);
      return { row, roles: access.rolesAt(child) };
    });
  }

  /** The guardian stays registered, and may still have other children here. */
  unlink(tenantId: string, access: Access, childId: string, guardianId: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { child, before } = await this.linkOf(access, childId, guardianId);
      if (before.isPrimary) await this.requireOther(before);
      await this.prisma.client.childGuardian.deleteMany({ where: { id: before.id } });
      await this.pickups.removeGuardian(child, guardianId);
      await this.audited(child, before, null);
    });
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    changes: Partial<GuardianProfile>,
  ): Promise<Seen<GuardianRow>> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { row: before, roles } = await this.find(access, id);
      requireVersion(before, version);
      const data = {
        ...present({
          fullName: changes.full_name,
          phone: changes.phone,
          email: changes.email,
        }),
        ...nationalIdColumns(this.cipher, FIELD, changes.national_id),
      };
      if (Object.keys(data).length === 0) return { row: before, roles };
      const { count } = await this.prisma.client.guardian.updateMany({
        where: { id, version },
        data: { ...data, version: { increment: 1 } },
      });
      requireWritten(count);
      const row = await this.prisma.client.guardian.findFirstOrThrow({
        where: { id },
        include: WITH_ACCOUNT,
      });
      await this.audit.write({
        action: 'SEC-DATA-003',
        entityType: 'guardians',
        entityId: id,
        before: columnsOf(before),
        after: columnsOf(row),
        recordValues: ['version'],
      });
      return { row, roles };
    });
  }

  /** Emails the guardian a link to the parent app. */
  async invite(tenantId: string, access: Access, id: string): Promise<Seen<GuardianRow>> {
    const { send, ...seen } = await this.prisma.unitOfWork(tenantId, async () => {
      const { row: guardian, roles } = await this.find(access, id);
      if (roles.size === 0) throw new AppError('SCOPE_DENIED');
      if (!guardian.email)
        requireValid({
          pointer: '/email',
          code: 'emailMissing',
          message: 'the guardian has no email address',
        });
      const { userId, send: sendLink } = await this.accounts.invite({
        userId: guardian.userId,
        email: guardian.email!,
        fullName: guardian.fullName,
      });
      const row = await this.prisma.client.guardian.update({
        where: { id },
        data: { userId, version: { increment: guardian.userId === null ? 1 : 0 } },
        include: WITH_ACCOUNT,
      });
      await this.audit.write({ action: 'GUARDIAN-INVITED', entityType: 'guardians', entityId: id });
      return { row, roles, send: sendLink };
    });
    void send();
    return seen;
  }

  /**
   * Staff reach the guardians of the children they reach; a parent, only themself. An
   * owner also reaches one who has no child here any more.
   */
  private scope(access: Access): Prisma.GuardianWhereInput {
    return {
      deletedAt: null,
      OR: [
        ...(access.tenant ? [{}] : []),
        { children: { some: { child: this.children.staffScope(access) } } },
        ...(access.parentUserId === null ? [] : [{ userId: access.parentUserId }]),
      ],
    };
  }

  /** Only the children whom the caller may see. */
  private withChildren(access: Access) {
    return {
      ...WITH_ACCOUNT,
      children: {
        where: { child: this.children.scope(access) },
        select: {
          child: {
            select: {
              id: true,
              nameAr: true,
              nameEn: true,
              branchId: true,
              classroomId: true,
            },
          },
        },
        orderBy: { id: 'asc' },
      },
    } satisfies Prisma.GuardianInclude;
  }

  private found(
    access: Access,
    rows: Prisma.GuardianGetPayload<{ include: ReturnType<GuardianService['withChildren']> }>[],
  ): FoundGuardian[] {
    return rows.map(({ children, ...row }) => {
      const mine = children.map(({ child }) => child);
      return { id: row.id, row, children: mine, roles: rolesOver(access, mine) };
    });
  }

  private async find(access: Access, id: string): Promise<Seen<GuardianRow>> {
    const found = await this.prisma.client.guardian.findFirst({
      where: { AND: [{ id }, this.scope(access)] },
      include: WITH_PLACES,
    });
    if (!found) {
      const exists = await this.prisma.client.guardian.count({ where: { id } });
      throw exists > 0
        ? await this.tripwire.outOfScope('guardians', id)
        : await this.tripwire.notFound('guardians', id);
    }
    const { children, ...row } = found;
    return {
      row,
      roles: rolesOver(
        access,
        children.map(({ child }) => child),
      ),
    };
  }

  /** A guardian named in a form. One out of reach is a wrong field, not a missing page. */
  private async registered(access: Access, id: string, pointer: string): Promise<Guardian> {
    return this.find(access, id).then(
      ({ row }) => row,
      (error: unknown) => {
        if (!(error instanceof AppError) || error.code !== 'RESOURCE_NOT_FOUND') throw error;
        throw new AppError('VALIDATION_FAILED', {
          errors: [
            {
              pointer: `${pointer}/guardian_id`,
              code: 'unknown',
              message: 'there is no such guardian',
            },
          ],
        });
      },
    );
  }

  private create(tenantId: string, profile: GuardianProfile, id?: string): Promise<Guardian> {
    return this.prisma.client.guardian.create({
      data: {
        ...present({ id }),
        tenantId,
        fullName: profile.full_name,
        phone: profile.phone,
        email: profile.email ?? null,
        ...nationalIdColumns(this.cipher, FIELD, profile.national_id),
      },
    });
  }

  private async linkOf(
    access: Access,
    childId: string,
    guardianId: string,
  ): Promise<{ child: ChildRow; before: LinkRow }> {
    const child = await this.children.hold(access, childId);
    this.children.requireStaff(access, child);
    const before = await this.prisma.client.childGuardian.findFirst({
      where: { childId, guardianId },
      include: LINKED,
    });
    if (!before) throw await this.tripwire.notFound('guardians', guardianId);
    return { child, before };
  }

  /** The child is locked, so two people cannot each remove one of the last two. */
  private async requireOther(link: LinkRow): Promise<void> {
    const others = await this.prisma.client.childGuardian.count({
      where: { childId: link.childId, isPrimary: true, id: { not: link.id } },
    });
    if (others === 0) throw new AppError('LAST_PRIMARY_GUARDIAN');
  }

  private audited(child: Child, before: LinkRow | null, after: LinkRow | null): Promise<void> {
    const snapshot = (row: LinkRow | null) =>
      row && {
        guardian_id: row.guardianId,
        relationship: row.relationship,
        is_primary: row.isPrimary,
      };
    return this.audit.write({
      action: 'SEC-DATA-003',
      entityType: 'child_guardians',
      entityId: child.id,
      branchId: child.branchId,
      before: snapshot(before),
      after: snapshot(after),
      recordValues: ['guardian_id', 'relationship', 'is_primary'],
    });
  }
}

const columnsOf = (row: GuardianRow) => ({
  fullName: row.fullName,
  phone: row.phone,
  email: row.email,
  nationalIdCiphertext: row.nationalIdCiphertext,
  version: row.version,
});
