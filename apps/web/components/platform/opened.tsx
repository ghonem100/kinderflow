'use client';

import type { components } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Badge, Button, Skeleton, StatusBadge } from '@kf/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { LockKeyhole, ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { BackLink, TextLink } from '@/components/billing/parts';
import { DataTable, type Column } from '@/components/data-table';
import { Tabs } from '@/components/tabs';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { recordHref } from '@/lib/surfaces';
import { CloseGrant, Countdown, useEndOf } from './break-glass';
import { useGrant, useTimeLeft, type Grant } from './data';

type Schemas = components['schemas'];

/**
 * What a grant opens: the lists of one nursery, to read. Nothing of the nursery
 * is asked for before the grant is known to run, and all of it leaves the page
 * with the grant.
 */
export function Opened({ id }: { id: string }) {
  const query = useGrant(id);
  if (query.error instanceof ApiError && query.error.status === 404) notFound();
  if (query.error && !query.data) {
    return <ApiErrorCard error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!query.data) return <Skeleton className="h-kiosk-action w-full" />;
  const { data: grant, meta } = query.data;
  return <Access grant={grant} serverTime={meta.server_time} askedAt={query.dataUpdatedAt} />;
}

function Access({
  grant,
  serverTime,
  askedAt,
}: {
  grant: Grant;
  serverTime: string;
  askedAt: number;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const left = useTimeLeft(grant, serverTime, askedAt);
  useEndOf(left, grant.status === 'active');
  const open = left > 0 && grant.is_mine;
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/platform/break-glass">{t('sections.break-glass')}</BackLink>
      <h1 className="text-h1 font-semibold">
        <bdi>{grant.tenant.name[locale]}</bdi>
      </h1>
      {open ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-s-4 border-default border-s-warning-600 bg-surface p-4 shadow-1">
            <div className="flex items-start gap-3">
              <ShieldAlert aria-hidden className="size-5 shrink-0 text-warning-600" />
              <div>
                <p className="font-semibold">{t('platform.readingOnly')}</p>
                <p className="text-body-sm text-secondary" dir="auto">
                  {grant.reason}
                </p>
              </div>
            </div>
            <Countdown left={left} />
            <CloseGrant grant={grant} />
          </div>
          <Tabs
            label={t('platform.contents')}
            tabs={(['branches', 'classrooms', 'staff', 'children', 'audit'] as const).map(
              (tab) => ({ id: tab, label: t(`sections.${tab}`) }),
            )}
          >
            {(tab) => <Contents key={tab} of={tab} grantId={grant.id} />}
          </Tabs>
        </>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-md border border-default bg-surface p-6 shadow-1">
          <LockKeyhole aria-hidden className="size-8 text-secondary" />
          <p className="font-medium">{t(left > 0 ? 'platform.notYours' : 'platform.accessOver')}</p>
          <TextLink href={recordHref('platform', 'tenants', grant.tenant.id)}>
            {t('platform.toTenant')}
          </TextLink>
        </div>
      )}
    </div>
  );
}

type Tab = 'branches' | 'classrooms' | 'staff' | 'children' | 'audit';

function Contents({ of, grantId }: { of: Tab; grantId: string }) {
  switch (of) {
    case 'branches':
      return <Branches grantId={grantId} />;
    case 'classrooms':
      return <Classrooms grantId={grantId} />;
    case 'staff':
      return <Staff grantId={grantId} />;
    case 'children':
      return <Children grantId={grantId} />;
    case 'audit':
      return <Audit grantId={grantId} />;
  }
}

interface Paged<T> {
  readonly data: T[];
  readonly meta: { readonly next_cursor: string | null };
}

/**
 * One page at a time, and only when asked: every request is in the audit log of
 * the nursery. Nothing stays in memory once the list is gone.
 */
