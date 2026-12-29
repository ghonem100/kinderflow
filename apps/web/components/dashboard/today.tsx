'use client';

import { formatNumber, formatTime } from '@kf/i18n';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useBranchZone } from '@/components/attendance/manager/data';
import { Panel, TextLink } from '@/components/billing/parts';
import { usePlaces } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { DataTable } from '@/components/data-table';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';

const EVERY_MS = 60_000;

/** Who is in the building now, room by room, for each branch of the manager. */
export function PresenceToday() {
  const { branches } = usePlaces();
  return branches?.map(({ id, name }) => <BranchToday key={id} id={id} name={name} />);
}

function BranchToday({ id, name }: { id: string; name: { ar: string; en: string } }) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const api = useApi();
  const timeZone = useBranchZone()(id);
  const presence = useQuery({
    // Under attendance, so that a decision about an event refreshes it.
    queryKey: queryKey('console', 'attendance', { list: 'presence', branch: id }),
    queryFn: ({ signal }) =>
      api.request('get', '/branches/{id}/presence', { params: { id }, signal }),
    select: ({ data }) => data,
    refetchInterval: EVERY_MS,
  });
  const number = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 1 });
  return (
    <Panel title={t('presentIn', { branch: name[locale] })}>
      <Loaded query={presence}>
        {({ children_present, late_pickups_today, classrooms, generated_at }) => (
          <>
            <Facts
              rows={[
                [
                  t('presentNow'),
                  <span key="p" className="tabular text-h2">
                    {t('of', {
                      count: number(children_present),
                      total: number(
                        classrooms.reduce(
                          (sum, { children_enrolled }) => sum + children_enrolled,
                          0,
                        ),
                      ),
                    })}
                  </span>,
                ],
                [
                  t('latePickups'),
                  <span key="l" className="tabular text-h2">
                    {number(late_pickups_today)}
                  </span>,
                ],
              ]}
            />
            {classrooms.length > 0 ? (
              <DataTable
                caption={t('rooms')}
                rows={classrooms}
                rowKey={({ classroom_id }) => classroom_id ?? 'none'}
                columns={[
                  {
                    id: 'room',
                    label: t('room'),
                    cell: ({ name: room }) => <bdi>{room?.[locale] ?? t('noRoom')}</bdi>,
                  },
                  {
                    id: 'present',
                    label: t('presentNow'),
                    numeric: true,
                    cell: ({ children_present: count, children_enrolled: total }) =>
                      t('of', { count: number(count), total: number(total) }),
                  },
                  {
                    id: 'staff',
                    label: t('perStaff'),
                    numeric: true,
                    cell: ({ children_per_staff: ratio }) =>
                      ratio === null ? t('noStaff') : number(ratio),
                  },
                ]}
              />
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <TextLink href="/console/attendance?tab=days">{t('openAttendance')}</TextLink>
              <p className="text-body-sm text-secondary">
                {t('at', { time: formatTime(generated_at, locale, { timeZone }) })}
              </p>
            </div>
          </>
        )}
      </Loaded>
    </Panel>
  );
}
