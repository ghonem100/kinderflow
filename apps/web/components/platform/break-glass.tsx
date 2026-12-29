'use client';

import { breakGlassRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime, formatNumber } from '@kf/i18n';
import { Badge, Button, Select, cn, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { Clock, KeyRound, LockKeyhole, ShieldAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Panel, TextLink } from '@/components/billing/parts';
import { Card, Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { PagedList } from '@/components/paged-list';
import { useApi } from '@/lib/api/provider';
import { recordHref } from '@/lib/surfaces';
import { useForm } from '@/lib/use-form';
import { useRequestKey } from '@/lib/use-request-key';
import { clockOf, useGrants, useMyGrant, useRefresh, useTimeLeft, type Grant } from './data';
import { ReasonField, TenantField } from './parts';

/** Minutes. The API takes a quarter of an hour to four hours. */
const DURATIONS = [15, 30, 60, 120, 240] as const;
/** Red from here on. */
const SOON_MS = 5 * 60_000;

/** Asking for access to one nursery, and every grant so far (KF-S7-FE-003). */
export function BreakGlass() {
  const t = useTranslations();
  const grants = useGrants();
  const page = grants.data?.pages[0];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-semibold">{t('sections.break-glass')}</h1>
        <p className="mt-2 max-w-form text-secondary">{t('platform.glassIntro')}</p>
      </div>
      <Panel title={t('platform.askAccess')} className="max-w-form">
        <GrantForm />
      </Panel>
      <section aria-labelledby="grants">
        <h2 id="grants" className="mb-3 text-h2 font-semibold">
          {t('platform.grants')}
        </h2>
        <PagedList query={grants} empty={t('platform.noGrants')}>
          {(grant) => (
            <GrantCard
              key={grant.id}
              grant={grant}
              serverTime={page?.meta.server_time ?? grant.starts_at}
              askedAt={grants.dataUpdatedAt}
            />
          )}
        </PagedList>
      </section>
    </div>
  );
}

/** With `tenantId`, for that nursery only. Reason and duration are both required. */
function GrantForm({ tenantId }: { tenantId?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const router = useRouter();
  const refresh = useRefresh();
  const { key, onInput } = useRequestKey();
  const form = useForm({
    schema: breakGlassRequestSchema,
    shape: ({ duration_minutes, ...values }) => ({
      ...values,
      ...(tenantId ? { tenant_id: tenantId } : {}),
      ...(duration_minutes ? { duration_minutes: Number(duration_minutes) } : {}),
    }),
    send: (body: RequestBodyOf<'/platform/break-glass', 'post'>) =>
      api.request('post', '/platform/break-glass', { idempotencyKey: key.current, body }),
    onDone: (answer) => {
      void refresh('grants');
      if (answer) router.push(recordHref('platform', 'break-glass', answer.data.id));
    },
  });
  return (
    <form {...form.handlers} onInput={onInput} noValidate className="flex flex-col gap-4">
      <Failure error={form.failure} />
      {tenantId ? null : <TenantField name="/tenant_id" error={form.messageFor('/tenant_id')} />}
      <ReasonField error={form.messageFor('/reason')} />
      <Select
        label={t('platform.duration')}
        name="/duration_minutes"
        requiredText={t('common.required')}
        error={form.messageFor('/duration_minutes')}
      >
        <option value="">{t('common.choose')}</option>
        {DURATIONS.map((minutes) => (
          <option key={minutes} value={minutes}>
            {t('platform.minutes', { count: formatNumber(minutes, locale) })}
          </option>
        ))}
      </Select>
      <Button type="submit" icon={<KeyRound />} loading={form.pending} className="self-start">
        {t('platform.openAccess')}
      </Button>
    </form>
  );
}

/** On the page of a nursery: the grant that runs, or the form for one. */
export function GrantForTenant({ tenantId }: { tenantId: string }) {
  const t = useTranslations('platform');
  const query = useMyGrant(tenantId);
  return (
    <Panel title={t('access')}>
      <p className="text-secondary">{t('glassShort')}</p>
      <Loaded query={query}>
        {({ grant, serverTime }) =>
          grant ? (
            <Running grant={grant} serverTime={serverTime} askedAt={query.dataUpdatedAt} />
          ) : (
            <GrantForm tenantId={tenantId} />
          )
        }
      </Loaded>
    </Panel>
  );
}

interface TimedProps {
  readonly grant: Grant;
  readonly serverTime: string;
  readonly askedAt: number;
}

/** Counts down to the end of a grant, and asks the server when it is reached. */
export function Countdown({ left, className }: { left: number; className?: string }) {
  const t = useTranslations('platform');
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Clock aria-hidden className="size-5" />
      <span>{t('endsIn')}</span>
      {/* Read when somebody goes there. Every second would drown out the page. */}
      <span
        role="timer"
        dir="ltr"
        className={cn('tabular text-h3 font-bold', left <= SOON_MS && 'text-danger-600')}
      >
        {clockOf(left)}
      </span>
    </span>
  );
}

export function useEndOf(left: number, active: boolean) {
  const refresh = useRefresh();
  const over = active && left === 0;
  useEffect(() => {
    if (over) void refresh('grants');
    // Once, when it runs out.
  }, [over]);
}

export function CloseGrant({ grant }: { grant: Grant }) {
  const t = useTranslations('platform');
  const api = useApi();
  const refresh = useRefresh();
  const close = useMutation({
    mutationFn: () =>
      api.request('post', '/platform/break-glass/{id}/close', { params: { id: grant.id } }),
    onSuccess: () => {
      toast.success(t('closedNow'));
      void refresh('grants');
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        icon={<LockKeyhole />}
        loading={close.isPending}
        onClick={() => close.mutate()}
      >
        {t('closeAccess')}
      </Button>
      <Failure error={close.error} />
    </>
  );
}

function Running({ grant, serverTime, askedAt }: TimedProps) {
  const t = useTranslations('platform');
  const left = useTimeLeft(grant, serverTime, askedAt);
  useEndOf(left, grant.status === 'active');
  if (left === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <Countdown left={left} />
      <TextLink href={recordHref('platform', 'break-glass', grant.id)}>{t('read')}</TextLink>
      <CloseGrant grant={grant} />
    </div>
  );
}

function GrantCard({ grant, serverTime, askedAt }: TimedProps) {
  const t = useTranslations('platform');
  const locale = useLocale();
  const { tenant, requested_by, reason, starts_at, expires_at, closed_at, is_mine } = grant;
  const left = useTimeLeft(grant, serverTime, askedAt);
  useEndOf(left, grant.status === 'active');
  const status = grant.status === 'active' && left === 0 ? 'expired' : grant.status;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TextLink href={recordHref('platform', 'tenants', tenant.id)}>
          <bdi>{tenant.name[locale]}</bdi>
        </TextLink>
        <Badge
          tone={status === 'active' ? 'warning' : 'neutral'}
          icon={status === 'active' ? ShieldAlert : LockKeyhole}
        >
          {t(`grantStatus.${status}`)}
        </Badge>
      </div>
      <p dir="auto">{reason}</p>
      <p className="text-body-sm text-secondary">
        <bdi>{requested_by.name}</bdi> · {formatDateTime(starts_at, locale)} –{' '}
        {formatDateTime(closed_at ?? expires_at, locale)}
      </p>
      {status === 'active' ? (
        is_mine ? (
          <Running grant={grant} serverTime={serverTime} askedAt={askedAt} />
        ) : (
          <Countdown left={left} />
        )
      ) : null}
    </Card>
  );
}
