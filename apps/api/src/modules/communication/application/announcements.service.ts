/**
 * Announcements to families (KF-S5-COMM-005). Everyone writes a draft, and publishing one is
 * the approval of an owner or a branch manager. What was published never changes: a
 * correction is another one that follows it.
 */
import { Injectable } from '@nestjs/common';

import type { Announcement, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import {
  requireValid,
  requireVersion,
  requireWritten,
} from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { ChildAccess } from '../../children/index.ts';

interface Text {
  readonly title: string;
  readonly body: string;
}
export interface Content {
  readonly ar: Text | null;
  readonly en: Text | null;
}
export interface Audience {
  readonly branch_id: string | null;
  readonly classroom_id: string | null;
}
export interface AnnouncementDraft {
  readonly content: Content;
  readonly audience: Audience;
  readonly follows_id?: string | null;
}
export type AnnouncementStatus = 'DRAFT' | 'PUBLISHED';

const AUTHOR = { author: { select: { id: true, fullName: true } } } as const;
type Row = Prisma.AnnouncementGetPayload<{ include: typeof AUTHOR }>;
export interface SeenAnnouncement extends Row {
  /** A family hears from the nursery, not from one of its people. */
  readonly isStaff: boolean;
}

const contentOf = ({ ar, en }: Content) => ({
  titleAr: ar?.title ?? null,
  bodyAr: ar?.body ?? null,
  titleEn: en?.title ?? null,
  bodyEn: en?.body ?? null,
});
const audienceOf = (it: Audience) => ({ branchId: it.branch_id, classroomId: it.classroom_id });
const timeOf = (it: Pick<Announcement, 'publishedAt' | 'createdAt'>) =>
  (it.publishedAt ?? it.createdAt).getTime();

@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  /**
   * Newest first: by when it was published, however long it was a draft. A nursery has some
   * hundreds of them, so the order is made here.
   */
  list(
    tenantId: string,
    access: Access,
    status: AnnouncementStatus | undefined,
    { after, take }: Keyset,
  ): Promise<SeenAnnouncement[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const db = this.prisma.client.announcement;
      const select = { id: true, publishedAt: true, createdAt: true } as const;
      const visible = await db.findMany({
        where: {
          AND: [
            await this.visibleTo(access),
            ...(status ? [{ publishedAt: status === 'DRAFT' ? null : { not: null } }] : []),
          ],
        },
        select,
      });
      // Also when the last one of the page before was deleted meanwhile.
      const last = after === null ? null : await db.findFirst({ where: { id: after }, select });
      type Place = NonNullable<typeof last>;
      const newestFirst = (a: Place, b: Place) => timeOf(b) - timeOf(a) || (a.id < b.id ? 1 : -1);
      const ids = visible
        .filter((it) => last === null || (it.id !== last.id && newestFirst(last, it) < 0))
        .sort(newestFirst)
        .slice(0, take)
        .map(({ id }) => id);
      const rows = await db.findMany({ where: { id: { in: ids } }, include: AUTHOR });
      return ids.map((id) =>
        seenBy(
          access,
          rows.find((row) => row.id === id)!,
        ),
      );
    });
  }

  get(tenantId: string, access: Access, id: string): Promise<SeenAnnouncement> {
    return this.prisma.unitOfWork(tenantId, () => this.find(access, id));
  }

  create(tenantId: string, access: Access, draft: AnnouncementDraft): Promise<SeenAnnouncement> {
    return this.prisma.unitOfWork(tenantId, async () => {
      await this.requireAudience(access, draft.audience);
      const followsId = draft.follows_id ?? null;
      if (followsId !== null) await this.requireFollowable(access, followsId);
      const row = await this.prisma.client.announcement.create({
        data: {
          tenantId,
          ...contentOf(draft.content),
          ...audienceOf(draft.audience),
          followsId,
          authorId: access.userId,
        },
        include: AUTHOR,
      });
      await this.audited('ANNOUNCEMENT-CREATED', null, row);
      return seenBy(access, row);
    });
  }

  update(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
    { content, audience }: Partial<Pick<AnnouncementDraft, 'content' | 'audience'>>,
  ): Promise<SeenAnnouncement> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.draft(access, id);
      requireVersion(before, version);
      if (audience) await this.requireAudience(access, audience);
      const after = await this.write(before, {
        ...(content && contentOf(content)),
        ...(audience && audienceOf(audience)),
      });
      await this.audited('ANNOUNCEMENT-UPDATED', before, after);
      return seenBy(access, after);
    });
  }

  /** With the version, so that nobody approves something other than what they read. */
  publish(
    tenantId: string,
    access: Access,
    id: string,
    version: number,
  ): Promise<SeenAnnouncement> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.draft(access, id);
      requireVersion(before, version);
      const after = await this.write(before, {
        publishedAt: new Date(),
        publishedBy: access.userId,
      });
      await this.audited('ANNOUNCEMENT-PUBLISHED', before, after);
      await this.outbox.publish('AnnouncementPublished', {
        announcement_id: id,
        branch_id: after.branchId,
        classroom_id: after.classroomId,
      });
      return seenBy(access, after);
    });
  }

  remove(tenantId: string, access: Access, id: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const before = await this.draft(access, id);
      const after = await this.write(before, { deletedAt: new Date() });
      await this.audited('ANNOUNCEMENT-REMOVED', before, after);
    });
  }

  private async visibleTo(access: Access): Promise<Prisma.AnnouncementWhereInput> {
    if (access.tenant) return { deletedAt: null };
    const published = { publishedAt: { not: null } };
    const managed = access.branchIds.filter((branchId) =>
      access.rolesAt({ branchId }).has('BRANCH_MANAGER'),
    );
    const audiences: Prisma.AnnouncementWhereInput[] = [];
    if (access.branchIds.length > 0)
      audiences.push({ branchId: null }, { branchId: { in: [...access.branchIds] } });
    if (access.parentUserId !== null) {
      const own = await this.prisma.client.child.findMany({
        where: {
          AND: [
            this.children.scope(access),
            { guardians: { some: { guardian: { userId: access.parentUserId, deletedAt: null } } } },
          ],
        },
        select: { branchId: true, classroomId: true },
      });
      if (own.length > 0) audiences.push({ branchId: null });
      for (const { branchId, classroomId } of own)
        audiences.push(
          { branchId, classroomId: null },
          ...(classroomId === null ? [] : [{ branchId, classroomId }]),
        );
    }
    return {
      deletedAt: null,
      OR: [{ branchId: { in: managed } }, { ...published, OR: audiences }],
    };
  }

  private async find(access: Access, id: string): Promise<SeenAnnouncement> {
    const db = this.prisma.client.announcement;
    const row = await db.findFirst({
      where: { AND: [{ id }, await this.visibleTo(access)] },
      include: AUTHOR,
    });
    if (row) return seenBy(access, row);
    throw (await db.count({ where: { id } })) > 0
      ? await this.tripwire.outOfScope('announcements', id)
      : await this.tripwire.notFound('announcements', id);
  }

  /** One that the caller may change, and that can still change. */
  private async draft(access: Access, id: string): Promise<Row> {
    const row = await this.find(access, id);
    if (!covers(access, row)) throw new AppError('SCOPE_DENIED');
    if (row.publishedAt !== null) throw new AppError('STATE_TRANSITION_INVALID');
    return row;
  }

  /** AC3: no wider than what the author answers for. */
  private async requireAudience(access: Access, audience: Audience): Promise<void> {
    const { branchId, classroomId } = audienceOf(audience);
    const db = this.prisma.client;
    // One of another nursery, or a classroom of another branch, is refused the same way.
    const exists =
      branchId === null ||
      (classroomId === null
        ? await db.branch.count({ where: { id: branchId, deletedAt: null } })
        : await db.classroom.count({ where: { id: classroomId, branchId, deletedAt: null } })) > 0;
    if (!exists || !covers(access, { branchId, classroomId })) throw new AppError('SCOPE_DENIED');
  }

  private async requireFollowable(access: Access, id: string): Promise<void> {
    const row = await this.prisma.client.announcement.findFirst({
      where: { id, publishedAt: { not: null } },
    });
    if (!row || !covers(access, row))
      requireValid({
        pointer: '/follows_id',
        code: 'unknown',
        message: 'must be a published announcement within your scope',
      });
  }

  private async write(
    { id, version }: Row,
    data: Prisma.AnnouncementUncheckedUpdateManyInput,
  ): Promise<Row> {
    const db = this.prisma.client.announcement;
    const { count } = await db.updateMany({
      where: { id, version, publishedAt: null, deletedAt: null },
      data: { ...data, version: { increment: 1 } },
    });
    requireWritten(count);
    return db.findFirstOrThrow({ where: { id }, include: AUTHOR });
  }

  private audited(action: string, before: Row | null, after: Row): Promise<void> {
    return this.audit.write({
      action,
      entityType: 'announcements',
      entityId: after.id,
      branchId: after.branchId,
      ...(before && { before: trace(before) }),
      after: trace(after),
      recordValues: ['status', 'branch_id', 'classroom_id', 'version'],
    });
  }
}

const trace = (row: Row) => ({
  status: row.publishedAt === null ? 'DRAFT' : 'PUBLISHED',
  branch_id: row.branchId,
  classroom_id: row.classroomId,
  version: row.version,
});

const covers = (
  access: Access,
  { branchId, classroomId }: Pick<Announcement, 'branchId' | 'classroomId'>,
): boolean => {
  if (branchId === null) return access.tenant;
  if (classroomId === null) return access.coversBranch(branchId);
  return access.coversClassroom({ id: classroomId, branchId });
};

const seenBy = (access: Access, row: Row): SeenAnnouncement => ({
  ...row,
  isStaff: covers(access, row) || (row.branchId === null && access.branchIds.length > 0),
});
