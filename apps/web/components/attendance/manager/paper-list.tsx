'use client';

import { formatDateTime, formatDay } from '@kf/i18n';
import { Button, Select } from '@kf/ui';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { AlertBadge } from '@/components/children/alerts';
import { usePlaces } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { useApi } from '@/lib/api/provider';
import type { SyncState } from '@/lib/attendance/types';
import { mayCollect } from '@/lib/attendance/view';
import { authState } from '@/lib/auth/session';
import { attendanceKey } from './data';

/**
 * Who may collect each child, on paper, for a day on which no device works (BRD R-06). It is
 * what the gate itself holds, read anew, without those who are not approved.
 */
export function PaperList() {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const api = useApi();
  const { branches } = usePlaces();
  const [asked, setBranch] = useState<string | null>(null);
  const branch = asked ?? branches?.[0]?.id;
  const query = useQuery({
    queryKey: attendanceKey('paper', { branch }),
    queryFn: async ({ signal }) =>
      (await api.request('get', '/sync/state', { signal, query: { branch_id: branch } })).data,
    enabled: branch !== undefined,
    // An old list on paper is the danger here.
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-form text-secondary">{t('paperHelp')}</p>
      {branches && branches.length > 1 ? (
        <Select
          label={t('branch')}
          value={branch}
          onChange={({ target }) => setBranch(target.value)}
        >
          {branches.map(({ id, name }) => (
            <option key={id} value={id}>
              {name[locale]}
            </option>
          ))}
        </Select>
      ) : null}
      <Loaded query={query}>
        {(state) =>
          state.children.length === 0 ? (
            <p>{t('paperEmpty')}</p>
          ) : (
            <>
              <div>
                <Button
                  icon={<Printer />}
                  loading={query.isFetching}
                  onClick={() => window.print()}
                >
                  {t('paperPrint')}
                </Button>
              </div>
              <PaperSheet state={state} />
              {/* Beside the page and not in it, so that the paper has nothing else on it. */}
              {createPortal(
                <div data-print-sheet className="hidden">
                  <PaperSheet state={state} />
                </div>,
                document.body,
              )}
            </>
          )
        }
      </Loaded>
    </div>
  );
}

function PaperSheet({ state }: { state: SyncState }) {
  const t = useTranslations('attendanceAdmin');
  const locale = useLocale();
  const nursery = useStore(authState, ({ user }) => user?.tenant?.name[locale]);
  const { branch, classrooms, children, generated_at: at } = state;
  const byName = new Intl.Collator(locale);
  const rooms = [
    ...classrooms
      .map(({ id, name }) => ({ id: id as string | null, name: name[locale] }))
      .sort((a, b) => byName.compare(a.name, b.name)),
    { id: null, name: t('paperNoRoom') },
  ];
  const known = new Set(classrooms.map(({ id }) => id));
  return (
    <article className="light flex flex-col gap-4 bg-surface text-primary">
      <header>
        <h2 className="text-h2 font-semibold">{t('paperTitle')}</h2>
        <p>
          {nursery ? <bdi>{nursery}</bdi> : null}
          {nursery ? ' · ' : null}
          <bdi>{branch.name[locale]}</bdi>
        </p>
        <p className="font-medium">
          {t('paperAt', { date: formatDateTime(at, locale, { timeZone: branch.timezone }) })}
        </p>
        <p>{t('paperRules')}</p>
      </header>
      {rooms.map((room) => {
        const inRoom = children
          .filter(({ classroom_id: id }) => (id && known.has(id) ? id : null) === room.id)
          .sort((a, b) => byName.compare(a.name[locale], b.name[locale]));
        if (inRoom.length === 0) return null;
        return (
          <table key={room.id ?? ''} className="w-full border-collapse text-start">
            <caption className="py-2 text-start text-h3 font-semibold">{room.name}</caption>
            <thead>
              <tr>
                <Heading>{t('paperChild')}</Heading>
                <Heading>{t('paperPeople')}</Heading>
              </tr>
            </thead>
            <tbody>
              {inRoom.map((child) => {
                const people = child.pickups.filter((pickup) =>
                  mayCollect(pickup, branch.timezone, Date.parse(at)),
                );
                return (
                  <tr key={child.id} className="break-inside-avoid">
                    <th
                      scope="row"
                      className="w-2/5 border border-default p-2 text-start align-top font-semibold"
                    >
                      <bdi>{child.name[locale]}</bdi>
                      {child.alerts.map((alert) => (
                        <div key={alert.id} className="mt-1 font-normal">
                          <AlertBadge alert={alert} />
                        </div>
                      ))}
                    </th>
                    <td className="border border-default p-2 align-top">
                      {people.length === 0 ? (
                        <strong>{t('paperNobody')}</strong>
                      ) : (
                        <ul className="flex flex-col gap-1">
                          {people.map((person) => (
                            <li key={person.id} className="flex flex-wrap gap-x-2">
                              <bdi className="font-medium">{person.full_name}</bdi>
                              <span>
                                (<bdi>{person.relationship}</bdi>)
                              </span>
                              {person.national_id_masked ? (
                                <bdi dir="ltr" className="tabular">
                                  {person.national_id_masked}
                                </bdi>
                              ) : null}
                              {person.identity_descriptor ? (
                                <bdi>{person.identity_descriptor}</bdi>
                              ) : null}
                              {person.valid_until ? (
                                <strong>
                                  {t('paperUntil', {
                                    date: formatDay(person.valid_until, locale),
                                  })}
                                </strong>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        );
      })}
    </article>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <th scope="col" className="border border-default bg-sunken p-2 text-start font-medium">
      {children}
    </th>
  );
}
