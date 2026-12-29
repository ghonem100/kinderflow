'use client';

import { conversationEscalateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { DEFAULT_TIME_ZONE, formatDateTime, formatTime } from '@kf/i18n';
import { Badge, Button, STATUS, Select, Skeleton, Textarea, cn, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Check, CheckCheck, ChevronLeft, Clock, Eye, EyeOff, Send, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useNow } from '@/components/attendance/parts';
import { Loaded } from '@/components/children/section';
import { useDayTitle } from '@/components/family/day-title';
import { Failure } from '@/components/forms/parts';
import { useIncidents } from '@/components/incidents/data';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { dayIn } from '@/lib/attendance/view';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import {
  useConversation,
  useMessages,
  useRefreshMessages,
  type Conversation,
  type Message,
} from './data';
import { useArrival, useTitle } from './parts';

export function Thread({ id }: { id: string }) {
  const t = useTranslations('messages');
  const locale = useLocale();
  const { surface } = useViewer();
  const query = useConversation(id);
  const title = useTitle();
  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-4 [overflow-anchor:none]">
      <Link
        href={`/${surface}/messages`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('back')}
      </Link>
      <Loaded query={query}>
        {(conversation) => (
          <>
            <header>
              <h1 className="text-h1 font-semibold">{title(conversation)}</h1>
              <p className="text-secondary">
                {t.rich('about', {
                  name: () => (
                    <Link
                      href={recordHref(surface, 'children', conversation.child.id)}
                      className="focus-ring rounded-sm underline underline-offset-4"
                    >
                      <bdi>{conversation.child.name[locale]}</bdi>
                    </Link>
                  ),
                })}
              </p>
            </header>
            {conversation.content_access === 'participant' ? null : (
              <Escalation conversation={conversation} />
            )}
            {conversation.content_access === 'none' ? null : (
              <Messages conversation={conversation} />
            )}
            {conversation.status === 'CLOSED' ? (
              <p className="rounded-md bg-neutral-100 p-4">{t('closedBody')}</p>
            ) : null}
            {conversation.can_send ? <Composer conversation={conversation} /> : null}
          </>
        )}
      </Loaded>
    </div>
  );
}

const BOTTOM_PX = 120;

function Messages({ conversation }: { conversation: Conversation }) {
  const t = useTranslations();
  const dayTitle = useDayTitle();
  const query = useMessages(conversation);
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const newestFirst = data?.pages.flatMap((page) => page.data);
  useMarkRead(conversation, newestFirst);

  // The newest message is at the end of the page. Older ones that arrive on top must not move the reader.
  const newest = newestFirst?.[0]?.id;
  const oldest = newestFirst?.at(-1)?.id;
  const seen = useRef<{ newest?: string | undefined; height: number }>({ height: 0 });
  const atEnd = useRef(true);
  useEffect(() => {
    const note = () => {
      const { scrollHeight } = document.documentElement;
      atEnd.current = scrollHeight - window.innerHeight - window.scrollY < BOTTOM_PX;
    };
    window.addEventListener('scroll', note, { passive: true });
    return () => window.removeEventListener('scroll', note);
  }, []);
  useLayoutEffect(() => {
    if (!newest) return;
    const { scrollHeight } = document.documentElement;
    const before = seen.current;
    if (before.newest !== newest) {
      if (atEnd.current || !before.newest) window.scrollTo(0, scrollHeight);
    } else {
      window.scrollBy(0, scrollHeight - before.height);
    }
    seen.current = { newest, height: scrollHeight };
  }, [newest, oldest]);

  const days = new Map<string, Message[]>();
  for (const message of [...(newestFirst ?? [])].reverse()) {
    const day = dayIn(DEFAULT_TIME_ZONE, message.sent_at);
    days.set(day, [...(days.get(day) ?? []), message]);
  }
  return (
    <>
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
      {hasNextPage ? (
        <Button
          variant="secondary"
          className="self-center"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('messages.older')}
        </Button>
      ) : null}
      <div role="log" aria-label={t('sections.messages')} className="flex flex-col gap-4">
        {newestFirst ? (
          newestFirst.length === 0 ? (
            <p className="text-secondary">{t('messages.nothingYet')}</p>
          ) : (
            [...days].map(([day, messages]) => (
              <section key={day} aria-labelledby={`day-${day}`} className="flex flex-col gap-3">
                <h2
                  id={`day-${day}`}
                  className="self-center rounded-full bg-neutral-100 px-3 py-1 text-body-sm font-medium"
                >
                  {dayTitle(day, DEFAULT_TIME_ZONE)}
                </h2>
                <ol className="flex flex-col gap-3">
                  {messages.map((message) => (
                    <Bubble key={message.id} message={message} conversation={conversation} />
                  ))}
                </ol>
              </section>
            ))
          )
        ) : error ? null : (
          <Skeleton className="h-kiosk-action w-full" />
        )}
      </div>
    </>
  );
}

