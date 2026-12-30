/**
 * Conversations between a family and the nursery (KF-S5-COMM-002, -004). With a teacher of
 * the child's classroom, or with the office of the branch, and with nobody else.
 */
import { Injectable } from '@nestjs/common';
import type { ConversationKind } from '@kf/contracts';

import type { ConversationEscalation } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { present, requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { ChildAccess, isInCare, type ChildRow } from '../../children/index.ts';
import { BranchLeads, ClassroomTeachers } from '../../iam/index.ts';
import { ESCALATION_MS } from '../domain/conversation.ts';
import { ConversationAccess, type SeenConversation } from './conversation-access.ts';

export interface Contact {
  readonly kind: ConversationKind;
  readonly person: { readonly id: string; readonly fullName: string } | null;
  readonly conversationId: string | null;
}
interface Pair {
  readonly kind: ConversationKind;
  readonly person: Contact['person'];
  readonly parentUserId: string;
  readonly teacherUserId: string | null;
}

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildAccess,
    private readonly teachers: ClassroomTeachers,
    private readonly leads: BranchLeads,
    private readonly access: ConversationAccess,
    private readonly audit: AuditWriter,
  ) {}

  list(
    tenantId: string,
    access: Access,
    childId: string | undefined,
    keyset: Keyset,
  ): Promise<SeenConversation[]> {
    return this.prisma.unitOfWork(tenantId, () =>
      this.access.findMany(access, present({ childId }), new Date(), keyset),
    );
  }

  get(tenantId: string, access: Access, id: string): Promise<SeenConversation> {
    return this.prisma.unitOfWork(tenantId, () => this.access.find(access, id, new Date()));
  }

  contacts(tenantId: string, access: Access, childId: string): Promise<Contact[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, childId);
      const pairs = await this.pairs(access, child);
      const known = await this.prisma.client.conversation.findMany({
        where: { childId, branchId: child.branchId },
      });
      return pairs.map(({ kind, person, parentUserId, teacherUserId }) => ({
        kind,
        person,
        conversationId:
          known.find((it) => it.parentUserId === parentUserId && it.teacherUserId === teacherUserId)
            ?.id ?? null,
      }));
    });
  }

  /** The same two about the same child have one, whoever opens it and however often. */
  open(
    tenantId: string,
    access: Access,
    wanted: {
      readonly child_id: string;
      readonly kind: ConversationKind;
      readonly person_id?: string;
    },
  ): Promise<SeenConversation> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const child = await this.children.find(access, wanted.child_id);
      const pair = (await this.pairs(access, child)).find(
        ({ kind, person }) => kind === wanted.kind && person?.id === wanted.person_id,
      );
      if (!pair) throw new AppError('CONVERSATION_NOT_ALLOWED');
      const { kind, parentUserId, teacherUserId } = pair;
      const between = { childId: child.id, branchId: child.branchId, parentUserId, teacherUserId };
      const db = this.prisma.client;
      await db.conversation.createMany({
        data: [{ tenantId, kind, ...between }],
        skipDuplicates: true,
      });
      const { id } = await db.conversation.findFirstOrThrow({ where: between });
      return this.access.find(access, id, new Date());
    });
  }

  /** FL-09. For those who may know of a conversation, and take no part in it. */
  escalate(
    tenantId: string,
    access: Access,
    id: string,
    { incident_id: incidentId, reason }: { readonly incident_id: string; readonly reason: string },
  ): Promise<ConversationEscalation> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const { row, side } = await this.access.find(access, id, new Date());
      if (side !== null) throw new AppError('SCOPE_DENIED');
      const db = this.prisma.client;
      const about = await db.incident.count({ where: { id: incidentId, childId: row.childId } });
      if (about === 0)
        requireValid({
          pointer: '/incident_id',
          code: 'unknown',
          message: 'must be an incident of this child',
        });
      const escalation = await db.conversationEscalation.create({
        data: {
          tenantId,
          conversationId: id,
          incidentId,
          userId: access.userId,
          reason,
          expiresAt: new Date(Date.now() + ESCALATION_MS),
        },
      });
      await this.audit.write({
        action: 'SEC-MSG-001',
        entityType: 'conversations',
        entityId: id,
        branchId: row.branchId,
        after: { step: 'escalated', incident_id: incidentId, escalation_id: escalation.id },
        recordValues: ['step', 'incident_id', 'escalation_id'],
      });
      return escalation;
    });
  }

  /** Whom the caller may write to about this child, each with the two accounts it takes. */
  private async pairs(access: Access, child: ChildRow): Promise<Pair[]> {
    if (!isInCare(child.status)) return [];
    const me = access.userId;
    const pairs: Pair[] = [];
    if (child.guardians.length > 0) {
      const teachers = child.classroomId ? await this.teachers.in(child.classroomId) : [];
      for (const { userId, fullName } of teachers)
        pairs.push({
          kind: 'TEACHER',
          person: { id: userId, fullName },
          parentUserId: me,
          teacherUserId: userId,
        });
      // Without a reception or a manager nobody would read it (DISC-047).
      if ((await this.leads.offices([child.branchId])).has(child.branchId))
        pairs.push({ kind: 'OFFICE', person: null, parentUserId: me, teacherUserId: null });
    }
    const roles = access.rolesAt(child);
    if (roles.has('TEACHER') || roles.has('RECEPTIONIST')) {
      const parents = await this.prisma.client.user.findMany({
        where: {
          status: { in: ['ACTIVE', 'LOCKED'] },
          deletedAt: null,
          guardians: { some: { deletedAt: null, children: { some: { childId: child.id } } } },
        },
        select: { id: true, fullName: true },
        orderBy: { id: 'asc' },
      });
      for (const person of parents) {
        const pair = { person, parentUserId: person.id };
        if (roles.has('TEACHER')) pairs.push({ ...pair, kind: 'TEACHER', teacherUserId: me });
        if (roles.has('RECEPTIONIST')) pairs.push({ ...pair, kind: 'OFFICE', teacherUserId: null });
      }
    }
    // Nobody writes to themselves.
    return pairs.filter(({ parentUserId, teacherUserId, person }) =>
      person === null ? true : parentUserId !== teacherUserId && person.id !== me,
    );
  }
}
