'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, Button, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { ChevronLeft, CircleCheck, PencilLine } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { versionTag } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Confirm } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { isolate } from '@/lib/isolate';
import { recordHref } from '@/lib/surfaces';
import {
  directionOf,
  useAnnouncement,
  useAudience,
  useRefreshAnnouncements,
  useShown,
  type Announcement,
} from './data';
import { EditAnnouncement, WriteAnnouncement } from './form';

export function AnnouncementRecord({ id }: { id: string }) {
  const t = useTranslations('announcements');
  const { surface } = useViewer();
  const query = useAnnouncement(id);
  return (
    <div className="flex max-w-form flex-col gap-6">
      <Link
        href={`/${surface}/announcements`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('back')}
      </Link>
      <Loaded query={query}>
        {(announcement) => (
          <Record announcement={announcement} reload={() => void query.refetch()} />
        )}
      </Loaded>
    </div>
  );
}

function Record({ announcement, reload }: { announcement: Announcement; reload: () => void }) {
  const t = useTranslations('announcements');
  const locale = useLocale();
  const { surface, can } = useViewer();
  const audience = useAudience();
  const { language } = useShown()(announcement.content);
  const [open, setOpen] = useState<'edit' | 'publish' | 'delete' | 'correct' | null>(null);
  const close = () => setOpen(null);
  const { status, content, author, published_at, created_at, follows_id } = announcement;
  const draft = status === 'DRAFT';
  // A family reads one language. Whoever answers for the text reads every one of them.
  const languages =
    surface === 'parent' ? [language] : (['ar', 'en'] as const).filter((one) => content[one]);
  return (
    <>
      {languages.map((one, index) => {
        const Title = index === 0 ? 'h1' : 'h2';
        return (
          <article key={one} lang={one} dir={directionOf(one)} className="flex flex-col gap-3">
            <Title className="text-h1 font-semibold">{content[one]?.title}</Title>
            <p className="whitespace-pre-line">{content[one]?.body}</p>
          </article>
        );
      })}
      <div className="flex flex-col items-start gap-2 text-secondary">
        {surface === 'parent' ? null : (
          <Badge tone={draft ? 'warning' : 'success'} icon={draft ? PencilLine : CircleCheck}>
            {t(draft ? 'draft' : 'published')}
          </Badge>
        )}
        <p>{formatDateTime(published_at ?? created_at, locale)}</p>
        {surface === 'parent' ? null : <p>{audience(announcement.audience)}</p>}
        {author ? <p>{t('by', { name: isolate(author.name) })}</p> : null}
        {follows_id ? (
          <Link
            href={recordHref(surface, 'announcements', follows_id)}
            className="focus-ring inline-flex min-h-touch items-center rounded-md font-medium text-primary-600 underline underline-offset-4"
          >
            {t('corrects')}
          </Link>
        ) : null}
      </div>
      {draft ? (
        <>
          {languages.length === 1 ? (
            <p className="rounded-md bg-warning-100 p-3">{t(`only.${languages[0]!}`)}</p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {can('announcement:approve') ? (
              <Button className="min-h-touch-lg" onClick={() => setOpen('publish')}>
                {t('publish')}
              </Button>
            ) : null}
            {can('announcement:update') ? (
              <Button
                variant="secondary"
                className="min-h-touch-lg"
                onClick={() => setOpen('edit')}
              >
                {t('edit')}
              </Button>
            ) : null}
            {can('announcement:delete') ? (
              <Button
                variant="secondary"
                className="min-h-touch-lg"
                onClick={() => setOpen('delete')}
              >
                {t('delete')}
              </Button>
            ) : null}
          </div>
        </>
      ) : can('announcement:create') ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-secondary">{t('final')}</p>
          <Button variant="secondary" onClick={() => setOpen('correct')}>
            {t('correct')}
          </Button>
        </div>
      ) : null}

      {open === 'edit' ? <EditAnnouncement announcement={announcement} onClose={close} /> : null}
      {open === 'correct' ? <WriteAnnouncement corrects={announcement} onClose={close} /> : null}
      {open === 'publish' ? (
        <Publish announcement={announcement} reload={reload} onClose={close} />
      ) : null}
      {open === 'delete' ? <Delete announcement={announcement} onClose={close} /> : null}
    </>
  );
}

function Publish({
  announcement: { id, version, audience },
  reload,
  onClose,
}: {
  announcement: Announcement;
  reload: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('announcements');
  const api = useApi();
  const refresh = useRefreshAnnouncements();
  const describe = useAudience();
  const publish = useMutation({
    mutationFn: () =>
      api.request('post', '/announcements/{id}/publish', {
        params: { id },
        ifMatch: versionTag(version),
      }),
    onSuccess: () => {
      toast.success(t('publishedToast'));
      onClose();
      void refresh();
    },
    // Somebody may have changed the text: it is read again before another try.
    onError: reload,
  });
  return (
    <Confirm
      destructive={false}
      title={t('publishTitle')}
      body={t('publishBody', { audience: describe(audience) })}
      action={t('publish')}
      pending={publish.isPending}
      failure={<Failure error={publish.error} />}
      onConfirm={() => publish.mutate()}
      onClose={onClose}
    />
  );
}

function Delete({
  announcement: { id },
  onClose,
}: {
  announcement: Announcement;
  onClose: () => void;
}) {
  const t = useTranslations('announcements');
  const api = useApi();
  const router = useRouter();
  const { surface } = useViewer();
  const refresh = useRefreshAnnouncements();
  const remove = useMutation({
    mutationFn: () => api.request('delete', '/announcements/{id}', { params: { id } }),
    onSuccess: () => {
      toast.success(t('deleted'));
      router.push(`/${surface}/announcements`);
      void refresh();
    },
  });
  return (
    <Confirm
      title={t('deleteTitle')}
      body={t('deleteBody')}
      action={t('delete')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
