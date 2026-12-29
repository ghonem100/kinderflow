'use client';

import {
  LATE_FEE_TYPE,
  billingSettingsInputSchema,
  type RequestBodyOf,
  type components,
} from '@kf/contracts';
import { amountText } from '@kf/i18n';
import { Button, Input, Select, Textarea, toast } from '@kf/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { AmountInput } from '@/components/amount-input';
import { PercentInput } from '@/components/billing/rules';
import { versionTag } from '@/components/children/data';
import { Checkbox, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey, resourceKey } from '@/lib/api/query';
import type { Schema } from '@/lib/forms';
import { useForm } from '@/lib/use-form';

type Billing = components['schemas']['BillingSettings'];
type LateFee = NonNullable<Billing['late_fee']>;

/** Due dates, reminders, late fees and how to pay. Not there until the server serves them. */
export function BillingSettings() {
  const t = useTranslations('billingSettings');
  const api = useApi();
  const { surface } = useViewer();
  const { data, refetch } = useQuery({
    queryKey: queryKey(surface, 'settings', {}),
    queryFn: ({ signal }) => api.request('get', '/settings', { signal }),
    select: (answer) => answer.data,
  });
  if (!data?.billing) return null;
  return (
    <section className="flex max-w-form flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1">
      <h2 className="text-h2 font-semibold">{t('title')}</h2>
      <Form
        key={data.version}
        billing={data.billing}
        version={data.version}
        reload={() => void refetch()}
      />
    </section>
  );
}

/** The part of the settings that this form holds. Problems keep the address they have in the body. */
const schema: Schema = {
  safeParse: (body) => {
    const parsed = billingSettingsInputSchema.safeParse((body as { billing: unknown }).billing);
    if (parsed.success) return parsed;
    const issues = parsed.error.issues.map(({ path }) => ({
      // A list of days is one control.
      path: ['billing', ...(path[0] === 'reminder_days' ? path.slice(0, 1) : path)],
    }));
    return { success: false, error: { issues } };
  },
};

/** `3، 7, 14` as numbers. What is no number stays, and the schema refuses it. */
const daysIn = (text: unknown): unknown[] =>
  typeof text === 'string'
    ? text
        .split(/[\s,،]+/)
        .filter(Boolean)
        .map((day) => {
          const latin = day.replace(/[\u0660-\u0669]/g, (digit) =>
            String(digit.charCodeAt(0) & 0xf),
          );
          return /^\d{1,4}$/.test(latin) ? Number(latin) : day;
        })
    : [];

function Form({
  billing,
  version,
  reload,
}: {
  billing: Billing;
  version: number;
  reload: () => void;
}) {
  const t = useTranslations();
  const api = useApi();
  const queries = useQueryClient();
  const { can, surface } = useViewer();
  const { currency, due_days, reminder_days, late_fee, payment_instructions } = billing;
  const [charges, setCharges] = useState(late_fee !== null);
  const [type, setType] = useState<LateFee['type']>(late_fee?.type ?? 'FLAT');
  const changes = can('settings:update');
  const form = useForm({
    schema,
    shape: ({ billing: values }) => {
      const {
        reminder_days: days,
        late_fee: fee,
        payment_instructions: texts,
        ...rest
      } = values as Record<string, unknown>;
      return {
        billing: {
          ...rest,
          reminder_days: daysIn(days),
          late_fee: charges
            ? { amount_minor: null, rate_bp: null, ...(fee as object | undefined), type }
            : null,
          payment_instructions: texts && Object.keys(texts as object).length > 0 ? texts : null,
        },
      };
    },
    send: (body: RequestBodyOf<'/settings', 'patch'>) =>
      api.request('patch', '/settings', { ifMatch: versionTag(version), body }),
    onDone: () => {
      toast.success(t('common.saved'));
      void queries.invalidateQueries({ queryKey: resourceKey(surface, 'settings') });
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
        <legend className="sr-only">{t('billingSettings.title')}</legend>
        <Input
          label={t('billingSettings.dueDays')}
          helper={t('billingSettings.dueDaysHelp')}
          name="/billing/due_days"
          data-integer
          inputMode="numeric"
          autoComplete="off"
          requiredText={t('common.required')}
          defaultValue={due_days}
          error={form.messageFor('/billing/due_days')}
        />
        <Input
          label={t('billingSettings.reminders')}
          helper={t('billingSettings.remindersHelp')}
          name="/billing/reminder_days"
          dir="ltr"
          autoComplete="off"
          defaultValue={reminder_days.join(', ')}
          error={form.messageFor('/billing/reminder_days')}
        />
        <Checkbox
          label={t('billingSettings.lateFee')}
          helper={t('billingSettings.lateFeeHelp')}
          checked={charges}
          onChange={({ target }) => {
            form.forget();
            setCharges(target.checked);
          }}
        />
        {charges ? (
          <div className="grid gap-4 rounded-md border border-default p-4 sm:grid-cols-2">
            <Select
              label={t('billingSettings.lateFeeType')}
              value={type}
              onChange={({ target }) => {
                form.forget();
                setType(target.value as LateFee['type']);
              }}
            >
              {LATE_FEE_TYPE.map((value) => (
                <option key={value} value={value}>
                  {t(`billingSettings.lateFeeTypes.${value}`)}
                </option>
              ))}
            </Select>
            {type === 'FLAT' ? (
              <AmountInput
                currency={currency}
                label={t('billing.amount')}
                name="/billing/late_fee/amount_minor"
                requiredText={t('common.required')}
                defaultValue={
                  late_fee?.amount_minor ? amountText(late_fee.amount_minor, currency) : ''
                }
                error={form.messageFor('/billing/late_fee/amount_minor')}
              />
            ) : (
              <PercentInput
                name="/billing/late_fee/rate_bp"
                value={late_fee?.rate_bp ?? null}
                error={form.messageFor('/billing/late_fee/rate_bp')}
              />
            )}
            <Input
              label={t('billingSettings.grace')}
              helper={t('billingSettings.graceHelp')}
              name="/billing/late_fee/grace_days"
              data-integer
              inputMode="numeric"
              autoComplete="off"
              requiredText={t('common.required')}
              defaultValue={late_fee?.grace_days ?? 0}
              error={form.messageFor('/billing/late_fee/grace_days')}
            />
          </div>
        ) : null}
        {(['ar', 'en'] as const).map((language) => (
          <Textarea
            key={language}
            label={t(`billingSettings.instructions.${language}`)}
            {...(language === 'ar' ? { helper: t('billingSettings.instructionsHelp') } : {})}
            name={`/billing/payment_instructions/${language}`}
            lang={language}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            rows={4}
            maxLength={1000}
            defaultValue={payment_instructions?.[language] ?? ''}
            error={
              form.problemAt(`/billing/payment_instructions/${language}`)
                ? t('billingSettings.bothLanguages')
                : undefined
            }
          />
        ))}
        {changes ? (
          <Button type="submit" className="self-start" loading={form.pending}>
            {t('common.save')}
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}
