'use client';

import {
  FEE_COMPONENT_TYPE,
  FEE_PERIOD,
  feePlanCreateRequestSchema,
  feePlanUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { amountText } from '@kf/i18n';
import { Badge, Button, Input, Select, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Archive, Plus, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { AmountInput } from '@/components/amount-input';
import { ChildNameFields } from '@/components/children/child-forms';
import { versionTag } from '@/components/children/data';
import { Action } from '@/components/children/guardians';
import { Card, Loaded } from '@/components/children/section';
import { Checkbox, Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { Tabs } from '@/components/tabs';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { PlanOfChildren } from './assignments';
import {
  CURRENCY,
  useFeePlans,
  useRefreshBilling,
  useRefusal,
  type FeeComponent,
  type FeePlan,
} from './data';
import { DiscountRules } from './rules';

const TABS = ['plans', 'discounts', 'children', 'archived'] as const;

/** What the nursery charges: its plans, the discounts on them, and who has which. */
export function FeePlans() {
  const t = useTranslations();
  return (
    <>
      <h1 className="mb-4 text-h1 font-semibold">{t('sections.fee-plans')}</h1>
      <Tabs
        label={t('sections.fee-plans')}
        tabs={TABS.map((id) => ({ id, label: t(`billing.planTabs.${id}`) }))}
      >
        {(tab) =>
          tab === 'discounts' ? (
            <DiscountRules />
          ) : tab === 'children' ? (
            <PlanOfChildren />
          ) : (
            <PlanList key={tab} archived={tab === 'archived'} />
          )
        }
      </Tabs>
    </>
  );
}

type Open = { kind: 'add' } | { kind: 'edit' | 'archive'; plan: FeePlan };

function PlanList({ archived }: { archived: boolean }) {
  const t = useTranslations('billing');
  const { can } = useViewer();
  const plans = useFeePlans(archived);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      {can('fee-plan:create') && !archived ? (
        <Button icon={<Plus />} className="mb-4" onClick={() => setOpen({ kind: 'add' })}>
          {t('addPlan')}
        </Button>
      ) : null}
      <Loaded query={plans}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t(archived ? 'noArchivedPlans' : 'noPlans')}</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {rows.map((plan) => (
                <PlanCard key={plan.id} plan={plan} onOpen={setOpen} />
              ))}
            </ul>
          )
        }
      </Loaded>
      {open?.kind === 'add' ? <PlanSheet onClose={close} /> : null}
      {open?.kind === 'edit' ? <PlanSheet plan={open.plan} onClose={close} /> : null}
      {open?.kind === 'archive' ? <ArchivePlan plan={open.plan} onClose={close} /> : null}
    </>
  );
}

function PlanCard({ plan, onOpen }: { plan: FeePlan; onOpen: (open: Open) => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const { name, components, active_assignments, archived_at } = plan;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-h3 font-semibold">
          <bdi>{name[locale]}</bdi>
        </h2>
        <Badge icon={archived_at ? Archive : Users}>
          {archived_at
            ? t('billing.planTabs.archived')
            : t('billing.planChildren', { count: active_assignments })}
        </Badge>
      </div>
      {components ? <Components components={components} currency={plan.currency} /> : null}
      {archived_at ? null : (
        <div className="-mx-3 -mb-2 mt-auto flex flex-wrap border-t border-default pt-2 empty:hidden">
          {can('fee-plan:update') ? (
            <Action onClick={() => onOpen({ kind: 'edit', plan })}>{t('common.edit')}</Action>
          ) : null}
          {can('fee-plan:archive') ? (
            <Action onClick={() => onOpen({ kind: 'archive', plan })}>
              {t('billing.archive')}
            </Action>
          ) : null}
        </div>
      )}
    </Card>
  );
}

