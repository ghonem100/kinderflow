/**
 * Who takes part in a conversation, and who only knows that there is one (KF-S5-COMM-002,
 * -004; FL-09). Everything about messages comes through here.
 *
 * Nothing is kept about it: a teacher who no longer teaches the child has lost the
 * conversation with the next request.
 */
import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';
import { ChildAccess, isInCare } from '../../children/index.ts';
import { BranchLeads, ClassroomTeachers, type OfficeRole } from '../../iam/index.ts';
import { quietUntil } from '../domain/conversation.ts';

const PERSON = { select: { id: true, fullName: true } } as const;
/** What `goesOn` has to know of the child. */
export const IN_CONVERSATION = {
  select: {
    id: true,
    nameAr: true,
    nameEn: true,
    branchId: true,
    classroomId: true,
    status: true,
    guardians: {
      where: { guardian: { deletedAt: null } },
      select: { guardian: { select: { userId: true } } },
    },
  },
} satisfies Prisma.ChildDefaultArgs;
const WITH_ALL = {
  parent: PERSON,
  teacher: PERSON,
  branch: {
    select: {
      timezone: true,
      organization: {
        select: { settings: { select: { quietHoursStart: true, quietHoursEnd: true } } },
      },
    },
  },
  child: IN_CONVERSATION,
} satisfies Prisma.ConversationInclude;
type Row = Prisma.ConversationGetPayload<{ include: typeof WITH_ALL }>;

/** Null for an owner or a branch manager, unless the manager stands in for the reception. */
export type Side = 'parent' | 'staff' | null;

export interface SeenConversation {
  /** Of the last message, so that a list by it has the latest conversation first. */
  readonly id: string;
  readonly row: Row;
  readonly side: Side;
  readonly isOpen: boolean;
  /** Until when a message that the caller sent now would wait. */
  readonly quietUntil: Date | null;
  readonly lastMessageAt: Date | null;
  readonly unread: number;
  /** Why an owner or a branch manager may read it for now. */
  readonly escalatedBy: string | null;
}

type Raw = Pick<PrismaService['base'], '$queryRaw'>;
interface Latest {
  readonly conversation_id: string;
  readonly sort_id: string;
  readonly last_at: Date | null;
  readonly unread: number;
}

