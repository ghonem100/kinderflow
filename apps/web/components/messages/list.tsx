'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, Button, buttonVariants, cn } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import {
  Archive,
  ChevronRight,
  Megaphone,
  MessageCircle,
  MessageCirclePlus,
  School,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ChildSearch } from '@/components/children/child-search';
import { Card, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { may } from '@/lib/permissions';
import { recordHref } from '@/lib/surfaces';
import { useContacts, useConversations, type Conversation, type MessageContact } from './data';
import { useTitle } from './parts';

/**
 * Who writes to whom. Owners and managers see no more than that (FL-09), but a manager answers
 * the office of a branch without a reception.
 */
export function Conversations() {
  const t = useTranslations();
  const { roles, surface } = useViewer();
  const query = useConversations();
  const [open, setOpen] = useState(false);
  // A manager answers, and does not start one.
  const writes = roles.some((role) => role !== 'BRANCH_MANAGER' && may([role], 'message:create'));
  const answers = may(roles, 'message:create');
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.messages')}</h1>
        {writes ? (
          <Button icon={<MessageCirclePlus />} onClick={() => setOpen(true)}>
            {t('messages.new')}
          </Button>
        ) : null}
      </div>
      {surface === 'parent' ? (
        <Link
          href="/parent/announcements"
          className={cn(buttonVariants({ variant: 'secondary' }), 'mb-4 min-h-touch-lg w-full')}
        >
          <Megaphone aria-hidden className="size-5" />
          {t('messages.toAnnouncements')}
        </Link>
      ) : null}
      {writes ? null : (
        <p className="mb-4 text-secondary">
          {t(answers ? 'messages.managerNote' : 'messages.metadataOnly')}
        </p>
      )}
      <PagedList query={query} empty={t('messages.empty')}>
        {(conversation) => <ConversationCard key={conversation.id} conversation={conversation} />}
      </PagedList>
      {open ? <NewConversation onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ConversationCard({ conversation }: { conversation: Conversation }) {
  const t = useTranslations('messages');
  const locale = useLocale();
  const { surface } = useViewer();
  const title = useTitle();
  const { id, child, status, last_message_at, unread_count } = conversation;
  return (
    <Card>
      <div className="relative flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h2 className="text-h3 font-semibold">
            <Link
              href={recordHref(surface, 'messages', id)}
              className="focus-ring rounded-sm after:absolute after:inset-0"
            >
              {title(conversation)}
            </Link>
          </h2>
          <p>{t.rich('about', { name: () => <bdi>{child.name[locale]}</bdi> })}</p>
          <p className="text-body-sm text-secondary">
            {last_message_at ? formatDateTime(last_message_at, locale) : t('nothingYet')}
          </p>
          {unread_count > 0 ? (
            <Badge tone="info" icon={MessageCircle}>
              {t('unread', { count: unread_count })}
            </Badge>
          ) : null}
          {status === 'CLOSED' ? <Badge icon={Archive}>{t('closed')}</Badge> : null}
        </div>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-secondary rtl:rotate-180" />
      </div>
    </Card>
  );
}

/** First the child, then one of those whom this person may write to about the child. */
function NewConversation({ onClose }: { onClose: () => void }) {
  const t = useTranslations('messages');
  const locale = useLocale();
  const [child, setChild] = useState<Conversation['child'] | null>(null);
  return (
    <Sheet title={t('new')} onClose={onClose} guarded={false}>
      <div className="flex flex-col gap-6">
        <fieldset className="min-w-0">
          <legend className="mb-2 font-medium">{t('whichChild')}</legend>
          <ChildSearch>
            {({ id, name }) => (
              <label key={id} className="flex min-h-touch items-center gap-3 py-2">
                <input
                  type="radio"
                  name="child"
                  checked={child?.id === id}
                  onChange={() => setChild({ id, name })}
                  className="focus-ring size-5 shrink-0 accent-primary-600"
                />
                <bdi className="font-medium">{name[locale]}</bdi>
              </label>
            )}
          </ChildSearch>
        </fieldset>
        {child ? <Contacts key={child.id} childId={child.id} /> : null}
      </div>
    </Sheet>
  );
}

function Contacts({ childId }: { childId: string }) {
  const t = useTranslations('messages');
  const { surface } = useViewer();
  const api = useApi();
  const router = useRouter();
  const contacts = useContacts(childId);
  const open = useMutation({
    mutationFn: async ({ kind, person, conversation_id }: MessageContact) => {
      if (conversation_id) return conversation_id;
      const { data } = await api.request('post', '/conversations', {
        body: { child_id: childId, kind, ...(person ? { person_id: person.id } : {}) },
      });
      return data.id;
    },
    onSuccess: (id) => router.push(recordHref(surface, 'messages', id)),
  });
  return (
    <section aria-labelledby="contacts" className="flex flex-col gap-3">
      <h3 id="contacts" className="font-medium">
        {t('writeTo')}
      </h3>
      <Failure error={open.error} />
      <Loaded query={contacts}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">
              {t(surface === 'parent' ? 'noContacts' : 'noGuardians')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((contact) => (
                <li key={contact.person?.id ?? 'office'}>
                  <Button
                    variant="secondary"
                    icon={contact.person ? <MessageCircle /> : <School />}
                    className="min-h-touch-lg w-full justify-start"
                    loading={open.isPending && open.variables === contact}
                    onClick={() => open.mutate(contact)}
                  >
                    <bdi>{contact.person?.name ?? t('office')}</bdi>
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </section>
  );
}
