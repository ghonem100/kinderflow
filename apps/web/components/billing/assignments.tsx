'use client';

import {
  feeAssignmentCreateRequestSchema,
  feeAssignmentUpdateRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDay } from '@kf/i18n';
import { Button, Input, Select, toast } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ChildSearch } from '@/components/children/child-search';
import { today, versionTag } from '@/components/children/data';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { ApiError } from '@/lib/api/error';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useFeeAssignments, useFeePlans, useRefreshBilling, type FeeAssignment } from './data';
import { Components } from './plans';

/** A child's name is all that this page shows of a child (FL-04). */
export function PlanOfChildren() {
  const t = useTranslations('billing');
  const locale = useLocale();
  const [child, setChild] = useState<{ id: string; name: string } | null>(null);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div>
        <p className="mb-4 text-secondary">{t('childrenIntro')}</p>
        <ChildSearch>
          {({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-pressed={child?.id === id}
              onClick={() => setChild({ id, name: name[locale] })}
              className="focus-ring flex min-h-touch w-full items-center rounded-sm px-2 text-start aria-pressed:bg-primary-100 aria-pressed:font-semibold"
            >
              <bdi>{name[locale]}</bdi>
            </button>
          )}
        </ChildSearch>
      </div>
      {child ? (
        <section className="rounded-lg border border-default bg-surface p-4 shadow-1">
          <h2 className="mb-4 text-h3 font-semibold">
            <bdi>{child.name}</bdi>
          </h2>
          <ChildPlan key={child.id} childId={child.id} name={child.name} />
        </section>
      ) : null}
    </div>
  );
}

const covers = ({ starts_on, ends_on }: FeeAssignment, day: string) =>
  starts_on <= day && (ends_on === null || ends_on >= day);

/** The plan of one child, the ones before it, and the way to change it. */
export function ChildPlan({ childId, name }: { childId: string; name: string }) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { can } = useViewer();
  const assignments = useFeeAssignments(childId);
  const [open, setOpen] = useState<'assign' | 'days' | null>(null);
  const close = () => setOpen(null);
  return (
    <Loaded query={assignments}>
      {(rows) => {
        const [latest] = rows;
        const current = rows.find((row) => covers(row, today()));
        const shown = current ?? latest;
        // Days of one child never overlap, so a plan without a last day comes first.
        const free = !latest || latest.ends_on !== null;
        return (
          <div className="flex flex-col gap-4">
            {rows.length === 0 ? (
              <p className="rounded-md bg-warning-100 p-3 font-medium">{t('noPlanYet')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {rows.map((row) => (
                  <li key={row.id}>
                    <span className="font-medium">
                      <bdi>{row.fee_plan.name[locale]}</bdi>
                    </span>
                    <span className="block text-body-sm text-secondary">
                      {row.ends_on
                        ? t('fromTo', {
                            from: formatDay(row.starts_on, locale),
                            to: formatDay(row.ends_on, locale),
                          })
                        : t('since', { from: formatDay(row.starts_on, locale) })}
                      {row === current ? ` · ${t('current')}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {shown?.fee_plan.components ? (
              <Components
                components={shown.fee_plan.components}
                currency={shown.fee_plan.currency}
              />
            ) : null}
            <div className="flex flex-wrap gap-3 empty:hidden">
              {can('fee-assignment:create') && free ? (
                <Button onClick={() => setOpen('assign')}>{t('assign')}</Button>
              ) : null}
              {can('fee-assignment:update') && latest ? (
                <Button variant="secondary" onClick={() => setOpen('days')}>
                  {t('changeDays')}
                </Button>
              ) : null}
            </div>
            {can('fee-assignment:create') && !free ? (
              <p className="text-body-sm text-secondary">{t('changePlanHelp')}</p>
            ) : null}
            {open === 'assign' ? (
              <AssignPlan childId={childId} name={name} after={latest?.ends_on} onClose={close} />
            ) : null}
            {open === 'days' && latest ? (
              <ChangeDays childId={childId} assignment={latest} onClose={close} />
            ) : null}
          </div>
        );
      }}
    </Loaded>
  );
}

const nextDay = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function AssignPlan({
  childId,
  name,
  from,
  after,
  onClose,
}: {
  childId: string;
  name: string;
  /** The first day that the form suggests. */
  from?: string;
  /** The last day of the plan before this one. */
  after?: string | null | undefined;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshBilling();
  const plans = useFeePlans();
  const form = useForm({
    schema: feeAssignmentCreateRequestSchema,
    send: (body: RequestBodyOf<'/children/{id}/fee-assignment', 'post'>) =>
      api.request('post', '/children/{id}/fee-assignment', { params: { id: childId }, body }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  const overlaps =
    form.failure instanceof ApiError && form.failure.code === 'DUPLICATE_RESOURCE'
      ? t('billing.overlap')
      : undefined;
  return (
    <Sheet title={t('billing.assignTitle', { name })} onClose={onClose}>
      <Loaded query={plans}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-secondary">{t('billing.noPlans')}</p>
          ) : (
            <form {...form.handlers} noValidate className="flex flex-col gap-4">
              <Failure error={form.failure} message={overlaps} />
              <Select
                label={t('billing.plan')}
                name="/fee_plan_id"
                requiredText={t('common.required')}
                defaultValue={rows.length === 1 ? rows[0]!.id : ''}
                error={form.messageFor('/fee_plan_id')}
              >
                <option value="">{t('common.choose')}</option>
                {rows.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name[locale]}
                  </option>
                ))}
              </Select>
              <Input
                type="date"
                label={t('billing.firstDay')}
                helper={t('billing.firstDayHelp')}
                name="/starts_on"
                requiredText={t('common.required')}
                defaultValue={from ?? (after && after >= today() ? nextDay(after) : today())}
                error={form.messageFor('/starts_on')}
              />
              <Input
                type="date"
                label={t('billing.lastDay')}
                helper={t('billing.lastDayHelp')}
                name="/ends_on"
                data-nullable
                error={form.messageFor('/ends_on')}
              />
              <Button type="submit" loading={form.pending} className="mt-2 min-h-touch-lg">
                {t('billing.assign')}
              </Button>
            </form>
          )
        }
      </Loaded>
    </Sheet>
  );
}

function ChangeDays({
  childId,
  assignment,
  onClose,
}: {
  childId: string;
  assignment: FeeAssignment;
  onClose: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const refresh = useRefreshBilling();
  const form = useForm({
    schema: feeAssignmentUpdateRequestSchema,
    changesOnly: true,
    send: (body: RequestBodyOf<'/children/{id}/fee-assignment', 'patch'>) =>
      api.request('patch', '/children/{id}/fee-assignment', {
        params: { id: childId },
        ifMatch: versionTag(assignment.version),
        body,
      }),
    onDone: () => {
      void refresh();
      toast.success(t('common.saved'));
      onClose();
    },
  });
  return (
    <Sheet title={assignment.fee_plan.name[locale]} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <Failure error={form.failure} />
        <Input
          type="date"
          label={t('billing.firstDay')}
          name="/starts_on"
          requiredText={t('common.required')}
          defaultValue={assignment.starts_on}
          error={form.messageFor('/starts_on')}
        />
        <Input
          type="date"
          label={t('billing.lastDay')}
          helper={t('billing.lastDayHelp')}
          name="/ends_on"
          data-nullable
          defaultValue={assignment.ends_on ?? ''}
          error={form.messageFor('/ends_on')}
        />
        <Button type="submit" loading={form.pending} className="mt-2 min-h-touch-lg">
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}