@Injectable()
export class ConversationAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly teachers: ClassroomTeachers,
    private readonly leads: BranchLeads,
    private readonly tripwire: CrossTenantTripwire,
  ) {}

  /** Inside a unit of work, like everything here. */
  async find(access: Access, id: string, now: Date): Promise<SeenConversation> {
    const [seen] = await this.findMany(access, { id }, now);
    if (seen) return seen;
    const exists = await this.prisma.client.conversation.count({ where: { id } });
    throw exists > 0
      ? await this.tripwire.outOfScope('conversations', id)
      : await this.tripwire.notFound('conversations', id);
  }

  /** The latest first. */
  async findMany(
    access: Access,
    where: Prisma.ConversationWhereInput,
    now: Date,
    { after, take }: { after: string | null; take: number } = { after: null, take: 1 },
  ): Promise<SeenConversation[]> {
    const db = this.prisma.client;
    const reached = await db.conversation.findMany({
      where: { AND: [this.scope(access), where] },
      select: { id: true, parentUserId: true, teacherUserId: true, branchId: true },
    });
    if (reached.length === 0) return [];
    const offices = await this.leads.offices(reached.map(({ branchId }) => branchId));
    const sides = new Map(
      reached.map((it) => [it.id, sideOf(access, it, offices.get(it.branchId))]),
    );
    const latest = await this.latest(sides, now, after, take);
    const ids = latest.map((it) => it.conversation_id);
    const rows = await db.conversation.findMany({ where: { id: { in: ids } }, include: WITH_ALL });
    const teaches = await this.teachers.teaching(rows.map(({ teacherUserId }) => teacherUserId));
    const escalations = await db.conversationEscalation.findMany({
      where: { conversationId: { in: ids }, userId: access.userId, expiresAt: { gt: now } },
      orderBy: { id: 'asc' },
    });
    const escalated = new Map(escalations.map((it) => [it.conversationId, it.incidentId]));
    return latest.map((it) => {
      const row = rows.find(({ id }) => id === it.conversation_id)!;
      const side = sides.get(row.id)!;
      const isOpen = goesOn(row, teaches) && (row.kind === 'TEACHER' || offices.has(row.branchId));
      const { settings } = row.branch.organization;
      const waits = side === 'parent' && row.kind === 'TEACHER' && isOpen && settings;
      return {
        id: it.sort_id,
        row,
        side,
        isOpen,
        quietUntil: waits ? quietUntil({ timezone: row.branch.timezone, ...settings }, now) : null,
        lastMessageAt: it.last_at,
        unread: it.unread,
        escalatedBy: side === null ? (escalated.get(row.id) ?? null) : null,
      };
    });
  }

  private scope(access: Access): Prisma.ConversationWhereInput {
    const at = (role: string) =>
      access.branchIds.filter((branchId) => access.rolesAt({ branchId }).has(role));
    const child = this.children.staffScope(access);
    return {
      OR: [
        ...(access.parentUserId === null
          ? []
          : [{ parentUserId: access.parentUserId, child: this.children.scope(access) }]),
        // Only while the child is in a classroom of theirs.
        {
          teacherUserId: access.userId,
          child: { AND: [child, { classroomId: { in: [...access.classroomIds] } }] },
        },
        { kind: 'OFFICE', branchId: { in: at('RECEPTIONIST') }, child },
        { branchId: { in: at('BRANCH_MANAGER') }, child },
        ...(access.tenant ? [{ child }] : []),
      ],
    };
  }

  /** Of the messages that this side can see. */
  private latest(
    sides: ReadonlyMap<string, Side>,
    now: Date,
    after: string | null,
    take: number,
  ): Promise<Latest[]> {
    const tx = getTenantStore()!.tx as unknown as Raw;
    const before = after === null ? Prisma.empty : Prisma.sql`WHERE sort_id < ${after}::uuid`;
    return tx.$queryRaw<Latest[]>`
      SELECT * FROM (
        SELECT c.id AS conversation_id, coalesce(last.id, c.id) AS sort_id, last.at AS last_at,
               (SELECT count(*)::int FROM messages m
                 WHERE m.conversation_id = c.id AND of.side <> 'none'
                   AND m.from_parent <> (of.side = 'parent') AND m.read_at IS NULL
                   AND m.recalled_at IS NULL AND m.deliver_at <= ${now}) AS unread
          FROM unnest(${[...sides.keys()]}::uuid[],
                      ${[...sides.values()].map((side) => side ?? 'none')}::text[]) AS of(id, side)
          JOIN conversations c ON c.id = of.id
          LEFT JOIN LATERAL (
            SELECT m.id, CASE WHEN m.from_parent = (of.side = 'parent') AND of.side <> 'none'
                              THEN m.created_at ELSE m.deliver_at END AS at
              FROM messages m
             WHERE m.conversation_id = c.id
               AND ((of.side <> 'none' AND m.from_parent = (of.side = 'parent'))
                    OR (m.deliver_at <= ${now} AND m.recalled_at IS NULL))
             ORDER BY m.id DESC LIMIT 1
          ) last ON true
      ) listed ${before} ORDER BY sort_id DESC LIMIT ${take}`;
  }
}

function sideOf(
  access: Access,
  row: Pick<Row, 'parentUserId' | 'teacherUserId' | 'branchId'>,
  office: OfficeRole | undefined,
): Side {
  if (row.parentUserId === access.userId) return 'parent';
  if (row.teacherUserId !== null) return row.teacherUserId === access.userId ? 'staff' : null;
  const answers = office !== undefined && access.rolesAt({ branchId: row.branchId }).has(office);
  return answers ? 'staff' : null;
}

/** Both of them still have to do with the child. */
export const goesOn = (
  {
    child,
    branchId,
    parentUserId,
    teacherUserId,
  }: Pick<Row, 'child' | 'branchId' | 'parentUserId' | 'teacherUserId'>,
  teaches: (userId: string, classroomId: string) => boolean,
): boolean =>
  isInCare(child.status) &&
  child.branchId === branchId &&
  child.guardians.some(({ guardian }) => guardian.userId === parentUserId) &&
  (teacherUserId === null ||
    (child.classroomId !== null && teaches(teacherUserId, child.classroomId)));
