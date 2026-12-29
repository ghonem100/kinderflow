'use client';

import {
  tenantDeletionRequestSchema,
  tenantReactivateRequestSchema,
  tenantSuspendRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDateTime, formatNumber } from '@kf/i18n';
import { Button, Input, STATUS, StatusBadge, cn, toast } from '@kf/ui';
import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { BackLink, Panel } from '@/components/billing/parts';
import { versionTag } from '@/components/children/data';
import { Facts, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { GrantForTenant } from './break-glass';
import { useRefresh, useTenant, type TenantDetail } from './data';
import { ReasonField, useBytes } from './parts';
import { TenantExports } from './exports';

/** One nursery as the platform sees it: counts and limits, nothing of its own data (KF-S7-FE-003). */
export function Tenant({ id }: { id: string }) {
  const t = useTranslations();
  const query = useTenant(id);
  return (
    <div className="flex flex-col gap-6">
      <BackLink href="/platform">{t('sections.tenants')}</BackLink>
      <Loaded query={query}>
        {(tenant) => (
          <>
            <Head tenant={tenant} />
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Usage tenant={tenant} />
              <GrantForTenant tenantId={tenant.id} />
            </div>
            <Lifecycle tenant={tenant} />
            <TenantExports tenantId={tenant.id} />
          </>
        )}
      </Loaded>
    </div>
  );
}

function Head({ tenant }: { tenant: TenantDetail }) {
  const t = useTranslations();
  const locale = useLocale();
  const { name, slug, status, suspension, deletion, plan } = tenant;
  const day = (moment: string) => formatDateTime(moment, locale);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-h1 font-semibold">
          <bdi>{name[locale]}</bdi>
        </h1>
        <StatusBadge of="LifecycleStatus" value={status} locale={locale} />
      </div>
      {suspension ? (
        <Notice
          title={t('platform.suspendedSince', { date: day(suspension.since) })}
          reason={suspension.reason}
          more={
            suspension.parents_read_until
              ? t('platform.parentsRead', { date: day(suspension.parents_read_until) })
              : t('platform.parentsShut')
          }
        />
      ) : null}
      {deletion ? (
        <Notice
          title={t('platform.deletionAsked', { date: day(deletion.requested_at) })}
          reason={deletion.reason}
          more={t('platform.purgeAfter', { date: day(deletion.purge_after) })}
        />
      ) : null}
      <Panel title={t('platform.about')}>
        <Facts
          rows={[
            [t('tenants.slug'), <bdi key="s">{slug}</bdi>],
            [t('tenants.plan'), plan ? STATUS.PlanCode[plan][locale] : '—'],
            [t('tenants.contact'), <bdi key="e">{tenant.contact_email ?? '—'}</bdi>],
            [t('tenants.phone'), <bdi key="p">{tenant.contact_phone ?? '—'}</bdi>],
            [t('tenants.created'), day(tenant.created_at)],
            [
              t('platform.lastActive'),
              tenant.last_active_at ? day(tenant.last_active_at) : t('platform.never'),
            ],
          ]}
        />
      </Panel>
    </>
  );
}

const Notice = ({ title, reason, more }: { title: string; reason: string; more: string }) => (
  <div className="flex gap-3 rounded-md border border-s-4 border-default border-s-danger-600 bg-surface p-4 shadow-1">
    <TriangleAlert aria-hidden className="size-5 shrink-0 text-danger-600" />
    <div>
      <p className="font-semibold">{title}</p>
      <p dir="auto">{reason}</p>
      <p className="text-body-sm text-secondary">{more}</p>
    </div>
  </div>
);

const GIGA = 1_000_000_000;

