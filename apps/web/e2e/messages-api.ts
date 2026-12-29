/** A stand-in for messages: who may read, the quiet hours, the recall and the escalation (BR-18, FL-09). */
import type { BrowserContext } from '@playwright/test';
import type { Conversation, Message, MessageContact } from '../components/messages/data';
import { LAYLA, defaults, fakeChildren } from './children-api';
import { incident, minutesAgo } from './incidents-api';
import { problem } from './support';

const uuid = (n: number) => `0198f2c4-7d1e-7abc-8def-0000002c${String(n).padStart(4, '0')}`;
export const conversationId = uuid;
export const PARENT = { id: uuid(900), name: 'منى سالم' };
export const TEACHER = { id: uuid(901), name: 'هدى علي' };
export const OFFICE = { id: uuid(902), name: 'سارة نبيل' };
export const CHILD = { id: LAYLA, name: { ar: 'ليلى أحمد', en: 'Layla Ahmed' } };
type Side = 'parent' | 'nursery' | 'manager';

export const conversation = (n: number, more: Partial<Conversation> = {}): Conversation => ({
  id: uuid(n),
  kind: 'TEACHER',
  status: 'OPEN',
  child: CHILD,
  parent: PARENT,
  teacher: TEACHER,
  last_message_at: minutesAgo(30),
  unread_count: 0,
  can_send: true,
  delivers_at: null,
  content_access: 'participant',
  created_at: minutesAgo(5000),
  ...more,
});

/** As its author sees it. What each side gets is worked out when it is asked for. */
export const message = (
  n: number,
  sender: Message['sender'],
  body: string,
  minutes: number,
  more: Partial<Message> = {},
): Message => ({
  id: uuid(1000 + n),
  sender,
  is_mine: true,
  body,
  status: 'DELIVERED',
  sent_at: minutesAgo(minutes),
  queued_until: null,
  read_at: null,
  recalled_at: null,
  recallable_until: new Date(Date.now() + (15 - minutes) * 60_000).toISOString(),
  ...more,
});

export async function fakeMessages(
  context: BrowserContext,
  side: Side,
  {
    conversations,
    messages = [],
    contacts = [],
    pageSize = 50,
    incidents = [incident(1, { status: 'NOTIFIED' })],
  }: {
    conversations: Conversation[];
    /** Oldest first, all of the first conversation. */
    messages?: Message[];
    contacts?: MessageContact[];
    pageSize?: number;
    incidents?: ReturnType<typeof incident>[];
  },
) {
  const state = { conversations, messages, failNextSend: false };
  const me = side === 'parent' ? PARENT : TEACHER;
  const page = (data: readonly object[], next_cursor: string | null = null) => ({
    json: { data, meta: { limit: 25, next_cursor, unread_count: 0, unacknowledged_count: 0 } },
  });
  const seenBy = (row: Message): Message =>
    row.sender.id === me.id && side !== 'manager'
      ? row
      : { ...row, is_mine: false, recallable_until: null };
  const visible = () =>
    state.messages
      .filter(
        (row) =>
          (row.sender.id === me.id && side !== 'manager') ||
          (row.status !== 'QUEUED' && !row.recalled_at),
      )
      .map(seenBy)
      .reverse();
  const api = await fakeChildren(context, defaults(), ({ method, path, query, body: sent }) => {
    const [, root, id, step, messageId] = path.split('/');
    const body = (sent ?? {}) as Record<string, string>;
    if (root === 'notifications') return page([]);
    if (root === 'incidents') return page(incidents);
    if (root === 'children' && step === 'message-contacts') return { json: { data: contacts } };
    if (root !== 'conversations') return undefined;
    if (!id && method === 'GET') return page(state.conversations);
    if (!id) {
      const contact = contacts.find(
        ({ kind, person }) =>
          kind === body.kind && (person?.id ?? undefined) === (body.person_id ?? undefined),
      );
      if (!contact) return problem(422, 'CONVERSATION_NOT_ALLOWED');
      const made = conversation(500, {
        kind: contact.kind,
        teacher: contact.kind === 'OFFICE' ? null : TEACHER,
        last_message_at: null,
      });
      state.conversations = [made, ...state.conversations];
      state.messages = [];
      return { status: 201, json: { data: made } };
    }
    const row = state.conversations.find((one) => one.id === id);
    if (!row) return problem(404, 'RESOURCE_NOT_FOUND');
    const change = (more: Partial<Conversation>) => {
      state.conversations = state.conversations.map((one) =>
        one.id === id ? { ...one, ...more } : one,
      );
    };
    if (!step) return { json: { data: row } };
    if (step === 'escalate') {
      change({ content_access: 'escalated' });
      const expires_at = new Date(Date.now() + 3_600_000).toISOString();
      const data = { id: uuid(800), conversation_id: id, ...body, expires_at };
      return { status: 201, json: { data } };
    }
    if (step === 'read') {
      change({ unread_count: 0 });
      return { status: 204 };
    }
    if (messageId) {
      const found = state.messages.find((one) => one.id === messageId)!;
      if (Date.parse(found.recallable_until!) < Date.now()) {
        return problem(409, 'STATE_TRANSITION_INVALID');
      }
      const recalled = { ...found, body: null, recalled_at: new Date().toISOString() };
      state.messages = state.messages.map((one) => (one === found ? recalled : one));
      return { json: { data: recalled } };
    }
    if (row.content_access === 'none') return problem(403, 'SCOPE_DENIED');
    if (method === 'GET') {
      const from = Number(query.get('cursor') ?? 0);
      const rows = visible();
      const next = from + pageSize;
      return page(rows.slice(from, next), next < rows.length ? String(next) : null);
    }
    if (state.failNextSend) {
      state.failNextSend = false;
      return problem(500, 'INTERNAL_ERROR');
    }
    if (row.status === 'CLOSED') return problem(422, 'CONVERSATION_NOT_ALLOWED');
    const queued_until = row.delivers_at;
    const made = message(100 + state.messages.length, me, body.body!, 0, {
      queued_until,
      status: queued_until ? 'QUEUED' : 'DELIVERED',
    });
    state.messages = [...state.messages, made];
    return { status: 201, json: { data: made } };
  });
  return {
    ...api,
    state,
    sent: () => api.writes.filter(({ path }) => path.startsWith('/conversations')),
  };
}