/** What is on the screen was read. When telling the API fails, the next refresh tries again. */
function useMarkRead(conversation: Conversation, newestFirst: Message[] | undefined) {
  const api = useApi();
  const refresh = useRefreshMessages();
  const { id, parent, content_access, unread_count } = conversation;
  const { surface } = useViewer();
  const last = newestFirst?.find(
    ({ sender }) => (sender.id === parent.id) !== (surface === 'parent'),
  )?.id;
  const waiting = content_access === 'participant' && unread_count > 0 && last !== undefined;
  useEffect(() => {
    if (!waiting) return;
    api
      .request('post', '/conversations/{id}/read', { params: { id }, body: { message_id: last } })
      .then(refresh)
      .catch(() => undefined);
    // `api` and `refresh` do the same on every render.
  }, [waiting, last, id]);
}

function Bubble({ message, conversation }: { message: Message; conversation: Conversation }) {
  const t = useTranslations('messages');
  const locale = useLocale();
  const { surface } = useViewer();
  const now = useNow();
  const arrival = useArrival();
  const [asking, setAsking] = useState(false);
  const { sender, is_mine, body, status, sent_at, queued_until, recalled_at } = message;
  const fromParent = sender.id === conversation.parent.id;
  const ours = fromParent === (surface === 'parent');
  const recallable =
    is_mine && message.recallable_until !== null && Date.parse(message.recallable_until) > now;
  return (
    <li
      className={cn(
        'flex max-w-[85%] flex-col items-start gap-1 rounded-lg border p-3',
        ours
          ? 'self-end rounded-ee-sm border-primary-600 bg-primary-100'
          : 'self-start rounded-es-sm border-default bg-surface',
      )}
    >
      {is_mine ? (
        <span className="sr-only">{t('you')}</span>
      ) : (
        <bdi className="text-body-sm font-semibold">{sender.name}</bdi>
      )}
      {recalled_at || body === null ? (
        <p className="text-secondary italic">{t('recalled')}</p>
      ) : (
        <p dir="auto" className="w-full break-words whitespace-pre-line">
          {body}
        </p>
      )}
      <p className="flex flex-wrap items-center gap-x-2 text-body-sm text-secondary">
        <time dateTime={sent_at}>{formatTime(sent_at, locale)}</time>
        {is_mine && !recalled_at ? (
          status === 'QUEUED' && queued_until ? (
            <Mark icon={Clock}>{arrival(queued_until)}</Mark>
          ) : status === 'READ' ? (
            <Mark icon={CheckCheck}>{t('read')}</Mark>
          ) : (
            <Mark icon={Check}>{t('delivered')}</Mark>
          )
        ) : null}
      </p>
      {recallable && !recalled_at ? (
        <Button variant="ghost" icon={<Undo2 />} onClick={() => setAsking(true)}>
          {t('recall')}
        </Button>
      ) : null}
      {asking ? (
        <Recall
          conversationId={conversation.id}
          messageId={message.id}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </li>
  );
}

const Mark = ({ icon: Icon, children }: { icon: typeof Check; children: string }) => (
  <span className="inline-flex items-center gap-1">
    <Icon aria-hidden className="size-4" />
    {children}
  </span>
);

function Recall({
  conversationId,
  messageId,
  onClose,
}: {
  conversationId: string;
  messageId: string;
  onClose: () => void;
}) {
  const t = useTranslations('messages');
  const api = useApi();
  const refresh = useRefreshMessages();
  const recall = useMutation({
    mutationFn: () =>
      api.request('post', '/conversations/{id}/messages/{messageId}/recall', {
        params: { id: conversationId, messageId },
      }),
    onSuccess: () => {
      onClose();
      return refresh();
    },
    onError: () => void refresh(),
  });
  const late = recall.error instanceof ApiError && recall.error.code === 'STATE_TRANSITION_INVALID';
  return (
    <Confirm
      title={t('recallTitle')}
      body={t('recallBody')}
      action={t('recall')}
      pending={recall.isPending}
      failure={<Failure error={recall.error} message={late ? t('recallLate') : undefined} />}
      onConfirm={() => recall.mutate()}
      onClose={onClose}
    />
  );
}

function Composer({ conversation }: { conversation: Conversation }) {
  const t = useTranslations('messages');
  const { surface } = useViewer();
  const api = useApi();
  const refresh = useRefreshMessages();
  const arrival = useArrival();
  const [body, setBody] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  // The same id for the same text, so that a second press after a lost answer sends nothing twice.
  const sent = useRef({ id: '', body: '' });
  const send = useMutation({
    mutationFn: (text: string) => {
      if (sent.current.body !== text) sent.current = { id: crypto.randomUUID(), body: text };
      return api.request('post', '/conversations/{id}/messages', {
        params: { id: conversation.id },
        body: { client_message_id: sent.current.id, body: text },
      });
    },
    onSuccess: async ({ data }) => {
      sent.current = { id: '', body: '' };
      setBody('');
      if (data.queued_until) toast.success(arrival(data.queued_until));
      await refresh();
      window.scrollTo(0, document.documentElement.scrollHeight);
      field.current?.focus();
    },
    onError: () => void refresh(),
  });
  const text = body.trim();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (text && !send.isPending) send.mutate(text);
      }}
      className={cn(
        'sticky bottom-[calc(4.0625rem+env(safe-area-inset-bottom))] z-base -mx-4 -mb-4 flex flex-col gap-2 border-t border-default bg-surface p-4 shadow-3',
        'md:mx-0 md:rounded-t-lg md:border',
        surface === 'console' && 'lg:bottom-0',
      )}
    >
      <Failure error={send.error} />
      {conversation.delivers_at ? (
        <div className="flex flex-col items-start gap-1">
          <Badge tone="info" icon={Clock}>
            {arrival(conversation.delivers_at)}
          </Badge>
          <p className="text-body-sm text-secondary">{t('quietHours')}</p>
        </div>
      ) : null}
      <Textarea
        ref={field}
        label={t('write')}
        dir="auto"
        rows={2}
        maxLength={4000}
        value={body}
        readOnly={send.isPending}
        onChange={({ target }) => setBody(target.value)}
        className="[&_textarea]:field-sizing-content [&_textarea]:max-h-40"
      />
      <Button
        type="submit"
        icon={<Send className="rtl:-scale-x-100" />}
        className="min-h-touch-lg self-end"
        disabled={!text}
        loading={send.isPending}
      >
        {t('send')}
      </Button>
    </form>
  );
}

