'use client';

import { formatDateTime, formatNumber } from '@kf/i18n';
import { cn } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Circle, CircleCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Panel } from '@/components/billing/parts';
import { Facts, Loaded } from '@/components/children/section';
import { ProgressBar } from '@/components/progress-bar';
import { useViewer } from '@/components/roles';
import {
  Problems,
  Templates,
  WorkbookButton,
  WorkbookFailure,
  type Workbook,
} from '@/components/imports/workbook';
import { useApi } from '@/lib/api/provider';
import { useSetup } from './data';

/** The steps from an empty nursery to its first invoice, worked out from what is there (KF-S8-PLAT-002). */
export function Setup({ tenantId }: { tenantId: string }) {
  const t = useTranslations('setup');
  const locale = useLocale();
  const query = useSetup(tenantId);
  return (
    <Panel title={t('title')}>
      <Loaded query={query}>
        {({ steps, first_invoice_at: first }) => {
          const done = steps.filter((step) => step.done).length;
          const next = steps.find((step) => !step.done);
          return (
            <>
              <p id="setup-progress" className="font-medium">
                {first
                  ? t('ready', { date: formatDateTime(first, locale) })
                  : t('progress', { done, total: steps.length })}
              </p>
              <ProgressBar labelledBy="setup-progress" done={done} total={steps.length} />
              <ol className="flex flex-col">
                {steps.map(({ step, done: isDone, count, total }) => (
                  <li
                    key={step}
                    aria-current={step === next?.step ? 'step' : undefined}
                    className="flex gap-3 border-b border-default py-3 last:border-b-0"
                  >
                    {isDone ? (
                      <CircleCheck aria-hidden className="size-5 shrink-0 text-success-600" />
                    ) : (
                      <Circle aria-hidden className="size-5 shrink-0 text-secondary" />
                    )}
                    <div className="flex-1">
                      <p className={cn(step === next?.step && 'font-semibold')}>
                        {t(`steps.${step}`)}
                        <span className="sr-only"> {t(isDone ? 'done' : 'open')}</span>
                      </p>
                      {step === next?.step ? (
                        <p className="text-body-sm text-secondary">{t(`help.${step}`)}</p>
                      ) : null}
                    </div>
                    {step === 'owner' || step === 'first_invoice' ? null : (
                      <span className="tabular">
                        {total === null
                          ? formatNumber(count, locale)
                          : t('ofTotal', {
                              count: formatNumber(count, locale),
                              total: formatNumber(total, locale),
                            })}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </>
          );
        }}
      </Loaded>
    </Panel>
  );
}

/** What is wrong with a workbook, before the owner uploads it. Nothing of it is kept. */
export function ImportCheck({ tenantId }: { tenantId: string }) {
  const t = useTranslations('imports');
  const locale = useLocale();
  const api = useApi();
  const { can } = useViewer();
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const check = useMutation({
    mutationFn: async ({ file }: Workbook) =>
      (
        await api.request('post', '/platform/tenants/{id}/import-check', {
          params: { id: tenantId },
          body: { file },
        })
      ).data,
  });
  if (!can('platform:tenant:update')) return null;
  const { data: report } = check;
  const errors = report?.problems.some(({ level }) => level === 'error');
  return (
    <Panel title={t('checkTitle')}>
      <p className="max-w-form text-secondary">{t('checkHelp')}</p>
      <Templates />
      <WorkbookButton
        label={t(workbook ? 'chooseAnother' : 'checkFile')}
        pending={check.isPending}
        onChoose={(chosen) => {
          setWorkbook(chosen);
          check.mutate(chosen);
        }}
      />
      {workbook ? (
        <p>
          <bdi className="font-medium">{workbook.name}</bdi>
        </p>
      ) : null}
      <WorkbookFailure error={check.error} />
      <div role="status" className="font-medium">
        {check.isPending ? t('looking') : null}
        {report ? t(errors ? 'checkBad' : 'checkGood') : null}
      </div>
      {report ? (
        <>
          <Facts
            rows={[
              [t('children'), formatNumber(report.children, locale)],
              [t('guardians'), formatNumber(report.guardians, locale)],
              [t('feePlans'), formatNumber(report.fee_plans, locale)],
            ]}
          />
          <Problems problems={report.problems} total={report.problem_count} />
        </>
      ) : null}
    </Panel>
  );
}
