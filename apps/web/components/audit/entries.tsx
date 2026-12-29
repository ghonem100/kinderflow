'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, Button, Input, Select, Skeleton } from '@kf/ui';
import { ArrowRight, RefreshCw, ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useAddressFilters } from '@/components/billing/data';
import { usePlaces } from '@/components/children/data';
import { DataTable } from '@/components/data-table';
import { useViewer } from '@/components/roles';
import { accessFor, recordHref, resolvePage, type SectionId } from '@/lib/surfaces';
import {
  AUDIT_FILTERS,
  AUDIT_ZONE,
  daysAreOrdered,
  useAuditLog,
  useStaff,
  type AuditEntry,
} from './data';
import { ExportLog, SupportAccess } from './extras';

const MONEY = [
  'invoices',
  'payments',
  'credit_notes',
  'fee_plans',
  'fee_assignments',
  'discount_rules',
] as const;
const OPERATIONS = [
  'children',
  'guardians',
  'child_guardians',
  'authorized_pickups',
  'medical_records',
  'consents',
  'child_documents',
  'attendance_events',
  'attendance_amendments',
  'activity_entries',
  'daily_reports',
  'medication_authorizations',
  'medication_administrations',
  'incidents',
  'conversations',
  'announcements',
  'media_assets',
  'classrooms',
  'branches',
  'users',
  'user_roles',
  'refresh_token_families',
  'tenant_settings',
  'organizations',
] as const;

/** Records that have a page of their own. */
const PAGES: Readonly<Record<string, SectionId>> = {
  branches: 'branches',
  classrooms: 'classrooms',
  users: 'staff',
  children: 'children',
  incidents: 'incidents',
  announcements: 'announcements',
  invoices: 'invoices',
  payments: 'payments',
};