/** For an owner or a manager: no content without an incident, and then for one hour (FL-09). */
function Escalation({ conversation }: { conversation: Conversation }) {
  const t = useTranslations('messages');
  const locale = useLocale();
  const { can } = useViewer();
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState<string | null>(null);
  const opened = conversation.content_access === 'escalated';
  return (
    <section
      aria-label={t('privacy')}
      className={cn(
        'flex flex-col items-start gap-3 rounded-lg border p-4',
        opened ? 'border-warning-600 bg-warning-100' : 'border-default bg-surface',
      )}
    >
      {opened ? (
        <p className="flex items-start gap-3 font-medium">
          <Eye aria-hidden className="mt-1 size-5 shrink-0" />
          {until ? t('openUntil', { time: formatTime(until, locale) }) : t('openForNow')}
        </p>
      ) : (
        <>
          <p className="flex items-start gap-3">
            <EyeOff aria-hidden className="mt-1 size-5 shrink-0" />
            {t('contentClosed')}
          </p>
          <p className="text-body-sm text-secondary">
            {conversation.last_message_at
              ? t('lastMessage', { time: formatDateTime(conversation.last_message_at, locale) })
              : t('nothingYet')}
          </p>
          {can('incident:read') ? (
            <Button variant="secondary" onClick={() => setOpen(true)}>
              {t('escalate')}
            </Button>
          ) : null}
        </>
      )}
      {open ? (
        <Escalate conversation={conversation} onOpened={setUntil} onClose={() => setOpen(false)} />
      ) : null}
    </section>
  );
}

function Escalate({
  conversation,
  onOpened,
  onClose,
}: {
  conversation: Conversation;
  onOpened: (until: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshMessages();
  const { data, error, refetch } = useIncidents({ 'filter[child_id]': conversation.child.id });
  const incidents = data?.pages.flatMap((page) => page.data);
  const form = useForm({
    schema: conversationEscalateRequestSchema,
    send: (body: RequestBodyOf<'/conversations/{id}/escalate', 'post'>) =>
      api.request('post', '/conversations/{id}/escalate', {
        params: { id: conversation.id },
        body,
      }),
    onDone: (answer) => {
      if (answer) onOpened(answer.data.expires_at);
      onClose();
      void refresh();
    },
  });
  const required = t('common.required');
  return (
    <Sheet title={t('messages.escalate')} onClose={onClose}>
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
      {incidents?.length === 0 ? (
        <p>{t('messages.noIncident')}</p>
      ) : incidents ? (
        <form {...form.handlers} noValidate className="flex flex-col gap-4">
          <Failure error={form.failure} />
          <p className="rounded-md bg-warning-100 p-3">{t('messages.escalateBody')}</p>
          <Select
            label={t('messages.incident')}
            name="/incident_id"
            requiredText={required}
            error={form.messageFor('/incident_id')}
          >
            <option value="">{t('common.choose')}</option>
            {incidents.map(({ id, type, severity, occurred_at }) => (
              <option key={id} value={id}>
                {[
                  t(`incidents.types.${type}`),
                  STATUS.IncidentSeverity[severity][locale],
                  formatDateTime(occurred_at, locale),
                ].join(' · ')}
              </option>
            ))}
          </Select>
          <Textarea
            label={t('messages.reason')}
            helper={t('messages.reasonHelp')}
            name="/reason"
            dir="auto"
            maxLength={500}
            requiredText={required}
            error={form.messageFor('/reason')}
          />
          <Button type="submit" loading={form.pending}>
            {t('messages.openContent')}
          </Button>
        </form>
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
    </Sheet>
  );
}