function List<T extends { id: string }>({
  name,
  grantId,
  read,
  columns,
}: {
  name: Tab;
  grantId: string;
  read: (cursor: string | null, signal: AbortSignal) => Promise<Paged<T>>;
  columns: readonly Column<T>[];
}) {
  const t = useTranslations();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery(
    {
      queryKey: queryKey('platform', 'opened', { grantId, name }),
      queryFn: ({ signal, pageParam }) => read(pageParam, signal),
      initialPageParam: null as string | null,
      getNextPageParam: ({ meta }) => meta.next_cursor,
      gcTime: 0,
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  );
  const rows = data?.pages.flatMap((page) => page.data);
  return (
    <div className="flex flex-col items-start gap-4">
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
      {rows ? (
        rows.length === 0 ? (
          <p className="text-secondary">{t('platform.nothing')}</p>
        ) : (
          <DataTable
            caption={t(`sections.${name}`)}
            rows={rows}
            rowKey={({ id }) => id}
            columns={columns}
          />
        )
      ) : error ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {hasNextPage ? (
        <Button
          variant="secondary"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('common.more')}
        </Button>
      ) : null}
    </div>
  );
}

const Name = ({ children }: { children: ReactNode }) => <bdi>{children}</bdi>;

function Branches({ grantId }: { grantId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  return (
    <List<Schemas['Branch']>
      name="branches"
      grantId={grantId}
      read={(cursor, signal) =>
        api.request('get', '/branches', { signal, query: { cursor }, breakGlass: grantId })
      }
      columns={[
        { id: 'name', label: t('tenants.name'), cell: ({ name }) => <Name>{name[locale]}</Name> },
      ]}
    />
  );
}

/** Names of the branches, for the lists that only carry their ids. */
function useBranchNames(grantId: string) {
  const locale = useLocale();
  const api = useApi();
  const { data } = useQuery({
    queryKey: queryKey('platform', 'opened', { grantId, names: true }),
    queryFn: ({ signal }) =>
      api.request('get', '/branches', { signal, query: { limit: 100 }, breakGlass: grantId }),
    gcTime: 0,
    staleTime: Infinity,
  });
  return (id: string | null) => data?.data.find((branch) => branch.id === id)?.name[locale] ?? '—';
}

function Classrooms({ grantId }: { grantId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const branchName = useBranchNames(grantId);
  return (
    <List<Schemas['Classroom']>
      name="classrooms"
      grantId={grantId}
      read={(cursor, signal) =>
        api.request('get', '/classrooms', { signal, query: { cursor }, breakGlass: grantId })
      }
      columns={[
        { id: 'name', label: t('tenants.name'), cell: ({ name }) => <Name>{name[locale]}</Name> },
        {
          id: 'branch',
          label: t('fields.branch'),
          cell: ({ branch_id }) => <Name>{branchName(branch_id)}</Name>,
        },
      ]}
    />
  );
}

function Staff({ grantId }: { grantId: string }) {
  const t = useTranslations();
  const api = useApi();
  return (
    <List<Schemas['User']>
      name="staff"
      grantId={grantId}
      read={(cursor, signal) =>
        api.request('get', '/users', { signal, query: { cursor }, breakGlass: grantId })
      }
      columns={[
        {
          id: 'name',
          label: t('tenants.name'),
          cell: ({ display_name }) => <Name>{display_name}</Name>,
        },
        { id: 'email', label: t('tenants.contact'), cell: ({ email }) => <Name>{email}</Name> },
      ]}
    />
  );
}

function Children({ grantId }: { grantId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const branchName = useBranchNames(grantId);
  return (
    <List<Schemas['Child']>
      name="children"
      grantId={grantId}
      read={(cursor, signal) =>
        api.request('get', '/children', { signal, query: { cursor }, breakGlass: grantId })
      }
      columns={[
        { id: 'name', label: t('tenants.name'), cell: ({ name }) => <Name>{name[locale]}</Name> },
        {
          id: 'status',
          label: t('tenants.filter'),
          cell: ({ status }) => <StatusBadge of="ChildStatus" value={status} locale={locale} />,
        },
        {
          id: 'branch',
          label: t('fields.branch'),
          cell: ({ branch_id }) => <Name>{branchName(branch_id)}</Name>,
        },
      ]}
    />
  );
}

function Audit({ grantId }: { grantId: string }) {
  const t = useTranslations('audit');
  const locale = useLocale();
  const api = useApi();
  return (
    <List<Schemas['AuditEntry']>
      name="audit"
      grantId={grantId}
      read={(cursor, signal) =>
        api.request('get', '/audit-log', { signal, query: { cursor }, breakGlass: grantId })
      }
      columns={[
        {
          id: 'what',
          label: t('what'),
          cell: ({ action, break_glass_id }) => {
            const known = `actions.${action}` as Parameters<typeof t.has>[0];
            return (
              <span className="flex flex-wrap items-center gap-2">
                {t.has(known) ? t(known as never) : <bdi>{action}</bdi>}
                {break_glass_id ? (
                  <Badge tone="warning" icon={ShieldAlert}>
                    {t('underGrant')}
                  </Badge>
                ) : null}
              </span>
            );
          },
        },
        {
          id: 'who',
          label: t('who'),
          cell: ({ actor }) =>
            actor ? <Name>{actor.display_name ?? t('platform')}</Name> : t('system'),
        },
        {
          id: 'when',
          label: t('when'),
          cell: ({ occurred_at }) => formatDateTime(occurred_at, locale),
        },
      ]}
    />
  );
}
