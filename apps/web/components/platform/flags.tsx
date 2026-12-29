'use client';

import { platformFlagUpdateRequestSchema, type RequestBodyOf } from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Badge, Button, toast } from '@kf/ui';
import { useMutation } from '@tanstack/react-query';
import { CircleCheck, CircleOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Panel } from '@/components/billing/parts';
import { Loaded } from '@/components/children/section';
import { Choice, Failure } from '@/components/forms/parts';
import { Confirm, Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useFlags, useRefresh, type Flag } from './data';
import { ReasonField, TenantField } from './parts';

type Override = Flag['overrides'][number];

/** What is on, for everybody and for single nurseries. Every change needs a reason. */
export function Flags() {
  const t = useTranslations();
  const query = useFlags();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-semibold">{t('sections.flags')}</h1>
        <p className="mt-2 max-w-form text-secondary">{t('flags.intro')}</p>
      </div>
      <Loaded query={query}>
        {(flags) =>
          flags.length === 0 ? (
            <p className="text-secondary">{t('flags.empty')}</p>
          ) : (
            flags.map((flag) => <FlagPanel key={flag.key} flag={flag} />)
          )
        }
      </Loaded>
    </div>
  );
}

const OnOff = ({ on }: { on: boolean }) => {
  const t = useTranslations('flags');
  return (
    <Badge tone={on ? 'success' : 'neutral'} icon={on ? CircleCheck : CircleOff}>
      {t(on ? 'on' : 'off')}
    </Badge>
  );
};

function FlagPanel({ flag }: { flag: Flag }) {
  const t = useTranslations('flags');
  const locale = useLocale();
  const { key, kind, description, enabled, updated_at, overrides } = flag;
  const [open, setOpen] = useState<'global' | 'tenant' | null>(null);
  const [removing, setRemoving] = useState<Override | null>(null);
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-3">
          <bdi>{description[locale]}</bdi>
          <OnOff on={enabled} />
        </span>
      }
    >
      <p className="text-body-sm text-secondary">
        <code dir="ltr">{key}</code> · {t(`kinds.${kind}`)}
        {updated_at ? ` · ${t('changed', { date: formatDateTime(updated_at, locale) })}` : null}
      </p>
      {kind === 'kill_switch' && !enabled ? <p className="font-medium">{t('offForAll')}</p> : null}
      {overrides.length > 0 ? (
        <ul aria-label={t('overrides')} className="flex flex-col">
          {overrides.map((override) => (
            <li
              key={override.tenant.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-default py-2 last:border-b-0"
            >
              <span className="flex items-center gap-3">
                <bdi>{override.tenant.name[locale]}</bdi>
                <OnOff on={override.enabled} />
              </span>
              <Button variant="ghost" onClick={() => setRemoving(override)}>
                {t('remove')}
                <span className="sr-only">: {override.tenant.name[locale]}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button variant={enabled ? 'destructive' : 'primary'} onClick={() => setOpen('global')}>
          {t(enabled ? 'turnOff' : 'turnOn')}
        </Button>
        <Button variant="secondary" onClick={() => setOpen('tenant')}>
          {t('forOne')}
        </Button>
      </div>
      {open === 'global' ? <SetGlobal flag={flag} onClose={() => setOpen(null)} /> : null}
      {open === 'tenant' ? <SetForTenant flag={flag} onClose={() => setOpen(null)} /> : null}
      {removing ? (
        <RemoveOverride flag={flag} override={removing} onClose={() => setRemoving(null)} />
      ) : null}
    </Panel>
  );
}

interface FlagProps {
  readonly flag: Flag;
  readonly onClose: () => void;
}

function useChanged(onClose: () => void) {
  const t = useTranslations('flags');
  const refresh = useRefresh();
  return () => {
    toast.success(t('saved'));
    void refresh('flags');
    onClose();
  };
}

function SetGlobal({ flag: { key, description, enabled }, onClose }: FlagProps) {
  const t = useTranslations('flags');
  const locale = useLocale();
  const api = useApi();
  const form = useForm({
    schema: platformFlagUpdateRequestSchema,
    shape: (values) => ({ ...values, enabled: !enabled }),
    send: (body: RequestBodyOf<'/platform/feature-flags/{key}', 'patch'>) =>
      api.request('patch', '/platform/feature-flags/{key}', { params: { key }, body }),
    onDone: useChanged(onClose),
  });
  return (
    <Sheet title={description[locale]} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p>{t(enabled ? 'turnOffBody' : 'turnOnBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Button type="submit" variant={enabled ? 'destructive' : 'primary'} loading={form.pending}>
          {t(enabled ? 'turnOff' : 'turnOn')}
        </Button>
      </form>
    </Sheet>
  );
}

function SetForTenant({ flag: { key, description, overrides }, onClose }: FlagProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const [tenant, setTenant] = useState('');
  const [missing, setMissing] = useState(false);
  const form = useForm({
    schema: platformFlagUpdateRequestSchema,
    shape: ({ enabled, ...values }) => ({ ...values, enabled: enabled === 'on' }),
    send: (body: RequestBodyOf<'/platform/feature-flags/{key}/overrides/{tenant_id}', 'put'>) =>
      api.request('put', '/platform/feature-flags/{key}/overrides/{tenant_id}', {
        params: { key, tenant_id: tenant },
        body,
      }),
    onDone: useChanged(onClose),
  });
  return (
    <Sheet title={t('flags.forOne')} onClose={onClose}>
      <form
        {...form.handlers}
        onSubmit={(event) => {
          setMissing(!tenant);
          if (tenant) form.handlers.onSubmit(event);
          else event.preventDefault();
        }}
        noValidate
        className="flex flex-col gap-4"
      >
        <p className="font-medium">{description[locale]}</p>
        <Failure error={form.failure} />
        <TenantField
          value={tenant}
          onChange={setTenant}
          without={overrides.map((entry) => entry.tenant.id)}
          error={missing && !tenant ? t('flags.chooseTenant') : undefined}
        />
        <Choice
          legend={t('flags.value')}
          name="/enabled"
          defaultValue="on"
          options={(['on', 'off'] as const).map((value) => ({ value, label: t(`flags.${value}`) }))}
        />
        <ReasonField error={form.messageFor('/reason')} />
        <Button type="submit" loading={form.pending}>
          {t('common.save')}
        </Button>
      </form>
    </Sheet>
  );
}

function RemoveOverride({
  flag: { key, enabled },
  override: { tenant },
  onClose,
}: FlagProps & { override: Override }) {
  const t = useTranslations('flags');
  const locale = useLocale();
  const api = useApi();
  const done = useChanged(onClose);
  const remove = useMutation({
    mutationFn: () =>
      api.request('delete', '/platform/feature-flags/{key}/overrides/{tenant_id}', {
        params: { key, tenant_id: tenant.id },
      }),
    onSuccess: done,
  });
  return (
    <Confirm
      destructive={false}
      title={t('removeTitle', { name: tenant.name[locale] })}
      body={t('removeBody', { value: t(enabled ? 'on' : 'off') })}
      action={t('remove')}
      pending={remove.isPending}
      failure={<Failure error={remove.error} />}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    />
  );
}
