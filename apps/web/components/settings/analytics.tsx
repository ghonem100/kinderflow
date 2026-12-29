'use client';

import {
  ALERT_RULES,
  OVERDUE_ALERT_DAYS,
  analyticsSettingsInputSchema,
  type AlertRule,
  type RequestBodyOf,
  type components,
} from '@kf/contracts';
import { formatNumber } from '@kf/i18n';
import { Button, Input, Select, toast } from '@kf/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { PercentInput } from '@/components/billing/rules';
import { versionTag } from '@/components/children/data';
import { Checkbox, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import type { Schema } from '@/lib/forms';
import { useForm } from '@/lib/use-form';

type Analytics = components['schemas']['AnalyticsSettings'];

/** What the nursery aims at, and when its dashboard warns. Not there until the server serves it. */
export function AnalyticsSettings() {
  const t = useTranslations('analyticsSettings');
  const api = useApi();
  const { surface } = useViewer();
  const { data, refetch } = useQuery({
    queryKey: queryKey(surface, 'settings', {}),
    queryFn: ({ signal }) => api.request('get', '/settings', { signal }),
    select: (answer) => answer.data,
  });
  if (!data?.analytics) return null;
  return (
    <section
      aria-labelledby="analytics-settings"
      className="flex max-w-form flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1"
    >
      <h2 id="analytics-settings" className="text-h2 font-semibold">
        {t('title')}
      </h2>
      <Form
        key={data.version}
        analytics={data.analytics}
        version={data.version}
        reload={() => void refetch()}
      />
    </section>
  );
}

/** The part of the settings that this form holds. Problems keep the address they have in the body. */
const schema: Schema = {
  safeParse: (body) => {
    const parsed = analyticsSettingsInputSchema.safeParse(
      (body as { analytics: unknown }).analytics,
    );
    if (parsed.success) return parsed;
    const issues = parsed.error.issues.map(({ path }) => ({ path: ['analytics', ...path] }));
    return { success: false, error: { issues } };
  },
};

const PERCENTS = [
  { name: 'occupancy_target_bp', label: 'occupancyTarget' },
  { name: 'collection_target_bp', label: 'collectionTarget' },
  { name: 'engagement_target_bp', label: 'engagementTarget' },
  { name: 'occupancy_drop_bp', label: 'drop' },
] as const;

function Form({
  analytics,
  version,
  reload,
}: {
  analytics: Analytics;
  version: number;
  reload: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const queries = useQueryClient();
  const { can, surface } = useViewer();
  const [off, setOff] = useState<readonly AlertRule[]>(analytics.alerts_off);
  const [days, setDays] = useState<number>(analytics.overdue_days);
  const changes = can('settings:update');
  const form = useForm({
    schema,
    shape: ({ analytics: values }) => ({
      analytics: { ...(values as object), overdue_days: days, alerts_off: off },
    }),
    send: (body: RequestBodyOf<'/settings', 'patch'>) =>
      api.request('patch', '/settings', { ifMatch: versionTag(version), body }),
    onDone: () => {
      toast.success(t('common.saved'));
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'settings') });
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'analytics') });
    },
  });
  return (
    <form {...form.handlers} noValidate className="flex flex-col gap-4">
      <Failure error={form.failure} />
      {form.failure ? (
        <Button variant="secondary" className="self-start" onClick={reload}>
          {t('ai.reload')}
        </Button>
      ) : null}
      <fieldset disabled={!changes} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">{t('analyticsSettings.title')}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {PERCENTS.map(({ name, label }) => (
            <PercentInput
              key={name}
              label={t(`analyticsSettings.${label}`)}
              {...(label === 'drop' ? { helper: t('analyticsSettings.dropHelp') } : {})}
              name={`/analytics/${name}`}
              value={analytics[name]}
              error={form.messageFor(`/analytics/${name}`)}
            />
          ))}
          <Select
            label={t('analyticsSettings.overdueDays')}
            value={days}
            onChange={({ target }) => {
              form.forget();
              setDays(Number(target.value));
            }}
          >
            {OVERDUE_ALERT_DAYS.map((value) => (
              <option key={value} value={value}>
                {t('analyticsSettings.days', { days: formatNumber(value, locale) })}
              </option>
            ))}
          </Select>
          {(
            [
              ['overdue_count', 'overdueCount'],
              ['incident_hours', 'incidentHours'],
            ] as const
          ).map(([name, label]) => (
            <Input
              key={name}
              label={t(`analyticsSettings.${label}`)}
              helper={t(`analyticsSettings.${label}Help`)}
              name={`/analytics/${name}`}
              data-integer
              inputMode="numeric"
              autoComplete="off"
              requiredText={t('common.required')}
              defaultValue={analytics[name]}
              error={form.messageFor(`/analytics/${name}`)}
            />
          ))}
        </div>
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 font-medium">{t('analyticsSettings.alerts')}</legend>
          {ALERT_RULES.map((rule) => (
            <Checkbox
              key={rule}
              label={t(`analyticsSettings.rules.${rule}`)}
              checked={!off.includes(rule)}
              onChange={({ target }) => {
                form.forget();
                setOff(target.checked ? off.filter((entry) => entry !== rule) : [...off, rule]);
              }}
            />
          ))}
        </fieldset>
        {changes ? (
          <Button type="submit" className="self-start" loading={form.pending}>
            {t('common.save')}
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}
