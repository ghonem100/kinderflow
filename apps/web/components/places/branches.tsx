'use client';

import { formatNumber } from '@kf/i18n';
import { Button, Skeleton, StatusBadge } from '@kf/ui';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { BackLink, Panel, TextLink } from '@/components/billing/parts';
import { usePlaces } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { DataTable } from '@/components/data-table';
import { useViewer } from '@/components/roles';
import { recordHref } from '@/lib/surfaces';
import { BranchRooms } from './classrooms';
import { useBranch, type Branch } from './data';
import { BranchSheet, PlaceStep } from './forms';

/** Every branch of the nursery, the open ones first. */
export function Branches() {
  const t = useTranslations();
  const { can } = useViewer();
  const { branches, classrooms, error, retry } = usePlaces();
  const [adding, setAdding] = useState(false);
  const archived = branches?.filter(({ status }) => status === 'ARCHIVED') ?? [];
  const open = branches?.filter(({ status }) => status !== 'ARCHIVED');
  const roomsIn = (id: string) =>
    classrooms?.filter(({ branch_id, status }) => branch_id === id && status !== 'ARCHIVED').length;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.branches')}</h1>
        {can('branch:create') ? (
          <Button icon={<Plus />} onClick={() => setAdding(true)}>
            {t('places.addBranch')}
          </Button>
        ) : null}
      </div>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={retry} />
        </div>
      ) : null}
      {open ? (
        open.length === 0 ? (
          <p className="text-secondary">{t('places.noBranches')}</p>
        ) : (
          <BranchTable caption={t('sections.branches')} rows={open} roomsIn={roomsIn} />
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {archived.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-4 text-h2 font-semibold">{t('places.archived')}</h2>
          <BranchTable caption={t('places.archived')} rows={archived} roomsIn={roomsIn} />
        </section>
      ) : null}
      {adding ? <BranchSheet onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function BranchTable({
  caption,
  rows,
  roomsIn,
}: {
  caption: string;
  rows: readonly Branch[];
  roomsIn: (id: string) => number | undefined;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { surface } = useViewer();
  return (
    <DataTable
      caption={caption}
      rows={rows}
      rowKey={({ id }) => id}
      columns={[
        {
          id: 'name',
          label: t('children.name'),
          cell: ({ id, name }) => (
            <TextLink href={recordHref(surface, 'branches', id)}>
              <bdi>{name[locale]}</bdi>
            </TextLink>
          ),
        },
        {
          id: 'rooms',
          label: t('sections.classrooms'),
          numeric: true,
          cell: ({ id }) => {
            const count = roomsIn(id);
            return count === undefined ? '…' : formatNumber(count, locale);
          },
        },
        {
          id: 'closing',
          label: t('places.closing'),
          cell: ({ closing_time }) => <bdi className="tabular">{closing_time}</bdi>,
        },
        {
          id: 'phone',
          label: t('places.phone'),
          cell: ({ phone }) => <bdi dir="ltr">{phone ?? '—'}</bdi>,
        },
        {
          id: 'status',
          label: t('fields.status'),
          cell: ({ status }) => <StatusBadge of="BranchStatus" value={status} locale={locale} />,
        },
      ]}
    />
  );
}

/** One branch: what it is, and the classrooms in it. */
export function BranchPage({ id }: { id: string }) {
  const t = useTranslations();
  const query = useBranch(id);
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/console/branches">{t('sections.branches')}</BackLink>
      <Loaded query={query}>{(branch) => <BranchRecord branch={branch} />}</Loaded>
    </div>
  );
}

function BranchRecord({ branch }: { branch: Branch }) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const [open, setOpen] = useState<'edit' | 'archive' | null>(null);
  const close = () => setOpen(null);
  const { id, name, status, closing_time, late_pickup_grace_minutes, phone, address } = branch;
  const active = status === 'ACTIVE';
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-h1 font-semibold">
          <bdi>{name[locale]}</bdi>
        </h1>
        <StatusBadge of="BranchStatus" value={status} locale={locale} />
        <div className="ms-auto flex flex-wrap gap-3">
          {active && can('branch:update') ? (
            <Button variant="secondary" onClick={() => setOpen('edit')}>
              {t('common.edit')}
            </Button>
          ) : null}
          {active && can('branch:archive') ? (
            <Button variant="ghost" onClick={() => setOpen('archive')}>
              {t('places.archive')}
            </Button>
          ) : null}
        </div>
      </div>
      <Panel title={t('places.about')}>
        <Facts
          rows={[
            [t('fields.nameAr'), <bdi key="ar">{name.ar}</bdi>],
            [t('fields.nameEn'), <bdi key="en">{name.en}</bdi>],
            [
              t('places.closing'),
              <bdi key="c" className="tabular">
                {closing_time}
              </bdi>,
            ],
            [t('places.grace'), t('places.minutes', { count: late_pickup_grace_minutes })],
            [
              t('places.phone'),
              <bdi key="p" dir="ltr">
                {phone ?? '—'}
              </bdi>,
            ],
            [t('places.address'), <bdi key="a">{address ?? '—'}</bdi>],
          ]}
        />
        <TextLink href={`/console/analytics?branch=${id}`}>{t('places.figures')}</TextLink>
      </Panel>
      <section>
        <h2 className="mb-4 text-h2 font-semibold">{t('sections.classrooms')}</h2>
        <BranchRooms branch={branch} />
      </section>
      {open === 'edit' ? <BranchSheet branch={branch} onClose={close} /> : null}
      {open === 'archive' ? (
        <PlaceStep kind="archive-branch" place={branch} onClose={close} />
      ) : null}
    </>
  );
}
