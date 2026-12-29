import type { components } from '@kf/contracts';

import type { ConversationEscalation } from '../../../generated/prisma/client.ts';
import type { SeenConversation } from '../application/conversation-access.ts';
import type { Contact } from '../application/conversations.service.ts';
import type { SeenMessage } from '../application/messages.service.ts';
import { RECALL_MS } from '../domain/conversation.ts';

type Schemas = components['schemas'];

const person = ({ id, fullName }: { id: string; fullName: string }) => ({ id, name: fullName });

export const conversationView = (seen: SeenConversation): Schemas['Conversation'] => {
  const { row, side, isOpen } = seen;
  const escalated = seen.escalatedBy === null ? 'none' : 'escalated';
  return {
    id: row.id,
    kind: row.kind,
    status: isOpen ? 'OPEN' : 'CLOSED',
    child: { id: row.child.id, name: { ar: row.child.nameAr, en: row.child.nameEn } },
    parent: person(row.parent),
    teacher: row.teacher && person(row.teacher),
    last_message_at: seen.lastMessageAt?.toISOString() ?? null,
    unread_count: seen.unread,
    can_send: isOpen && side !== null,
    delivers_at: seen.quietUntil?.toISOString() ?? null,
    content_access: side === null ? escalated : 'participant',
    created_at: row.createdAt.toISOString(),
  };
};

export const contactView = (contact: Contact): Schemas['MessageContact'] => ({
  kind: contact.kind,
  person: contact.person && person(contact.person),
  conversation_id: contact.conversationId,
});

export const messageView = (message: SeenMessage, now = new Date()): Schemas['Message'] => {
  const waits = message.deliverAt > now;
  const recallable = new Date(message.createdAt.getTime() + RECALL_MS);
  const arrived = message.readAt === null ? 'DELIVERED' : 'READ';
  return {
    id: message.id,
    sender: person(message.sender),
    is_mine: message.isMine,
    body: message.recalledAt === null ? message.body : null,
    status: waits ? 'QUEUED' : arrived,
    sent_at: message.createdAt.toISOString(),
    queued_until: waits ? message.deliverAt.toISOString() : null,
    read_at: message.readAt?.toISOString() ?? null,
    recalled_at: message.recalledAt?.toISOString() ?? null,
    recallable_until:
      message.isMine && message.recalledAt === null && recallable > now
        ? recallable.toISOString()
        : null,
  };
};

export const escalationView = (row: ConversationEscalation): Schemas['ConversationEscalation'] => ({
  id: row.id,
  conversation_id: row.conversationId,
  incident_id: row.incidentId,
  expires_at: row.expiresAt.toISOString(),
});
