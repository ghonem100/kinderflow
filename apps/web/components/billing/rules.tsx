'use client';

import {
  DISCOUNT_RULE_TYPE,
  discountRuleCreateRequestSchema,
  discountRuleUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { amountText } from '@kf/i18n';
import { Button, Input, Select, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { AmountInput } from '@/components/amount-input';
import { ChildNameFields } from '@/components/children/child-forms';
import { versionTag } from '@/components/children/data';
import { Action } from '@/components/children/guardians';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { Money } from '@/components/money';
import { useViewer } from '@/components/roles';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import {
  CURRENCY,
  useDiscountRules,
  useFeePlans,
  usePercent,
  useRefreshBilling,
  type DiscountRule,
} from './data';

type Open = { kind: 'add' } | { kind: 'edit' | 'archive'; rule: DiscountRule };

/** Discounts that apply by themselves, in the order in which they apply (BR-07). */
export function DiscountRules() {
  const t = useTranslations();
  const locale = useLocale();
  const { can } = useViewer();
  const rules = useDiscountRules();
  const plans = useFeePlans();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const planName = (id: string) => plans.data?.find((plan) => plan.id === id)?.name[locale] ?? '…';
  return (
    <>
      <p className="mb-4 max-w-form text-secondary">{t('billing.rulesIntro')}</p>
      {can('fee-plan:create') ? (
        <Button icon={<Plus />} className="mb-4" onClick={() => setOpen({ kind: 'add' })}>
          {t('billing.addRule')}
        </Button>
      ) : null}
      <Loaded query={rules}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('billing.noRules')}</p>
          ) : (
            <ol className="flex max-w-form flex-col gap-4">
              {rows.map((rule, index) => (
                <li
                  key={rule.id}
                  className="flex gap-4 rounded-md border border-default bg-surface p-4 shadow-1"
                >
                  <span aria-hidden className="tabular text-h3 font-semibold text-secondary">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-h3 font-semibold">
                      <bdi>{rule.name[locale]}</bdi>
                    </h2>
                    <Terms rule={rule} />
                    <p className="text-body-sm text-secondary">
                      {rule.fee_plan_id
                        ? t('billing.onlyPlan', { plan: planName(rule.fee_plan_id) })
                        : t('billing.everyPlan')}
                    </p>
                    <div className="-mx-3 -mb-2 mt-2 flex flex-wrap empty:hidden">
                      {can('fee-plan:update') ? (
                        <Action onClick={() => setOpen({ kind: 'edit', rule })}>
                          {t('common.edit')}
                        </Action>
                      ) : null}
                      {can('fee-plan:archive') ? (
                        <Action onClick={() => setOpen({ kind: 'archive', rule })}>
                          {t('billing.archive')}
                        </Action>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )
        }
      </Loaded>
      {open?.kind === 'add' ? (
        <RuleSheet
          position={Math.min(1000, Math.max(0, ...(rules.data ?? []).map((r) => r.position)) + 1)}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'edit' ? (
        <RuleSheet rule={open.rule} position={open.rule.position} onClose={close} />
      ) : null}
      {open?.kind === 'archive' ? <ArchiveRule rule={open.rule} onClose={close} /> : null}
    </>
  );
}

function Terms({ rule: { amount_minor, rate_bp, tiers } }: { rule: DiscountRule }) {
  const t = useTranslations('billing');
  const percent = usePercent();
  if (amount_minor !== null) {
    return (
      <p>
        {t.rich('fixedTerms', {
          amount: () => <Money value={{ amount_minor, currency: CURRENCY }} />,
        })}
      </p>
    );
  }
  if (rate_bp !== null) return <p>{t('percentTerms', { rate: percent(rate_bp) })}</p>;
  return (
    <ul>
      {tiers.map((tier) => (
        <li key={tier.from_child}>
          {t('tierTerms', { child: tier.from_child, rate: percent(tier.rate_bp) })}
        </li>
      ))}
    </ul>
  );
}

const MAX_TIERS = 10;

function RuleSheet({
  rule,
  position,
  onClose,
}: {
  rule?: DiscountRule;
  position: number;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshBilling();
  const plans = useFeePlans();
  const next = useRef(0);
  const [type, setType] = useState<DiscountRule['type']>(rule?.type ?? 'SIBLING');
  const [tiers, setTiers] = useState<{ key: string; tier: DiscountRule['tiers'][number] | null }[]>(
    () =>
      rule?.tiers.map((tier) => ({ key: `t${tier.from_child}`, tier })) ?? [
        { key: 'first', tier: null },
      ],
  );
  const form = useForm({
    schema: rule ? discountRuleUpdateRequestSchema : discountRuleCreateRequestSchema,
    changesOnly: Boolean(rule),
    send: async (body: RequestBodyOf<'/discount-rules', 'post'>) => {
      if (rule) {
        await api.request('patch', '/discount-rules/{id}', {
          params: { id: rule.id },
          ifMatch: versionTag(rule.version),
          body,
        });
      } else await api.request('post', '/discount-rules', { body });
    },
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  const tierProblem = form.messageFor('/tiers');
  return (
    <Sheet title={t(rule ? 'billing.editRule' : 'billing.addRule')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        {rule ? null : (
          <Select
            label={t('billing.ruleType')}
            name="/type"
            value={type}
            onChange={({ target }) => {
              form.forget();
              setType(target.value as DiscountRule['type']);
            }}
          >
            {DISCOUNT_RULE_TYPE.map((value) => (
              <option key={value} value={value}>
                {t(`billing.ruleTypes.${value}`)}
              </option>
            ))}
          </Select>
        )}
        <ChildNameFields {...(rule ? { name: rule.name } : {})} messageFor={form.messageFor} />
        {type === 'FIXED' ? (
          <AmountInput
            currency={CURRENCY}
            label={t('billing.amountPerCycle')}
            name="/amount_minor"
            requiredText={t('common.required')}
            defaultValue={rule?.amount_minor ? amountText(rule.amount_minor, CURRENCY) : ''}
            error={form.messageFor('/amount_minor')}
          />
        ) : null}
        {type === 'PERCENTAGE' ? (
          <PercentInput
            name="/rate_bp"
            value={rule?.rate_bp ?? null}
            error={form.messageFor('/rate_bp')}
          />
        ) : null}
        {type === 'SIBLING' ? (
          <fieldset
            data-pointer="/tiers"
            tabIndex={-1}
            aria-describedby="tiers-help"
            className="flex min-w-0 flex-col gap-4 rounded-md border border-default p-4 outline-none"
          >
            <legend className="px-1 font-semibold">{t('billing.tiers')}</legend>
            <p id="tiers-help" className="text-body-sm text-secondary">
              {t('billing.tiersHelp')}
            </p>
            {tierProblem ? <p className="text-danger-600">{t('billing.tiersTwice')}</p> : null}
            {tiers.map(({ key, tier }, index) => (
              <div key={key} className="flex flex-wrap items-start gap-3">
                <Input
                  label={t('billing.fromChild')}
                  name={`/tiers/${index}/from_child`}
                  data-integer
                  inputMode="numeric"
                  autoComplete="off"
                  className="flex-1"
                  requiredText={t('common.required')}
                  defaultValue={tier?.from_child ?? index + 2}
                  error={form.messageFor(`/tiers/${index}/from_child`)}
                />
                <PercentInput
                  name={`/tiers/${index}/rate_bp`}
                  className="flex-1"
                  value={tier?.rate_bp ?? null}
                  error={form.messageFor(`/tiers/${index}/rate_bp`)}
                />
                {tiers.length > 1 ? (
                  <Button
                    variant="ghost"
                    className="mt-6 px-3"
                    aria-label={t('billing.removeTier', { number: index + 1 })}
                    onClick={() => {
                      form.forget();
                      setTiers(tiers.filter((row) => row.key !== key));
                    }}
                  >
                    {t('common.remove')}
                  </Button>
                ) : null}
              </div>
            ))}
            {tiers.length < MAX_TIERS ? (
              <Button
                variant="secondary"
                className="self-start"
                onClick={() =>
                  setTiers([...tiers, { key: `new-${(next.current += 1)}`, tier: null }])
                }
              >
                {t('billing.addTier')}
              </Button>
            ) : null}
          </fieldset>
        ) : null}
        <Select
          // The list arrives later, and the control takes its first value from it.
          key={plans.data ? 'ready' : 'loading'}
          label={t('billing.appliesTo')}
          name="/fee_plan_id"
          data-nullable
          defaultValue={rule?.fee_plan_id ?? ''}
          error={form.messageFor('/fee_plan_id')}
        >
          <option value="">{t('billing.everyPlan')}</option>
          {plans.data || !rule?.fee_plan_id ? null : <option value={rule.fee_plan_id}>…</option>}
          {plans.data?.map(({ id, name }) => (
            <option key={id} value={id}>
              {name[locale]}
            </option>
          ))}
        </Select>
        <Input
          label={t('billing.position')}
          helper={t('billing.positionHelp')}
          name="/position"
          data-integer
          inputMode="numeric"
          autoComplete="off"
          requiredText={t('common.required')}
          defaultValue={position}
          error={form.messageFor('/position')}
        />
        <Button type="submit" loading={form.pending} className="mt-2 min-h-touch-lg">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

/** Typed as a percentage, sent as basis points (`lib/forms.ts`). */
export function PercentInput({
  label,
  helper,
  name,
  value,
  error,
  className,
}: {
  label?: string;
  helper?: string;
  name: string;
  value: number | null;
  error: string | undefined;
  className?: string;
}) {
  const t = useTranslations();
  return (
    <Input
      label={label ?? t('billing.percent')}
      {...(helper ? { helper } : {})}
      name={name}
      data-percent
      inputMode="decimal"
      autoComplete="off"
      dir="ltr"
      suffix="%"
      className={className}
      requiredText={t('common.required')}
      // Basis points are hundredths of a percent, as piastres are of a pound.
      defaultValue={value === null ? '' : amountText(value, CURRENCY)}
      error={error}
    />
  );
}

function ArchiveRule({ rule, onClose }: { rule: DiscountRule; onClose: () => void }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshBilling();
  const archive = useMutation({
    mutationFn: () =>
      api.request('post', '/discount-rules/{id}/archive', {
        params: { id: rule.id },
        ifMatch: versionTag(rule.version),
      }),
    onSuccess: () => {
      toast.success(t('archived'));
      onClose();
      void refresh();
    },
  });
  return (
    <Confirm
      title={t('archiveTitle', { name: rule.name[locale] })}
      body={t('archiveRuleBody')}
      action={t('archive')}
      pending={archive.isPending}
      failure={<Failure error={archive.error} />}
      onConfirm={() => archive.mutate()}
      onClose={onClose}
    />
  );
}
