'use client';

import { auditExportRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Badge, Button, toast } from '@kf/ui';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, LockKeyhole, ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { daysOf } from '@/components/analytics/data';
import { today } from '@/components/children/data';
import { Card } from '@/components/children/section';
import { PeriodFields, periodProblem, type Period } from '@/components/exports/period';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import type { AuditFilters } from './data';

/** The log as a file, with the filters of the page. It waits among the exports. */
export function ExportLog({ filters }: { filters: AuditFilters }) {
  const t = useTranslations('audit');
  const { can } = useViewer();
  const [open, setOpen] = useState(false);
  if (!can('audit:export')) return null;
  return (
    <>
      <Button variant="secondary" icon={<FileDown />} onClick={() => setOpen(true)}>
        {t('export')}
      </Button>
      {open ? <Form filters={filters} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Form({ filters, onClose }: { filters: AuditFilters; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const router = useRouter();
  const queries = useQueryClient();
  const { surface } = useViewer();
  const { key, onInput } = useRequestKey();
  const month = daysOf('month', today());
  const [period, setPeriod] = useState<Period>({
    from: filters.from || month.from,
    to: filters.to || month.to,
  });
  const form = useForm({
    schema: auditExportRequestSchema,
    shape: (values) => ({
      ...values,
      ...(filters.about ? { entity_type: filters.about } : {}),
      ...(filters.who ? { actor_id: filters.who } : {}),
    }),
    send: (body: RequestBodyOf<'/audit-log/exports', 'post'>) =>
      api.request('post', '/audit-log/exports', { idempotencyKey: key.current, body }),
    onDone: () => {
      toast.success(t('exports.started'));
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'exports') });
      router.push('/console/exports');
    },
  });
  return (
    <Sheet title={t('audit.export')} onClose={onClose}>
      <form
        {...form.handlers}
        onInput={onInput}
        onSubmit={(event) => {
          if (periodProblem(period)) event.preventDefault();
          else form.handlers.onSubmit(event);
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        <Failure error={form.failure} />
        {filters.about || filters.who ? <p>{t('audit.exportFiltered')}</p> : null}
        <PeriodFields period={period} onChange={setPeriod} />
        <p className="text-body-sm text-secondary">{t('exports.recorded')}</p>
        <Button type="submit" loading={form.pending}>
          {t('exports.start')}
        </Button>
      </form>
    </Sheet>
  );
}

/** When the staff of the platform opened this nursery, and why. For the owner. */
export function SupportAccess() {
  const t = useTranslations('audit');
  const { is } = useViewer();
  return is('OWNER') ? (
    <details className="my-6 rounded-md border border-default bg-surface px-4 shadow-1">
      <summary className="focus-ring min-h-touch cursor-pointer content-center rounded-sm font-medium">
        {t('supportAccess')}
      </summary>
      <div className="pb-4">
        <p className="mb-4 text-secondary">{t('supportHelp')}</p>
        <Grants />
      </div>
    </details>
  ) : null;
}

function Grants() {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { surface } = useViewer();
  const query = useInfiniteQuery({
    queryKey: queryKey(surface, 'support-access'),
    queryFn: ({ signal, pageParam }) =>
      api.request('get', '/break-glass-grants', { signal, query: { cursor: pageParam } }),
    initialPageParam: null as string | null,
    getNextPageParam: ({ meta }) => meta.next_cursor,
    refetchOnWindowFocus: false,
  });
  return (
    <PagedList query={query} empty={t('audit.supportNone')}>
      {({ id, reason, status, starts_at, expires_at, closed_at }) => (
        <Card key={id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">
              {formatDateTime(starts_at, locale)} –{' '}
              {formatDateTime(closed_at ?? expires_at, locale)}
            </p>
            <Badge
              tone={status === 'active' ? 'warning' : 'neutral'}
              icon={status === 'active' ? ShieldAlert : LockKeyhole}
            >
              {t(`platform.grantStatus.${status}`)}
            </Badge>
          </div>
          <p dir="auto">{reason}</p>
        </Card>
      )}
    </PagedList>
  );
}
