'use client';

import { aiSettingsUpdateRequestSchema, type RequestBodyOf, type components } from '@kf/contracts';
import { formatDate, formatDateTime, formatNumber } from '@kf/i18n';
import { Button, toast } from '@kf/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { versionTag } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { Checkbox, Choice, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import { useForm } from '@/lib/use-form';

type Settings = components['schemas']['AiSettings'];
type Usage = components['schemas']['AiUsage'];

export function useAiUsage() {
  const api = useApi();
  const { surface } = useViewer();
  return useQuery({
    queryKey: queryKey(surface, 'ai', { usage: true }),
    queryFn: ({ signal }) => api.request('get', '/ai/usage', { signal }),
    select: ({ data }) => data,
  });
}

/** What an owner decides about AI (RBAC §5). Models and prompts are the platform's, and not here. */
export function AiSettings() {
  const t = useTranslations('ai');
  const api = useApi();
  const { surface } = useViewer();
  const settings = useQuery({
    queryKey: queryKey(surface, 'ai', { settings: true }),
    queryFn: ({ signal }) => api.request('get', '/ai/settings', { signal }),
    select: ({ data }) => data,
  });
  const usage = useAiUsage();
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="flex flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1">
        <h2 className="text-h2 font-semibold">{t('title')}</h2>
        <Loaded query={settings}>
          {(row) => (
            <Form key={row.version} settings={row} reload={() => void settings.refetch()} />
          )}
        </Loaded>
      </section>
      <section className="flex flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1">
        <h2 className="text-h2 font-semibold">{t('usage')}</h2>
        <Loaded query={usage}>{(row) => <UsageCard usage={row} />}</Loaded>
      </section>
    </div>
  );
}

function Form({ settings, reload }: { settings: Settings; reload: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const queries = useQueryClient();
  const { can, surface } = useViewer();
  const { is_available, drafting_enabled, output_language, version } = settings;
  const form = useForm({
    schema: aiSettingsUpdateRequestSchema,
    changesOnly: true,
    send: (body: RequestBodyOf<'/ai/settings', 'patch'>) =>
      api.request('patch', '/ai/settings', { ifMatch: versionTag(version), body }),
    onDone: () => {
      toast.success(t('common.saved'));
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'ai') });
    },
  });
  const changes = can('settings:update');
  return (
    <form {...form.handlers} noValidate className="flex flex-col gap-4">
      {is_available ? null : (
        <p role="status" className="rounded-md bg-warning-100 p-3 font-medium">
          {t('ai.unavailable')}
        </p>
      )}
      <p>{t('ai.intro')}</p>
      <Failure error={form.failure} />
      {form.failure ? (
        <Button variant="secondary" className="self-start" onClick={reload}>
          {t('ai.reload')}
        </Button>
      ) : null}
      <fieldset disabled={!changes} className="flex min-w-0 flex-col gap-4">
        <legend className="sr-only">{t('ai.title')}</legend>
        <Checkbox
          name="/drafting_enabled"
          label={t('ai.enable')}
          helper={t('ai.enableHelp')}
          defaultChecked={drafting_enabled}
          // It can still be switched off, and not on, while the platform offers none.
          disabled={!is_available && !drafting_enabled}
        />
        <Choice
          legend={t('ai.language')}
          name="/output_language"
          defaultValue={output_language}
          options={(['BOTH', 'AR', 'EN'] as const).map((value) => ({
            value,
            label: t(`ai.languages.${value}`),
          }))}
        />
        {changes ? (
          <Button type="submit" className="self-start" loading={form.pending}>
            {t('common.save')}
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}

const MICROS = 1_000_000;

/** How much of today's allowance is gone. */
export function AiQuota({ usage }: { usage: Usage }) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const { tokens_daily_limit: limit, tokens_used_today: used, resets_at } = usage;
  const count = (value: number) => formatNumber(value, locale);
  return (
    <div>
      <p id="ai-quota" className="font-medium">
        {limit === null
          ? t('usedNoLimit', { used: count(used) })
          : t('usedOf', { used: count(used), limit: count(limit) })}
      </p>
      {limit === null ? null : (
        <>
          <div
            role="meter"
            aria-labelledby="ai-quota"
            aria-valuemin={0}
            aria-valuemax={limit}
            aria-valuenow={Math.min(used, limit)}
            className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100"
          >
            <div
              className="h-full rounded-full bg-ai-600"
              style={{
                inlineSize: `${limit === 0 ? 100 : Math.min(100, (used / limit) * 100)}%`,
              }}
            />
          </div>
          <p className="mt-2 text-body-sm text-secondary">
            {t('resets', { time: formatDateTime(resets_at, locale) })}
          </p>
        </>
      )}
    </div>
  );
}

function UsageCard({ usage }: { usage: Usage }) {
  const t = useTranslations('ai');
  const locale = useLocale();
  const { days } = usage;
  const dollars = (micros: number) =>
    formatNumber(micros / MICROS, locale, {
      style: 'currency',
      currency: 'USD',
      // A day of a few drafts costs less than a cent.
      maximumFractionDigits: micros > 0 && micros < MICROS / 100 ? 4 : 2,
    });
  const total = days.reduce((sum, { cost_usd_micros }) => sum + cost_usd_micros, 0);
  const count = (value: number) => formatNumber(value, locale);
  return (
    <>
      <AiQuota usage={usage} />
      {days.length === 0 ? (
        <p className="text-secondary">{t('noUsage')}</p>
      ) : (
        <>
          <Facts
            rows={[
              [t('drafts'), count(days.reduce((sum, { draft_count }) => sum + draft_count, 0))],
              [t('cost'), dollars(total)],
            ]}
          />
          <table className="w-full text-start">
            <caption className="sr-only">{t('byDay')}</caption>
            <thead>
              <tr className="border-b border-default text-body-sm text-secondary">
                {(['day', 'drafts', 'cost'] as const).map((column) => (
                  <th key={column} scope="col" className="py-2 pe-3 text-start font-medium">
                    {t(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map(({ date, draft_count, cost_usd_micros }) => (
                <tr key={date} className="border-b border-default">
                  <th scope="row" className="py-2 pe-3 text-start font-normal">
                    {formatDate(`${date}T12:00:00Z`, locale, { timeZone: 'UTC' })}
                  </th>
                  <td className="py-2 pe-3">{count(draft_count)}</td>
                  <td className="py-2">{dollars(cost_usd_micros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
