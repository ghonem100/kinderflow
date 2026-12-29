'use client';

import { formatDate } from '@kf/i18n';
import { Button, StatusBadge } from '@kf/ui';
import { QrCode } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ChildFees } from '@/components/billing/child-fees';
import { ChildIncidents } from '@/components/incidents/list';
import { useViewer } from '@/components/roles';
import { Tabs } from '@/components/tabs';
import { AlertChips } from './alerts';
import { ChildCard } from './child-card';
import { EditChild, WithdrawChild } from './child-forms';
import { Consents } from './consents';
import { useAge, useChild, usePlaceOf, type Child } from './data';
import { Documents } from './documents';
import { Guardians } from './guardians';
import { Avatar, PhotoStatus } from './media';
import { Medical } from './medical';
import { Medications } from './medications';
import { Pickups } from './pickups';
import { Facts, Loaded } from './section';

const TABS = [
  ['profile', 'child:read'],
  ['guardians', 'guardian:read'],
  ['pickups', 'pickup:read'],
  ['medical', 'medical:read'],
  ['medications', 'med-auth:read'],
  ['consents', 'consent:read'],
  ['incidents', 'incident:read'],
  ['documents', 'document:read'],
  ['fees', 'fee-assignment:read'],
] as const;

const hasLeft = ({ status }: Child) =>
  status === 'WITHDRAWN' || status === 'ARCHIVED_RETENTION' || status === 'PURGED';

/** One child, with the parts of the record that the person's role may read (Design §05). */
export function ChildProfile({ id }: { id: string }) {
  const t = useTranslations('children');
  const locale = useLocale();
  const { can, surface } = useViewer();
  const child = useChild(id);
  const tabs = TABS.filter(
    // A family has a page of its own for money.
    ([tab, code]) => can(code) && !(surface === 'parent' && tab === 'fees'),
  ).map(([tab]) => ({
    id: tab,
    // The API shows a parent only themself among the guardians.
    label: t(surface === 'parent' && tab === 'guardians' ? 'tabs.myDetails' : `tabs.${tab}`),
  }));
  return (
    <Loaded query={child}>
      {(data) => (
        <>
          <Header child={data} />
          <Tabs label={t('details')} tabs={tabs}>
            {(tab) =>
              ({
                profile: () => <Profile child={data} />,
                guardians: () => <Guardians childId={id} />,
                pickups: () => <Pickups childId={id} />,
                medical: () => <Medical childId={id} />,
                medications: () => <Medications childId={id} />,
                consents: () => <Consents childId={id} />,
                incidents: () => <ChildIncidents child={data} />,
                documents: () => <Documents childId={id} />,
                fees: () => <ChildFees childId={id} name={data.name[locale]} />,
              })[tab]()
            }
          </Tabs>
        </>
      )}
    </Loaded>
  );
}

function Header({ child }: { child: Child }) {
  const t = useTranslations('children');
  const locale = useLocale();
  const age = useAge();
  const { branch, classroom } = usePlaceOf(child);
  const { can } = useViewer();
  const [open, setOpen] = useState<'card' | 'edit' | 'withdraw' | null>(null);
  const { photo_media_id: photo, photo_thumb_url: thumb } =
    'photo_media_id' in child ? child : { photo_media_id: null, photo_thumb_url: null };
  const other = locale === 'ar' ? 'en' : 'ar';
  const place = [branch, classroom].filter((name) => name && name !== '…');
  const editable = child.view === 'full' && !hasLeft(child) ? child : null;

  return (
    <header className="mb-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar name={child.name[locale]} thumb={thumb} mediaId={photo} size="xl" />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h1 className="text-h1 font-semibold">
            <bdi>{child.name[locale]}</bdi>
          </h1>
          <p lang={other} className="text-secondary">
            <bdi>{child.name[other]}</bdi>
          </p>
          <p className="text-secondary">
            {[...('date_of_birth' in child ? [age(child.date_of_birth)] : []), ...place].join(
              ' · ',
            )}
          </p>
          <StatusBadge of="ChildStatus" value={child.status} locale={locale} className="mt-1" />
        </div>
        {(child.view === 'full' || child.view === 'family') && !hasLeft(child) ? (
          <Button variant="secondary" icon={<QrCode />} onClick={() => setOpen('card')}>
            {t('card')}
          </Button>
        ) : null}
        {editable && can('child:update') ? (
          <Button variant="secondary" onClick={() => setOpen('edit')}>
            {t('edit')}
          </Button>
        ) : null}
        {editable && can('child:archive') ? (
          <Button variant="ghost" onClick={() => setOpen('withdraw')}>
            {t('withdraw')}
          </Button>
        ) : null}
      </div>
      {open === 'card' ? <ChildCard child={child} onClose={() => setOpen(null)} /> : null}
      <PhotoStatus mediaId={thumb ? null : photo} />
      {'alerts' in child ? <AlertChips alerts={child.alerts} /> : null}
      {child.view === 'full' && child.withdrawn_on ? (
        <div className="rounded-md bg-warning-100 p-4">
          <p className="font-medium">
            {t('withdrawnBanner', { date: formatDate(child.withdrawn_on, locale) })}
          </p>
          {child.withdrawal_reason ? <p dir="auto">{child.withdrawal_reason}</p> : null}
          {child.retention_until ? (
            <p>{t('retention', { date: formatDate(child.retention_until, locale) })}</p>
          ) : null}
        </div>
      ) : null}
      {open === 'edit' && editable ? (
        <EditChild child={editable} onClose={() => setOpen(null)} />
      ) : null}
      {open === 'withdraw' && editable ? (
        <WithdrawChild child={editable} onClose={() => setOpen(null)} />
      ) : null}
    </header>
  );
}

function Profile({ child }: { child: Child }) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const { branch, classroom } = usePlaceOf(child);
  const date = (value: string | null) => (value ? formatDate(value, locale) : '—');
  return (
    <Facts
      rows={[
        [t('fields.nameAr'), <bdi key="ar">{child.name.ar}</bdi>],
        [t('fields.nameEn'), <bdi key="en">{child.name.en}</bdi>],
        ...('date_of_birth' in child
          ? ([[t('fields.dateOfBirth'), date(child.date_of_birth)]] as const)
          : []),
        ...(can('branch:read') || child.view === 'family'
          ? ([[t('fields.branch'), <bdi key="b">{branch}</bdi>]] as const)
          : []),
        [t('fields.classroom'), <bdi key="c">{classroom ?? t('fields.noClassroom')}</bdi>],
        ...('enrolled_on' in child
          ? ([[t('children.enrolledOn'), date(child.enrolled_on)]] as const)
          : []),
        ...(child.view === 'full' && child.placement_override_reason
          ? ([[t('children.overrideReason'), child.placement_override_reason]] as const)
          : []),
      ]}
    />
  );
}