function Usage({ tenant: { usage, limits } }: { tenant: TenantDetail }) {
  const t = useTranslations('platform');
  const locale = useLocale();
  const bytes = useBytes();
  const number = (value: number) => formatNumber(value, locale);
  const limited = [
    {
      id: 'children',
      used: usage.children,
      limit: limits?.max_children ?? null,
      show: number,
    },
    {
      id: 'storage',
      used: usage.storage_bytes,
      limit: limits?.storage_gb ? limits.storage_gb * GIGA : null,
      show: bytes,
    },
    {
      id: 'ai',
      used: usage.ai_tokens_today,
      limit: limits?.ai_tokens_daily ?? null,
      show: number,
    },
  ] as const;
  return (
    <Panel title={t('usage')}>
      <Facts
        rows={[
          [t('branches'), number(usage.branches)],
          [t('staff'), number(usage.staff)],
        ]}
      />
      <ul className="flex flex-col gap-4">
        {limited.map(({ id, used, limit, show }) => {
          const full = limit !== null && used >= limit * 0.9;
          return (
            <li key={id}>
              <p id={`usage-${id}`} className="flex justify-between gap-4">
                <span>{t(`limits.${id}`)}</span>
                <span className="tabular font-medium">
                  {limit === null
                    ? t('noLimit', { used: show(used) })
                    : t('ofLimit', { used: show(used), limit: show(limit) })}
                </span>
              </p>
              {limit === null ? null : (
                <div
                  role="meter"
                  aria-labelledby={`usage-${id}`}
                  aria-valuemin={0}
                  aria-valuemax={limit}
                  aria-valuenow={Math.min(used, limit)}
                  className="mt-1 h-2 overflow-hidden rounded-full bg-sunken"
                >
                  <div
                    className={cn('h-full', full ? 'bg-warning-600' : 'bg-primary-600')}
                    style={{ inlineSize: `${Math.min(100, (used / (limit || 1)) * 100)}%` }}
                  />
                </div>
              )}
              {full ? <p className="text-body-sm text-warning-600">{t('nearLimit')}</p> : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Suspending, taking it back, and asking for the deletion. Each tells the owners by email. */
function Lifecycle({ tenant }: { tenant: TenantDetail }) {
  const t = useTranslations('platform');
  const { can } = useViewer();
  const [open, setOpen] = useState<'suspend' | 'reactivate' | 'delete' | null>(null);
  const { status } = tenant;
  if (!can('platform:tenant:update') || status === 'DELETED') return null;
  const shut = status === 'SUSPENDED' || status === 'PENDING_DELETION';
  const close = () => setOpen(null);
  return (
    <Panel title={t('lifecycle')}>
      <p className="text-secondary">{t('lifecycleHelp')}</p>
      <div className="flex flex-wrap gap-3">
        {shut ? (
          <Button onClick={() => setOpen('reactivate')}>{t('reactivate')}</Button>
        ) : (
          <Button variant="secondary" onClick={() => setOpen('suspend')}>
            {t('suspend')}
          </Button>
        )}
        {status === 'PENDING_DELETION' ? null : (
          <Button variant="destructive" onClick={() => setOpen('delete')}>
            {t('requestDeletion')}
          </Button>
        )}
      </div>
      {open === 'suspend' ? <Suspend tenant={tenant} onClose={close} /> : null}
      {open === 'reactivate' ? <Reactivate tenant={tenant} onClose={close} /> : null}
      {open === 'delete' ? <RequestDeletion tenant={tenant} onClose={close} /> : null}
    </Panel>
  );
}

interface StepProps {
  readonly tenant: TenantDetail;
  readonly onClose: () => void;
}

function useStepDone(onClose: () => void) {
  const t = useTranslations('common');
  const refresh = useRefresh();
  return () => {
    toast.success(t('saved'));
    void refresh('tenants');
    void refresh('health');
    onClose();
  };
}

function Suspend({ tenant: { id, name, version }, onClose }: StepProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const form = useForm({
    schema: tenantSuspendRequestSchema,
    send: (body: RequestBodyOf<'/platform/tenants/{id}/suspend', 'post'>) =>
      api.request('post', '/platform/tenants/{id}/suspend', {
        params: { id },
        ifMatch: versionTag(version),
        body,
      }),
    onDone: useStepDone(onClose),
  });
  return (
    <Sheet title={t('platform.suspendTitle', { name: name[locale] })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('platform.suspendBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Input
          label={t('platform.parentDays')}
          helper={t('platform.parentDaysHelp')}
          name="/parent_read_only_days"
          data-integer
          inputMode="numeric"
          autoComplete="off"
          defaultValue={0}
          error={form.messageFor('/parent_read_only_days')}
        />
        <Button type="submit" variant="destructive" loading={form.pending}>
          {t('platform.suspend')}
        </Button>
      </form>
    </Sheet>
  );
}

function Reactivate({ tenant: { id, name, version }, onClose }: StepProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const form = useForm({
    schema: tenantReactivateRequestSchema,
    send: (body: RequestBodyOf<'/platform/tenants/{id}/reactivate', 'post'>) =>
      api.request('post', '/platform/tenants/{id}/reactivate', {
        params: { id },
        ifMatch: versionTag(version),
        body,
      }),
    onDone: useStepDone(onClose),
  });
  return (
    <Sheet title={t('platform.reactivateTitle', { name: name[locale] })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('platform.reactivateBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Button type="submit" loading={form.pending}>
          {t('platform.reactivate')}
        </Button>
      </form>
    </Sheet>
  );
}

function RequestDeletion({ tenant: { id, name, slug, version }, onClose }: StepProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const [typed, setTyped] = useState('');
  const form = useForm({
    schema: tenantDeletionRequestSchema,
    send: (body: RequestBodyOf<'/platform/tenants/{id}/request-deletion', 'post'>) =>
      api.request('post', '/platform/tenants/{id}/request-deletion', {
        params: { id },
        ifMatch: versionTag(version),
        body,
      }),
    onDone: useStepDone(onClose),
  });
  return (
    <Sheet title={t('platform.deleteTitle', { name: name[locale] })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p>{t('platform.deleteBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Input
          label={t.rich('platform.typeSlug', { slug: () => <bdi>{slug}</bdi> })}
          name="/confirm_slug"
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          requiredText={t('common.required')}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
          error={form.messageFor('/confirm_slug')}
        />
        <Button
          type="submit"
          variant="destructive"
          disabled={typed !== slug}
          loading={form.pending}
        >
          {t('platform.requestDeletion')}
        </Button>
      </form>
    </Sheet>
  );
}
