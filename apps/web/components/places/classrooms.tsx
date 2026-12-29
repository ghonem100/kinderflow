'use client';

import { formatNumber } from '@kf/i18n';
import { Badge, Button, Skeleton, StatusBadge } from '@kf/ui';
import { Plus, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { BackLink, Panel, TextLink } from '@/components/billing/parts';
import { AlertChips } from '@/components/children/alerts';
import { useAge, useMonths, usePlaces } from '@/components/children/data';
import { Avatar } from '@/components/children/media';
import { Card, Facts, Loaded } from '@/components/children/section';
import { useViewer } from '@/components/roles';
import { recordHref } from '@/lib/surfaces';
import { useClassroom, useClassroomRoster, type Branch, type Classroom } from './data';
import { BranchSheet, ClassroomSheet, PlaceStep } from './forms';

/** The classrooms of every branch the person runs. Most managers run one. */
export function Classrooms() {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const { branches, error, retry } = usePlaces();
  const [editing, setEditing] = useState<string | null>(null);
  const open = branches?.filter(({ status }) => status === 'ACTIVE');
  const edited = open?.find(({ id }) => id === editing);
  return (
    <>
      <h1 className="mb-6 text-h1 font-semibold">{t('sections.classrooms')}</h1>
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={retry} />
        </div>
      ) : null}
      {open ? (
        open.length === 0 ? (
          <p className="text-secondary">{t('places.noBranches')}</p>
        ) : (
          <div className="flex flex-col gap-8">
            {open.map((branch) => (
              <section key={branch.id} aria-labelledby={`branch-${branch.id}`}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 id={`branch-${branch.id}`} className="text-h2 font-semibold">
                    <bdi>{branch.name[locale]}</bdi>
                  </h2>
                  {can('branch:update') ? (
                    <Button variant="ghost" onClick={() => setEditing(branch.id)}>
                      {t('places.editBranch')}
                    </Button>
                  ) : null}
                </div>
                <BranchRooms branch={branch} />
              </section>
            ))}
          </div>
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {edited ? <BranchSheet branch={edited} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** The classrooms of one branch, with a way to add one. */
export function BranchRooms({ branch: { id, status } }: { branch: Branch }) {
  const t = useTranslations('places');
  const { can } = useViewer();
  const { classrooms, error, retry } = usePlaces();
  const [adding, setAdding] = useState(false);
  const rooms = classrooms?.filter(({ branch_id }) => branch_id === id);
  const archived = rooms?.filter((room) => room.status === 'ARCHIVED') ?? [];
  const open = rooms?.filter((room) => room.status !== 'ARCHIVED');
  if (!open) {
    return error ? (
      <ApiErrorCard error={error} onRetry={retry} />
    ) : (
      <Skeleton className="h-kiosk-action w-full" />
    );
  }
  return (
    <div className="flex flex-col items-start gap-4">
      {open.length === 0 ? (
        <p className="text-secondary">{t('noRooms')}</p>
      ) : (
        <ul className="grid w-full gap-4 md:grid-cols-2 xl:grid-cols-3">
          {open.map((room) => (
            <RoomCard key={room.id} room={room} />
          ))}
        </ul>
      )}
      {status === 'ACTIVE' && can('classroom:create') ? (
        <Button variant="secondary" icon={<Plus />} onClick={() => setAdding(true)}>
          {t('addRoom')}
        </Button>
      ) : null}
      {archived.length > 0 ? <ArchivedRooms rooms={archived} /> : null}
      {adding ? <ClassroomSheet branchId={id} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function ArchivedRooms({ rooms }: { rooms: readonly Classroom[] }) {
  const t = useTranslations('places');
  const locale = useLocale();
  const { surface } = useViewer();
  return (
    <details className="w-full">
      <summary className="focus-ring min-h-touch cursor-pointer content-center rounded-sm font-medium text-primary-600">
        {t('archivedRooms', { count: rooms.length })}
      </summary>
      <ul>
        {rooms.map(({ id, name }) => (
          <li key={id}>
            <TextLink href={recordHref(surface, 'classrooms', id)}>
              <bdi>{name[locale]}</bdi>
            </TextLink>
          </li>
        ))}
      </ul>
    </details>
  );
}

function RoomCard({ room }: { room: Classroom }) {
  const t = useTranslations('places');
  const locale = useLocale();
  const { surface } = useViewer();
  const roster = useClassroomRoster(room.id);
  const { id, name, status, capacity } = room;
  const number = (value: number) => formatNumber(value, locale);
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-h3 font-semibold">
          <TextLink href={recordHref(surface, 'classrooms', id)}>
            <bdi>{name[locale]}</bdi>
          </TextLink>
        </h3>
        {status === 'DRAFT' ? (
          <StatusBadge of="ClassroomStatus" value={status} locale={locale} />
        ) : null}
      </div>
      <Facts
        rows={[
          [
            t('childrenIn'),
            roster.data
              ? t('ofCapacity', {
                  count: number(roster.data.children.length),
                  capacity: number(capacity),
                })
              : roster.error
                ? '—'
                : '…',
          ],
          [t('ages'), <Ages key="ages" room={room} />],
          [
            t('teachers'),
            roster.data ? (
              roster.data.staff.length === 0 ? (
                t('noTeachers')
              ) : (
                <Names names={roster.data.staff.map(({ display_name }) => display_name)} />
              )
            ) : roster.error ? (
              '—'
            ) : (
              '…'
            ),
          ],
        ]}
      />
    </Card>
  );
}

const Names = ({ names }: { names: readonly string[] }) => (
  <ul>
    {names.map((name, index) => (
      <li key={index}>
        <bdi>{name}</bdi>
      </li>
    ))}
  </ul>
);

function Ages({ room: { age_range } }: { room: Classroom }) {
  const t = useTranslations('places');
  const text = useMonths();
  return t('ageRange', {
    min: age_range.min_months,
    from: text(age_range.min_months),
    to: text(age_range.max_months),
  });
}

/** One classroom: who teaches in it, and which children it has. */
export function ClassroomPage({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { is } = useViewer();
  const { branches } = usePlaces();
  const query = useClassroom(id);
  // An owner comes from the branch, a manager from the list of classrooms.
  const branch = is('OWNER') && branches?.find((row) => row.id === query.data?.branch_id);
  return (
    <div className="flex flex-col gap-6">
      {branch ? (
        <BackLink href={recordHref('console', 'branches', branch.id)}>
          <bdi>{branch.name[locale]}</bdi>
        </BackLink>
      ) : (
        <BackLink href="/console/classrooms">{t('sections.classrooms')}</BackLink>
      )}
      <Loaded query={query}>{(room) => <ClassroomRecord room={room} />}</Loaded>
    </div>
  );
}

function ClassroomRecord({ room }: { room: Classroom }) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const { branchName } = usePlaces();
  const [open, setOpen] = useState<'edit' | 'open-room' | 'archive-room' | null>(null);
  const close = () => setOpen(null);
  const { id, name, status, capacity, branch_id } = room;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-h1 font-semibold">
          <bdi>{name[locale]}</bdi>
        </h1>
        <StatusBadge of="ClassroomStatus" value={status} locale={locale} />
        {status === 'ARCHIVED' ? null : (
          <div className="ms-auto flex flex-wrap gap-3">
            {status === 'DRAFT' && can('classroom:update') ? (
              <Button onClick={() => setOpen('open-room')}>{t('places.open-room.action')}</Button>
            ) : null}
            {can('classroom:update') ? (
              <Button variant="secondary" onClick={() => setOpen('edit')}>
                {t('common.edit')}
              </Button>
            ) : null}
            {can('classroom:archive') ? (
              <Button variant="ghost" onClick={() => setOpen('archive-room')}>
                {t('places.archive')}
              </Button>
            ) : null}
          </div>
        )}
      </div>
      <Panel title={t('places.aboutRoom')}>
        <Facts
          rows={[
            [t('fields.nameAr'), <bdi key="ar">{name.ar}</bdi>],
            [t('fields.nameEn'), <bdi key="en">{name.en}</bdi>],
            [t('fields.branch'), <bdi key="b">{branchName(branch_id)}</bdi>],
            [t('places.ages'), <Ages key="ages" room={room} />],
            [t('places.capacity'), formatNumber(capacity, locale)],
          ]}
        />
      </Panel>
      <People id={id} />
      {open === 'edit' ? <ClassroomSheet room={room} onClose={close} /> : null}
      {open === 'open-room' || open === 'archive-room' ? (
        <PlaceStep kind={open} place={room} onClose={close} />
      ) : null}
    </>
  );
}

function People({ id }: { id: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const age = useAge();
  const { surface } = useViewer();
  const roster = useClassroomRoster(id);
  const number = (value: number) => formatNumber(value, locale);
  return (
    <Loaded query={roster}>
      {({ staff, children, capacity, ratio }) => (
        <>
          <Panel title={t('places.teachers')}>
            {staff.length === 0 ? (
              <p className="text-secondary">{t('places.noTeachersHelp')}</p>
            ) : (
              <ul>
                {staff.map(({ user_id, display_name }) => (
                  <li key={user_id}>
                    <TextLink href={recordHref(surface, 'staff', user_id)}>
                      <bdi>{display_name}</bdi>
                    </TextLink>
                  </li>
                ))}
              </ul>
            )}
            <TextLink href={`/${surface}/staff`}>{t('places.toStaff')}</TextLink>
          </Panel>
          <Panel title={t('sections.children')}>
            <p className="flex flex-wrap items-center gap-3">
              {t('places.ofCapacity', {
                count: number(children.length),
                capacity: number(capacity),
              })}
              {ratio ? (
                <Badge tone="info" icon={Users}>
                  {t('places.hereNow', { count: ratio.children_present })}
                </Badge>
              ) : null}
            </p>
            {children.length === 0 ? (
              <p className="text-secondary">{t('places.noChildren')}</p>
            ) : (
              <ul className="divide-y divide-default">
                {children.map(({ child_id, name, date_of_birth, photo_thumb_url, alerts }) => (
                  <li key={child_id} className="flex items-start gap-3 py-3">
                    <Avatar name={name[locale]} thumb={photo_thumb_url} />
                    <div className="flex min-w-0 flex-col items-start gap-1">
                      <TextLink href={recordHref(surface, 'children', child_id)}>
                        <bdi>{name[locale]}</bdi>
                      </TextLink>
                      <span className="text-body-sm text-secondary">{age(date_of_birth)}</span>
                      <AlertChips alerts={alerts} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </Loaded>
  );
}
