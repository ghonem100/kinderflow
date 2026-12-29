'use client';

import { EXPORT_FORMATS } from '@kf/contracts';
import { formatNumber } from '@kf/i18n';
import { Input } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { today } from '@/components/children/data';
import { Choice } from '@/components/forms/parts';
import { MAX_DAYS, daysIn } from './data';

export interface Period {
  readonly from: string;
  readonly to: string;
}

/** What is wrong with a period, as the key of its text. */
export const periodProblem = ({ from, to }: Period): 'missing' | 'order' | 'tooLong' | null =>
  !from || !to ? 'missing' : from > to ? 'order' : daysIn(from, to) > MAX_DAYS ? 'tooLong' : null;

/** The days and the kind of file, for every form that asks for an export. */
export function PeriodFields({
  period,
  onChange,
}: {
  period: Period;
  onChange: (period: Period) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const problem = periodProblem(period);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          type="date"
          label={t('exports.from')}
          name="/from"
          requiredText={t('common.required')}
          max={today()}
          value={period.from}
          onChange={({ target }) => onChange({ ...period, from: target.value })}
          error={
            problem
              ? t(`exports.problems.${problem}`, { days: formatNumber(MAX_DAYS, locale) })
              : undefined
          }
        />
        <Input
          type="date"
          label={t('exports.to')}
          name="/to"
          requiredText={t('common.required')}
          max={today()}
          value={period.to}
          onChange={({ target }) => onChange({ ...period, to: target.value })}
        />
      </div>
      <Choice
        legend={t('exports.format')}
        name="/format"
        defaultValue="xlsx"
        options={EXPORT_FORMATS.map((value) => ({ value, label: t(`exports.formats.${value}`) }))}
      />
    </>
  );
}
