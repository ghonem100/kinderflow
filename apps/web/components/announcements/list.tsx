'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, Button } from '@kf/ui';
import { Megaphone, PencilLine } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Card } from '@/components/children/section';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Tabs } from '@/components/tabs';
import { isolate } from '@/lib/isolate';
import { recordHref } from '@/lib/surfaces';
import { directionOf, useAnnouncements, useAudience, useShown, type Announcement } from './data';
import { WriteAnnouncement } from './form';

/**
 * What the nursery told its families. A teacher only writes here: what they wrote is
 * the manager's to publish, and the API shows them no list.
 */
export function Announcements() {
  const t = useTranslations();
  const { can } = useViewer();
  const [writing, setWriting] = useState(false);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.announcements')}</h1>
        {can('announcement:create') ? (
          <Button icon={<Megaphone />} onClick={() => setWriting(true)}>
            {t('announcements.write')}
          </Button>
        ) : null}
      </div>
      {can('announcement:read') ? null : (
        <p className="max-w-form text-secondary">{t('announcements.teacherIntro')}</p>
      )}
      {can('announcement:approve') ? (
        <Tabs
          label={t('sections.announcements')}
          tabs={(['published', 'drafts'] as const).map((id) => ({
            id,
            label: t(`announcements.tabs.${id}`),
          }))}
        >
          {(tab) => <List key={tab} status={tab === 'drafts' ? 'DRAFT' : 'PUBLISHED'} />}
        </Tabs>
      ) : can('announcement:read') ? (
        <List status="PUBLISHED" />
      ) : null}
      {writing ? <WriteAnnouncement onClose={() => setWriting(false)} /> : null}
    </>
  );
}

function List({ status }: { status: Announcement['status'] }) {
  const t = useTranslations('announcements');
  const query = useAnnouncements(status);
  return (
    <PagedList query={query} empty={t(`empty.${status}`)}>
      {(announcement) => <AnnouncementCard key={announcement.id} announcement={announcement} />}
    </PagedList>
  );
}

function AnnouncementCard({ announcement }: { announcement: Announcement }) {
  const t = useTranslations('announcements');
  const locale = useLocale();
  const { surface } = useViewer();
  const { language, title, body } = useShown()(announcement.content);
  const audience = useAudience();
  const { id, status, author, published_at, created_at, follows_id } = announcement;
  return (
    <Card>
      <div className="relative flex flex-col items-start gap-2">
        <h2 className="text-h3 font-semibold">
          <Link
            href={recordHref(surface, 'announcements', id)}
            className="focus-ring rounded-sm after:absolute after:inset-0"
          >
            <bdi lang={language}>{title}</bdi>
          </Link>
        </h2>
        {status === 'DRAFT' ? (
          <Badge tone="warning" icon={PencilLine}>
            {t('draft')}
          </Badge>
        ) : null}
        {follows_id ? <p className="text-body-sm font-medium">{t('corrects')}</p> : null}
        <p lang={language} dir={directionOf(language)} className="line-clamp-2 w-full">
          {body}
        </p>
        <p className="text-body-sm text-secondary">
          {[
            formatDateTime(published_at ?? created_at, locale),
            ...(surface === 'parent' ? [] : [audience(announcement.audience)]),
            ...(author ? [isolate(author.name)] : []),
          ].join(' · ')}
        </p>
      </div>
    </Card>
  );
}

/** Drafts among the things that wait for a decision (Design §06). Nothing when there are none. */
export function AnnouncementRequests() {
  const t = useTranslations('announcements');
  const query = useAnnouncements('DRAFT');
  if (query.data?.pages[0]?.data.length === 0) return null;
  return (
    <section className="mb-8">
      <h2 className="text-h2 font-semibold">{t('tabs.drafts')}</h2>
      <p className="mt-1 mb-4 text-secondary">{t('approveIntro')}</p>
      <PagedList query={query} empty={null}>
        {(announcement) => <AnnouncementCard key={announcement.id} announcement={announcement} />}
      </PagedList>
    </section>
  );
}
