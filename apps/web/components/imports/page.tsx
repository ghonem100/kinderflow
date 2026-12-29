'use client';

import type { components } from '@kf/contracts';
import { formatNumber } from '@kf/i18n';
import { Button, buttonVariants } from '@kf/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { BackLink, Panel } from '@/components/billing/parts';
import { Facts } from '@/components/children/section';
import { ProgressBar } from '@/components/progress-bar';
import { useApi } from '@/lib/api/provider';
import { Problems, Templates, WorkbookButton, WorkbookFailure, type Workbook } from './workbook';

type Report = components['schemas']['ChildImport'];

const hasError = ({ problems }: Report) => problems.some(({ level }) => level === 'error');

/**
 * The owner brings the families in from a workbook (KF-S8-PLAT-001). First the file is only
 * looked at. Then it is sent again until nothing of it remains: one call writes for a few
 * seconds, and what is there already is never added twice.
 */
export function ImportPage() {
  const t = useTranslations();
  const api = useApi();
  const queries = useQueryClient();
  const open = useRef(true);
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  /** What the first look found, for the totals at the end. */
  const [found, setFound] = useState<Report | null>(null);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const send = async (file: string, confirm: boolean) =>
    (await api.request('post', '/children/import', { body: { file, confirm } })).data;
  const look = useMutation({
    mutationFn: ({ file }: Workbook) => send(file, false),
    onSuccess: (data) => {
      setReport(data);
      setFound(data);
    },
  });
  const write = useMutation({
    mutationFn: async ({ file }: Workbook) => {
      let left = Infinity;
      while (open.current) {
        const now = await send(file, true);
        setReport(now);
        if (now.remaining === 0 || hasError(now)) return;
        // Nothing gets less: something is wrong, and asking again will not help.
        if (now.remaining >= left) throw new Error('the import does not go on');
        left = now.remaining;
      }
    },
    onSettled: () => void queries.invalidateQueries(),
  });
  const choose = (chosen: Workbook) => {
    setWorkbook(chosen);
    setReport(null);
    setFound(null);
    write.reset();
    look.mutate(chosen);
  };

  const total = found?.remaining ?? 0;
  const done = found && report ? total - report.remaining : 0;
  const finished = write.isSuccess && report?.remaining === 0;
  const nothingNew = report !== null && !write.isSuccess && !hasError(report) && total === 0;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackLink href="/console/children">{t('sections.children')}</BackLink>
        <h1 className="mt-2 text-h1 font-semibold">{t('sections.import')}</h1>
        <p className="mt-2 max-w-form text-secondary">{t('imports.intro')}</p>
      </div>
      <Panel title={t('imports.templatesTitle')}>
        <p className="max-w-form">{t('imports.templatesHelp')}</p>
        <Templates />
      </Panel>
      <Panel title={t('imports.fileTitle')}>
        <p className="max-w-form text-secondary">{t('imports.fileHelp')}</p>
        {write.isPending ? null : (
          <WorkbookButton
            label={t(workbook ? 'imports.chooseAnother' : 'imports.choose')}
            pending={look.isPending}
            onChoose={choose}
          />
        )}
        {workbook ? (
          <p>
            <bdi className="font-medium">{workbook.name}</bdi>
          </p>
        ) : null}
        <WorkbookFailure error={look.error} />
        {/* Always present, so that a screen reader hears what came of it. */}
        <div role="status" className="font-medium">
          {look.isPending ? t('imports.looking') : null}
          {report && hasError(report) ? t('imports.blocked') : null}
          {nothingNew ? t('imports.nothingNew') : null}
        </div>
        {found && !finished && !nothingNew ? <Counts report={found} /> : null}
        {report && workbook && total > 0 && !hasError(report) && !finished ? (
          write.isPending ? (
            <div className="flex flex-col gap-2">
              <p id="import-progress" role="status" className="font-medium">
                {t('imports.progress', { done, total })}
              </p>
              <ProgressBar labelledBy="import-progress" done={done} total={total} />
              <p className="text-body-sm text-secondary">{t('imports.stay')}</p>
            </div>
          ) : (
            <>
              <WorkbookFailure error={write.error} />
              {write.error ? <p>{t('imports.goOnHelp')}</p> : null}
              <Button className="self-start" onClick={() => write.mutate(workbook)}>
                {write.error
                  ? t('imports.goOn')
                  : t('imports.start', { count: found?.children.new ?? 0 })}
              </Button>
            </>
          )
        ) : null}
        {finished && found ? <Done found={found} /> : null}
      </Panel>
      {report ? (
        <Problems key={workbook?.name} problems={report.problems} total={report.problem_count} />
      ) : null}
    </div>
  );
}

function Counts({ report }: { report: Report }) {
  const t = useTranslations('imports');
  const locale = useLocale();
  const count = ({ new: fresh, existing }: components['schemas']['ImportCount']) =>
    existing === 0
      ? formatNumber(fresh, locale)
      : t('newAndExisting', {
          fresh: formatNumber(fresh, locale),
          existing: formatNumber(existing, locale),
        });
  return (
    <Facts
      rows={[
        [t('children'), count(report.children)],
        [t('guardians'), count(report.guardians)],
        [t('feePlans'), count(report.fee_plans)],
        [t('assignments'), formatNumber(report.assignments, locale)],
      ]}
    />
  );
}

function Done({ found }: { found: Report }) {
  const t = useTranslations('imports');
  return (
    <div role="status" className="flex flex-col items-start gap-3">
      <CircleCheck aria-hidden className="size-8 text-success-600" />
      <p className="text-h3 font-semibold">{t('done', { count: found.children.new })}</p>
      <p className="max-w-form text-secondary">{t('doneHelp')}</p>
      <Link href="/console/children" className={buttonVariants()}>
        {t('toChildren')}
      </Link>
    </div>
  );
}
