/**
 * Messages (KF-S5-COMM-003, -004). What a parent writes to a teacher in the quiet hours
 * waits for their end (BR-18). An author can recall a message for 15 minutes. Nobody changes
 * one, and nobody else reads it, except with an escalation that is recorded (FL-09).
 */
import { Injectable } from '@nestjs/common';

import type { Message, Prisma } from '../../../generated/prisma/client.ts';
import { AuditWriter } from '../../../shared-kernel/audit/audit-writer.ts';
import type { Access } from '../../../shared-kernel/auth/access.ts';
import { CrossTenantTripwire } from '../../../shared-kernel/auth/tripwire.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { Outbox } from '../../../shared-kernel/outbox/outbox.ts';
import { RECALL_MS } from '../domain/conversation.ts';
import { ConversationAccess, type SeenConversation, type Side } from './conversation-access.ts';

export interface SeenMessage extends Message {
  readonly sender: { readonly id: string; readonly fullName: string };
  readonly isMine: boolean;
}
const SENDER = { sender: { select: { id: true, fullName: true } } } as const;

/** There for the other side: it does not wait, and was not recalled. */
const arrived = (now: Date): Prisma.MessageWhereInput => ({
  deliverAt: { lte: now },
  recalledAt: null,
});
/** What one side sees: all of its own, and what arrived. */
const visibleTo = (side: Side, now: Date): Prisma.MessageWhereInput =>
  side === null
    ? arrived(now)
    : {
        OR: [{ fromParent: side === 'parent' }, { fromParent: side !== 'parent', ...arrived(now) }],
      };

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ConversationAccess,
    private readonly outbox: Outbox,
    private readonly tripwire: CrossTenantTripwire,
    private readonly audit: AuditWriter,
  ) {}

  list(
    tenantId: string,
    access: Access,
    conversationId: string,
    { after, take }: Keyset,
  ): Promise<SeenMessage[]> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const now = new Date();
      const conversation = await this.access.find(access, conversationId, now);
      if (conversation.side === null) await this.escalatedView(conversation);
      const rows = await this.prisma.client.message.findMany({
        where: {
          AND: [
            { conversationId },
            visibleTo(conversation.side, now),
            ...(after === null ? [] : [{ id: { lt: after } }]),
          ],
        },
        include: SENDER,
        orderBy: { id: 'desc' },
        take,
      });
      return rows.map((row) => ({ ...row, isMine: row.senderId === access.userId }));
    });
  }

  send(
    tenantId: string,
    access: Access,
    conversationId: string,
    { client_message_id: clientMessageId, body }: { client_message_id: string; body: string },
  ): Promise<SeenMessage> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const now = new Date();
      const { row, side, isOpen, quietUntil } = await this.access.find(access, conversationId, now);
      if (side === null) throw new AppError('SCOPE_DENIED');
      const db = this.prisma.client;
      const key = { senderId: access.userId, clientMessageId };
      const known = async () => {
        const message = await db.message.findFirst({ where: key, include: SENDER });
        if (message && message.conversationId !== conversationId)
          requireValid({
            pointer: '/client_message_id',
            code: 'used',
            message: 'was used for another conversation',
          });
        return message && { ...message, isMine: true };
      };
      // Also when the conversation was closed in between: it was sent.
      const before = await known();
      if (before) return before;
      if (!isOpen) throw new AppError('CONVERSATION_NOT_ALLOWED');
      const { count } = await db.message.createMany({
        data: [
          {
            tenantId,
            conversationId,
            ...key,
            fromParent: side === 'parent',
            body,
            deliverAt: quietUntil ?? now,
            announcedAt: quietUntil === null ? now : null,
          },
        ],
        skipDuplicates: true,
      });
      const message = (await known())!;
      if (count > 0 && quietUntil === null)
        await this.outbox.publish('MessageSent', {
          child_id: row.childId,
          branch_id: row.branchId,
          conversation_id: conversationId,
          message_id: message.id,
        });
      return message;
    });
  }

  recall(
    tenantId: string,
    access: Access,
    conversationId: string,
    id: string,
  ): Promise<SeenMessage> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const now = new Date();
      await this.access.find(access, conversationId, now);
      const db = this.prisma.client;
      const own = { id, conversationId, senderId: access.userId };
      const message = await db.message.findFirst({ where: own });
      if (!message) throw await this.missing(id);
      if (message.recalledAt === null) {
        if (now.getTime() - message.createdAt.getTime() > RECALL_MS)
          throw new AppError('STATE_TRANSITION_INVALID');
        await db.message.updateMany({
          where: { ...own, recalledAt: null },
          data: { recalledAt: now },
        });
      }
      const after = await db.message.findFirstOrThrow({ where: { id }, include: SENDER });
      return { ...after, isMine: true };
    });
  }

  read(tenantId: string, access: Access, conversationId: string, upTo: string): Promise<void> {
    return this.prisma.unitOfWork(tenantId, async () => {
      const now = new Date();
      const { side } = await this.access.find(access, conversationId, now);
      if (side === null) throw new AppError('SCOPE_DENIED');
      const db = this.prisma.client;
      const seen = await db.message.count({
        where: { AND: [{ id: upTo, conversationId }, visibleTo(side, now)] },
      });
      if (seen === 0) throw await this.missing(upTo);
      await db.message.updateMany({
        where: {
          conversationId,
          id: { lte: upTo },
          fromParent: side !== 'parent',
          readAt: null,
          ...arrived(now),
        },
        data: { readAt: now },
      });
    });
  }

  /** Every page is a view of its own. */
  private async escalatedView({ row, escalatedBy }: SeenConversation): Promise<void> {
    if (escalatedBy === null) throw new AppError('SCOPE_DENIED');
    await this.audit.write({
      action: 'SEC-MSG-001',
      entityType: 'conversations',
      entityId: row.id,
      branchId: row.branchId,
      after: { step: 'viewed', incident_id: escalatedBy },
      recordValues: ['step', 'incident_id'],
    });
  }

  private async missing(id: string): Promise<AppError> {
    const exists = await this.prisma.client.message.count({ where: { id } });
    return exists > 0
      ? this.tripwire.outOfScope('messages', id)
      : this.tripwire.notFound('messages', id);
  }
}
