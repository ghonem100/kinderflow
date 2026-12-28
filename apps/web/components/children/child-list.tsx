'use client';

import { CHILD_STATUS } from '@kf/contracts';
import { Button, Input, STATUS, Select, Skeleton, StatusBadge, buttonVariants } from '@kf/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { AlertChips } from './alerts';
import { useAge, usePlaces, type Child } from './data';
import { Avatar } from './media';

const TYPING_PAUSE_MS = 300;
/** The API refuses a shorter search. */
const MIN_SEARCH = 2;
/** PURGED children have no record left to open. */
const STATUSES = CHILD_STATUS.filter((status) => status !== 'PURGED');

const NO_FILTERS = { branch: '', classroom: '', status: '' };

/** The children this person may see, by name, branch, classroom and status. */
export function ChildList() {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { surface, can } = useViewer();
  const { branches, classrooms } = usePlaces();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const teacher = surface === 'teacher';

  useEffect(() => {
    const text = typed.trim();
    const timer = setTimeout(
      () => setSearch([...text].length >= MIN_SEARCH ? text : ''),
      TYPING_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  const {
    data,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: queryKey(surface, 'children', { search, ...filters }),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/children', {
        signal,
        query: {
          q: search || null,
          'filter[branch_id]': filters.branch || null,
          'filter[classroom_id]': filters.classroom || null,
          'filter[status]': filters.status || null,
          cursor: pageParam,
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
  });
  const children = data?.pages.flatMap((page) => page.data);
  const filtered = search !== '' || Object.values(filters).some(Boolean);
  const clear = () => {
    setTyped('');
    setSearch('');
    setFilters(NO_FILTERS);
  };
  const add = can('child:create') ? (
    <Link href={`/${surface}/admissions`} className={buttonVariants()}>
      <Plus aria-hidden className="me-2 size-5" />
      {t('children.add')}
    </Link>
  ) : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.children')}</h1>
        {add}
      </div>

      <search className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          type="search"
          label={t('children.search')}
          helper={
            typed.trim() && [...typed.trim()].length < MIN_SEARCH
              ? t('children.searchHelp')
              : undefined
          }
          dir="auto"
          maxLength={100}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        {branches && branches.length > 1 ? (
          <Select
            label={t('fields.branch')}
            value={filters.branch}
            onChange={(event) =>
              setFilters({ ...filters, branch: event.target.value, classroom: '' })
            }
          >
            <option value="">{t('children.allBranches')}</option>
            {branches.map(({ id, name }) => (
              <option key={id} value={id}>
                {name[locale]}
              </option>
            ))}
          </Select>
        ) : null}
        {classrooms && classrooms.length > 1 ? (
          <Select
            label={t('fields.classroom')}
            value={filters.classroom}
            onChange={(event) => setFilters({ ...filters, classroom: event.target.value })}
          >
            <option value="">{t('children.allClassrooms')}</option>
            {classrooms
              .filter(({ branch_id }) => !filters.branch || branch_id === filters.branch)
              .map(({ id, name }) => (
                <option key={id} value={id}>
                  {name[locale]}
                </option>
              ))}
          </Select>
        ) : null}
        {teacher ? null : (
          <Select
            label={t('fields.status')}
            value={filters.status}
            onChange={(event) => setFilters({ ...filters, status: event.target.value })}
          >
            <option value="">{t('children.allStatuses')}</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS.ChildStatus[value][locale]}
              </option>
            ))}
          </Select>
        )}
      </search>

      <div className="mt-6">
        {error && !children ? (
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        ) : !children ? (
          <Skeleton className="h-kiosk-action w-full" />
        ) : children.length > 0 ? (
          <ChildTable rows={children} />
        ) : filtered ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-secondary">{t('children.emptyFilter')}</p>
            <Button variant="secondary" onClick={clear}>
              {t('children.clear')}
            </Button>
          </div>
        ) : (
          <p className="text-secondary">
            {t(teacher ? 'children.emptyClassroom' : 'children.empty')}
          </p>
        )}
      </div>
      {isFetchNextPageError ? (
        <div className="mt-4">
          <ApiErrorCard error={error} onRetry={() => void fetchNextPage()} />
        </div>
      ) : hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </>
  );
}

/** A table that becomes a list of cards on a phone (Design §14). */
function ChildTable({ rows }: { rows: readonly Child[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const { surface } = useViewer();
  const { classroomName } = usePlaces();
  const age = useAge();
  const cell = 'block py-1 md:table-cell md:px-4 md:py-3';
  return (
    // The roles stay when CSS turns the table into blocks, which would drop them.
    <table
      role="table"
      className="block w-full rounded-md bg-surface shadow-1 md:table md:border-collapse"
    >
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row" className="border-b border-default text-start text-body-sm text-secondary">
          {(['children.name', 'children.age', 'fields.classroom', 'fields.status'] as const).map(
            (column) => (
              <th
                key={column}
                role="columnheader"
                scope="col"
                className="px-4 py-3 text-start font-medium"
              >
                {t(column)}
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {rows.map((child) => (
          <tr
            key={child.id}
            role="row"
            className="block border-b border-default p-4 last:border-b-0 md:table-row md:p-0"
          >
            <td role="cell" className={cell}>
              <div className="flex items-start gap-3">
                <Avatar name={child.name[locale]} />
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <Link
                    href={recordHref(surface, 'children', child.id)}
                    className="focus-ring flex min-h-touch items-center rounded-sm font-medium text-primary-600 underline-offset-4 hover:underline"
                  >
                    <bdi>{child.name[locale]}</bdi>
                  </Link>
                  {'alerts' in child ? <AlertChips alerts={child.alerts} /> : null}
                </div>
              </div>
            </td>
            <td role="cell" className={cell}>
              {'date_of_birth' in child ? age(child.date_of_birth) : '—'}
            </td>
            <td role="cell" className={cell}>
              <bdi>{classroomName(child.classroom_id) ?? t('fields.noClassroom')}</bdi>
            </td>
            <td role="cell" className={cell}>
              <StatusBadge of="ChildStatus" value={child.status} locale={locale} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