export function Components({
  components,
  currency,
}: {
  components: readonly FeeComponent[];
  currency: string;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  return (
    <ul className="divide-y divide-default">
      {components.map(({ id, name, amount_minor, period, discountable }) => (
        <li key={id} className="flex items-baseline justify-between gap-4 py-2">
          <span>
            <bdi>{name[locale]}</bdi>
            <span className="block text-body-sm text-secondary">
              {[t(`periods.${period}`), ...(discountable ? [] : [t('noDiscount')])].join(' · ')}
            </span>
          </span>
          <Money value={{ amount_minor, currency }} />
        </li>
      ))}
    </ul>
  );
}

const MAX_COMPONENTS = 20;

/** A component keeps its id through an edit, or a one-time fee would be billed again. */
const shape = ({ components = [], ...rest }: Record<string, unknown>) => ({ ...rest, components });

function PlanSheet({ plan, onClose }: { plan?: FeePlan; onClose: () => void }) {
  const t = useTranslations();
  const api = useApi();
  const refresh = useRefreshBilling();
  const next = useRef(0);
  const [rows, setRows] = useState<{ key: string; component: FeeComponent | null }[]>(
    () =>
      plan?.components?.map((component) => ({ key: component.id, component })) ?? [
        { key: 'first', component: null },
      ],
  );
  const form = useForm({
    schema: plan ? feePlanUpdateRequestSchema : feePlanCreateRequestSchema,
    changesOnly: Boolean(plan),
    shape,
    send: async (body: RequestBodyOf<'/fee-plans', 'post'>) => {
      if (plan) {
        await api.request('patch', '/fee-plans/{id}', {
          params: { id: plan.id },
          ifMatch: versionTag(plan.version),
          body,
        });
      } else await api.request('post', '/fee-plans', { body });
    },
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  const missing = form.messageFor('/components');
  const currency = plan?.currency ?? CURRENCY;
  return (
    <Sheet title={t(plan ? 'billing.editPlan' : 'billing.addPlan')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-6">
        <Failure error={form.failure} />
        {plan ? <p className="rounded-md bg-primary-100 p-3">{t('billing.planChange')}</p> : null}
        <ChildNameFields {...(plan ? { name: plan.name } : {})} messageFor={form.messageFor} />
        <div
          role="group"
          aria-label={t('billing.components')}
          aria-describedby={missing ? 'components-problem' : undefined}
          data-pointer="/components"
          tabIndex={-1}
          className="flex flex-col gap-6 outline-none"
        >
          {missing ? (
            <p id="components-problem" className="text-danger-600">
              {t('billing.oneComponent')}
            </p>
          ) : null}
          {rows.map(({ key, component }, index) => {
            const at = `/components/${index}`;
            const title = t('billing.component', { number: index + 1 });
            return (
              <fieldset
                key={key}
                className="flex min-w-0 flex-col gap-4 rounded-md border border-default p-4"
              >
                <legend className="px-1 font-semibold">{title}</legend>
                {component ? <input type="hidden" name={`${at}/id`} value={component.id} /> : null}
                <Select
                  label={t('billing.componentType')}
                  name={`${at}/type`}
                  requiredText={t('common.required')}
                  defaultValue={component?.type ?? ''}
                  error={form.messageFor(`${at}/type`)}
                >
                  <option value="">{t('common.choose')}</option>
                  {FEE_COMPONENT_TYPE.map((type) => (
                    <option key={type} value={type}>
                      {t(`billing.componentTypes.${type}`)}
                    </option>
                  ))}
                </Select>
                {(['ar', 'en'] as const).map((language) => (
                  <Input
                    key={language}
                    label={t(`billing.familyReads.${language}`)}
                    name={`${at}/name/${language}`}
                    lang={language}
                    dir={language === 'ar' ? 'rtl' : 'ltr'}
                    maxLength={200}
                    requiredText={t('common.required')}
                    defaultValue={component?.name[language] ?? ''}
                    error={form.messageFor(`${at}/name/${language}`)}
                  />
                ))}
                <AmountInput
                  currency={currency}
                  label={t('billing.amount')}
                  name={`${at}/amount_minor`}
                  requiredText={t('common.required')}
                  defaultValue={component ? amountText(component.amount_minor, currency) : ''}
                  error={form.messageFor(`${at}/amount_minor`)}
                />
                <Select
                  label={t('billing.period_')}
                  name={`${at}/period`}
                  helper={t('billing.periodHelp')}
                  defaultValue={component?.period ?? 'MONTHLY'}
                  error={form.messageFor(`${at}/period`)}
                >
                  {FEE_PERIOD.map((period) => (
                    <option key={period} value={period}>
                      {t(`billing.periods.${period}`)}
                    </option>
                  ))}
                </Select>
                <Checkbox
                  name={`${at}/discountable`}
                  label={t('billing.discountable')}
                  helper={t('billing.discountableHelp')}
                  defaultChecked={component?.discountable ?? true}
                />
                {rows.length > 1 ? (
                  <Button
                    variant="ghost"
                    className="self-start"
                    aria-label={`${t('common.remove')}: ${title}`}
                    onClick={() => {
                      form.forget();
                      setRows(rows.filter((row) => row.key !== key));
                    }}
                  >
                    {t('common.remove')}
                  </Button>
                ) : null}
              </fieldset>
            );
          })}
        </div>
        {rows.length < MAX_COMPONENTS ? (
          <Button
            variant="secondary"
            icon={<Plus />}
            className="self-start"
            onClick={() =>
              setRows([...rows, { key: `new-${(next.current += 1)}`, component: null }])
            }
          >
            {t('billing.addComponent')}
          </Button>
        ) : null}
        <Button type="submit" loading={form.pending} className="min-h-touch-lg">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function ArchivePlan({ plan, onClose }: { plan: FeePlan; onClose: () => void }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshBilling();
  const refusal = useRefusal();
  const archive = useMutation({
    mutationFn: () =>
      api.request('post', '/fee-plans/{id}/archive', {
        params: { id: plan.id },
        ifMatch: versionTag(plan.version),
      }),
    onSuccess: () => {
      toast.success(t('archived'));
      onClose();
      void refresh();
    },
  });
  return (
    <Confirm
      title={t('archiveTitle', { name: plan.name[locale] })}
      body={t('archiveBody')}
      action={t('archive')}
      pending={archive.isPending}
      failure={<Failure error={archive.error} message={refusal(archive.error)} />}
      onConfirm={() => archive.mutate()}
      onClose={onClose}
    />
  );
}
