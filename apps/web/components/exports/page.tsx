'use client';

import {
  exportRequestSchema,
  type ExportKind,
  type RequestBodyOf,
  type components,
} from '@kf/contracts';
import { formatDateTime, formatDay } from '@kf/i18n';
import { Button, Select, toast } from '@kf/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { daysOf } from '@/components/analytics/data';
import { today, usePlaces } from '@/components/children/data';
import { Card } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { ExportBadge } from '@/components/platform/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { resourceKey } from '@/lib/api/query';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import { useExports, type DataExport } from './data';
import { PeriodFields, periodProblem, type Period } from './period';

/** Files of the nursery's own data. Each one is in the audit log and goes after a day (KF-S7-FE-002). */
export function ExportsPage() {
  const t = useTranslations();
  const { can } = useViewer();
  const query = useExports();
  const [asking, setAsking] = useState(false);
  // The log is exported from its own page, with its own filters.
  const kinds = (query.data?.pages[0]?.meta.allowed_kinds ?? []).filter(
    (kind) => kind !== 'audit_log',
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-semibold">{t('sections.exports')}</h1>
        {can('analytics:export') && kinds.length > 0 ? (
          <Button icon={<FileDown />} onClick={() => setAsking(true)}>
            {t('exports.new')}
          </Button>
        ) : null}
      </div>
      <p className="mt-2 mb-6 max-w-form text-secondary">{t('exports.intro')}</p>
      <PagedList query={query} empty={t('exports.empty')}>
        {(entry) => <ExportCard key={entry.id} entry={entry} />}
      </PagedList>
      {asking ? <NewExport kinds={kinds} onClose={() => setAsking(false)} /> : null}
    </>
  );
}

function NewExport({ kinds, onClose }: { kinds: readonly ExportKind[]; onClose: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const queries = useQueryClient();
  const { surface } = useViewer();
  const { branches } = usePlaces();
  const { key, onInput } = useRequestKey();
  const [period, setPeriod] = useState<Period>(() => daysOf('month', today()));
  const form = useForm({
    schema: exportRequestSchema,
    shape: ({ branch_id, ...values }) => ({ ...values, ...(branch_id ? { branch_id } : {}) }),
    send: (body: RequestBodyOf<'/analytics/exports', 'post'>) =>
      api.request('post', '/analytics/exports', { idempotencyKey: key.current, body }),
    onDone: () => {
      toast.success(t('exports.started'));
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'exports') });
      onClose();
    },
  });
  return (
    <Sheet title={t('exports.new')} onClose={onClose}>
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
        <Select
          label={t('exports.what')}
          name="/kind"
          requiredText={t('common.required')}
          error={form.messageFor('/kind')}
        >
          <option value="">{t('common.choose')}</option>
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(`exports.kinds.${kind}`)}
            </option>
          ))}
        </Select>
        <PeriodFields period={period} onChange={setPeriod} />
        {branches && branches.length > 1 ? (
          <Select label={t('fields.branch')} name="/branch_id">
            <option value="">{t('children.allBranches')}</option>
            {branches.map(({ id, name }) => (
              <option key={id} value={id}>
                {name[locale]}
              </option>
            ))}
          </Select>
        ) : null}
        <p className="text-body-sm text-secondary">{t('exports.recorded')}</p>
        <Button type="submit" loading={form.pending}>
          {t('exports.start')}
        </Button>
      </form>
    </Sheet>
  );
}

function ExportCard({ entry }: { entry: DataExport }) {
  const t = useTranslations('exports');
  const locale = useLocale();
  const { branchName } = usePlaces();
  const { kind, format, from, to, branch_id, status, rows, requested_by, requested_at } = entry;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t(`kinds.${kind}`)}</h2>
        <ExportBadge status={status} />
      </div>
      <p>
        {t('period', { from: formatDay(from, locale), to: formatDay(to, locale) })}
        {branch_id ? ` · ${branchName(branch_id)}` : null} · {t(`formats.${format}`)}
        {rows === null ? null : ` · ${t('rows', { count: rows })}`}
      </p>
      <p className="text-body-sm text-secondary">
        <bdi>{requested_by.name ?? '—'}</bdi> · {formatDateTime(requested_at, locale)}
      </p>
      {status === 'ready' ? <Ready entry={entry} /> : null}
      {status === 'failed' ? <p>{t('failed')}</p> : null}
    </Card>
  );
}

type Media = components['schemas']['MediaAsset'];

function Ready({ entry: { media_id: id, expires_at } }: { entry: DataExport }) {
  const t = useTranslations('exports');
  const locale = useLocale();
  const api = useApi();
  const download = useMutation({
    // The link works for five minutes, so it is asked for when it is wanted.
    mutationFn: async (media: string): Promise<Media> =>
      (await api.request('get', '/media/{id}', { params: { id: media } })).data,
    onSuccess: ({ links }) => {
      if (!links) return;
      const link = document.createElement('a');
      link.href = links.url;
      link.download = '';
      link.click();
    },
  });
  // Only the person who asked for a file can have it.
  if (id === null) return <p className="text-body-sm text-secondary">{t('notYours')}</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button
        variant="secondary"
        icon={<Download />}
        loading={download.isPending}
        onClick={() => download.mutate(id)}
      >
        {t('download')}
      </Button>
      {expires_at ? (
        <span className="text-body-sm text-secondary">
          {t('goes', { time: formatDateTime(expires_at, locale) })}
        </span>
      ) : null}
      <Failure error={download.error} />
    </div>
  );
}