/** Who did what (KF-S7-FE-002). Read only: the page has nothing that could change an entry. */
export function AuditEntries() {
  const t = useTranslations();
  const locale = useLocale();
  const { is } = useViewer();
  const { branches, branchName } = usePlaces();
  const staff = useStaff();
  const { values, change } = useAddressFilters(AUDIT_FILTERS);
  const { data, error, refetch, isFetching, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useAuditLog(values);
  const rows = data?.pages.flatMap((page) => page.data);
  const ordered = daysAreOrdered(values);
  const all = is('OWNER');
  const money = is('ACCOUNTANT');
  const kinds = [
    ...(all || is('BRANCH_MANAGER') ? OPERATIONS : []),
    ...(all || money ? MONEY : []),
  ];
  const actions = Object.entries(t.raw('audit.actions' as never) as Record<string, string>).sort(
    (a, b) => a[1].localeCompare(b[1], locale),
  );
  const intro =
    all || (money && is('BRANCH_MANAGER')) ? 'intro' : money ? 'introMoney' : 'introBranch';
  const filtered = Object.values(values).some(Boolean);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.audit')}</h1>
        <div className="flex flex-wrap gap-3">
          <ExportLog filters={values} />
          <Button
            variant="secondary"
            icon={<RefreshCw />}
            loading={isFetching && !isFetchingNextPage}
            disabled={!ordered}
            onClick={() => void refetch()}
          >
            {t('audit.refresh')}
          </Button>
        </div>
      </div>
      <p className="mt-2 max-w-form text-secondary">{t(`audit.${intro}`)}</p>
      <SupportAccess />
      <search className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label={t('audit.about')}
          value={values.about}
          onChange={({ target }) => change({ about: target.value })}
        >
          <option value="">{t('audit.anything')}</option>
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(`audit.entities.${kind}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('audit.what')}
          value={values.action}
          onChange={({ target }) => change({ action: target.value })}
        >
          <option value="">{t('audit.anyAction')}</option>
          {actions.map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </Select>
        {staff.data ? (
          <Select
            label={t('audit.who')}
            value={values.who}
            onChange={({ target }) => change({ who: target.value })}
          >
            <option value="">{t('audit.anyone')}</option>
            {staff.data.map(({ id, display_name }) => (
              <option key={id} value={id}>
                {display_name}
              </option>
            ))}
          </Select>
        ) : null}
        <Input
          type="date"
          label={t('audit.from')}
          value={values.from}
          error={ordered ? undefined : t('audit.order')}
          onChange={({ target }) => change({ from: target.value })}
        />
        <Input
          type="date"
          label={t('audit.to')}
          value={values.to}
          onChange={({ target }) => change({ to: target.value })}
        />
      </search>
      {filtered ? (
        <Button
          variant="ghost"
          className="mb-4"
          onClick={() => change({ about: '', action: '', who: '', from: '', to: '' })}
        >
          {t('audit.clear')}
        </Button>
      ) : null}
      {error ? (
        <div className="mb-4">
          <ApiErrorCard error={error} onRetry={() => void refetch()} />
        </div>
      ) : null}
      {rows ? (
        rows.length === 0 ? (
          <p className="text-secondary">{t(filtered ? 'audit.none' : 'audit.empty')}</p>
        ) : (
          <DataTable
            caption={t('sections.audit')}
            rows={rows}
            rowKey={({ id }) => id}
            columns={[
              {
                id: 'what',
                label: t('audit.what'),
                cell: (entry) => <What entry={entry} />,
              },
              {
                id: 'who',
                label: t('audit.who'),
                cell: ({ actor }) =>
                  actor ? (
                    <bdi>{actor.display_name ?? t('audit.platform')}</bdi>
                  ) : (
                    t('audit.system')
                  ),
              },
              {
                id: 'when',
                label: t('audit.when'),
                cell: ({ occurred_at }) => (
                  <time dateTime={occurred_at} className="tabular">
                    {formatDateTime(occurred_at, locale, { timeZone: AUDIT_ZONE })}
                  </time>
                ),
              },
              ...(branches && branches.length > 1
                ? [
                    {
                      id: 'where',
                      label: t('audit.where'),
                      cell: ({ branch_id }: AuditEntry) => branchName(branch_id) ?? '—',
                    },
                  ]
                : []),
              {
                id: 'details',
                label: t('audit.details'),
                plain: true,
                cell: (entry) => <Details entry={entry} />,
              },
            ]}
          />
        )
      ) : error || !ordered ? null : (
        <Skeleton className="h-kiosk-action w-full" />
      )}
      {hasNextPage ? (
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

/** What happened in words, and what it was about. A code without a text yet shows as it is. */
function What({ entry: { action, entity_type: about, break_glass_id } }: { entry: AuditEntry }) {
  const t = useTranslations('audit');
  const known = `actions.${action}` as Parameters<typeof t.has>[0];
  const kind = `entities.${about}` as Parameters<typeof t.has>[0];
  return (
    <span>
      <span className="block">{t.has(known) ? t(known as never) : <bdi>{action}</bdi>}</span>
      {about ? (
        <span className="block text-body-sm font-regular text-secondary">
          {t.has(kind) ? t(kind as never) : <bdi>{about}</bdi>}
        </span>
      ) : null}
      {break_glass_id ? (
        <Badge tone="warning" icon={ShieldAlert}>
          {t('underGrant')}
        </Badge>
      ) : null}
    </span>
  );
}

function Details({ entry }: { entry: AuditEntry }) {
  const t = useTranslations('audit');
  const { surface, roles } = useViewer();
  const { action, entity_type: about, entity_id: id, changes, ip, trace_id } = entry;
  const section = about ? PAGES[about] : undefined;
  const access = accessFor(roles, surface);
  const opens = section && id && access && resolvePage(access, [section, id]);
  const fields = Object.entries(changes);
  const value = (it: unknown): ReactNode =>
    it === null || it === '' ? (
      <span className="text-secondary">{t('nothing')}</span>
    ) : (
      <bdi>{String(it)}</bdi>
    );
  return (
    <details className="w-full max-w-form">
      <summary className="focus-ring min-h-touch cursor-pointer content-center rounded-sm font-medium text-primary-600">
        {t('details')}
      </summary>
      <div className="flex flex-col gap-2 pb-2 text-body-sm">
        {fields.length > 0 ? (
          <ul aria-label={t('fields')} className="flex flex-col gap-1">
            {fields.map(([name, change]) => (
              <li key={name}>
                <code dir="ltr">{name}</code>:{' '}
                {'before' in change ? (
                  // Old, then new, in the direction of the page.
                  <>
                    {value(change.before)}{' '}
                    <ArrowRight
                      role="img"
                      aria-label={t('became')}
                      className="inline size-4 rtl:rotate-180"
                    />{' '}
                    {value(change.after)}
                  </>
                ) : (
                  t('changed')
                )}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-secondary">
          {t('code')}: <code dir="ltr">{action}</code>
        </p>
        {ip ? (
          <p className="text-secondary">
            {t('address')}: <code dir="ltr">{ip}</code>
          </p>
        ) : null}
        <p className="text-secondary">
          {t('trace')}:{' '}
          <code dir="ltr" className="break-all">
            {trace_id}
          </code>
        </p>
        {opens ? (
          <Link
            href={recordHref(surface, section, id)}
            className="focus-ring self-start rounded-sm font-medium text-primary-600 underline underline-offset-4"
          >
            {t('open')}
          </Link>
        ) : null}
      </div>
    </details>
  );
}
