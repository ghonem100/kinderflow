'use client';

import {
  ownerInviteRequestSchema,
  ownerSecondFactorResetRequestSchema,
  type RequestBodyOf,
} from '@kf/contracts';
import { formatDateTime } from '@kf/i18n';
import { Button, Input, StatusBadge, toast } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Panel } from '@/components/billing/parts';
import { Loaded } from '@/components/children/section';
import { Failure } from '@/components/forms/parts';
import { useNow } from '@/components/attendance/parts';
import { useViewer } from '@/components/roles';
import { Sheet } from '@/components/sheet';
import { useApi } from '@/lib/api/provider';
import { useForm } from '@/lib/use-form';
import { useOwners, useRefresh, type Owner } from './data';
import { ReasonField } from './parts';

/** The owners, and the two things that keep one out: a lost invitation and a lost phone. */
export function Owners({ tenantId, isOpen }: { tenantId: string; isOpen: boolean }) {
  const t = useTranslations('platform');
  const { can } = useViewer();
  const query = useOwners(tenantId);
  const [chosen, setChosen] = useState<{ to: 'invite' | 'reset'; owner: Owner } | null>(null);
  const mayHelp = can('platform:tenant:update');
  const close = () => setChosen(null);
  return (
    <Panel title={t('owners')}>
      <Loaded query={query}>
        {(owners) => {
          // Once one has come in, the owners invite each other.
          const noneYet = owners.every(({ status }) => status === 'INVITED');
          return (
            <ul className="flex flex-col">
              {owners.map((owner) => (
                <li
                  key={owner.user_id}
                  className="flex flex-wrap items-center gap-3 border-b border-default py-3 last:border-b-0"
                >
                  <OwnerLine owner={owner} />
                  {mayHelp && isOpen && noneYet ? (
                    <Button
                      variant="secondary"
                      onClick={() => setChosen({ to: 'invite', owner })}
                      aria-label={t('inviteAgainFor', { name: owner.display_name })}
                    >
                      {t('inviteAgain')}
                    </Button>
                  ) : null}
                  {mayHelp && owner.second_factor ? (
                    <Button
                      variant="secondary"
                      onClick={() => setChosen({ to: 'reset', owner })}
                      aria-label={t('resetAppFor', { name: owner.display_name })}
                    >
                      {t('resetApp')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          );
        }}
      </Loaded>
      {chosen?.to === 'invite' ? (
        <Invite tenantId={tenantId} owner={chosen.owner} onClose={close} />
      ) : null}
      {chosen?.to === 'reset' ? (
        <ResetApp tenantId={tenantId} owner={chosen.owner} onClose={close} />
      ) : null}
    </Panel>
  );
}

function OwnerLine({ owner }: { owner: Owner }) {
  const t = useTranslations('platform');
  const locale = useLocale();
  const now = useNow(60_000);
  const { status, invitation_expires_at: until } = owner;
  const date = until && formatDateTime(until, locale);
  return (
    <div className="min-w-0 flex-1">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        <bdi>{owner.display_name}</bdi>
        <StatusBadge of="UserStatus" value={status} locale={locale} />
      </p>
      <p className="break-words text-secondary">
        <bdi dir="ltr">{owner.email}</bdi>
      </p>
      <p className="text-body-sm text-secondary">
        {status === 'INVITED' && date
          ? t(Date.parse(until) > now ? 'linkUntil' : 'linkOver', { date })
          : t(owner.second_factor ? 'appInUse' : 'noApp')}
      </p>
    </div>
  );
}

interface HelpProps {
  readonly tenantId: string;
  readonly owner: Owner;
  readonly onClose: () => void;
}

function useHelped(message: 'invitedAgain' | 'appReset', onClose: () => void) {
  const t = useTranslations('platform');
  const refresh = useRefresh();
  return () => {
    toast.success(t(message));
    void refresh('tenants');
    onClose();
  };
}

function Invite({ tenantId, owner, onClose }: HelpProps) {
  const t = useTranslations();
  const api = useApi();
  const form = useForm({
    schema: ownerInviteRequestSchema,
    send: (body: RequestBodyOf<'/platform/tenants/{id}/owner-invitation', 'post'>) =>
      api.request('post', '/platform/tenants/{id}/owner-invitation', {
        params: { id: tenantId },
        body,
      }),
    onDone: useHelped('invitedAgain', onClose),
  });
  const requiredText = t('common.required');
  return (
    <Sheet title={t('platform.inviteAgain')} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p className="text-secondary">{t('platform.inviteBody')}</p>
        <Failure error={form.failure} />
        <Input
          label={t('tenants.ownerEmail')}
          name="/email"
          type="email"
          dir="ltr"
          maxLength={320}
          requiredText={requiredText}
          defaultValue={owner.email}
          error={form.messageFor('/email')}
        />
        <Input
          label={t('tenants.ownerName')}
          name="/display_name"
          dir="auto"
          maxLength={120}
          requiredText={requiredText}
          defaultValue={owner.display_name}
          error={form.messageFor('/display_name')}
        />
        <Button type="submit" loading={form.pending}>
          {t('platform.sendInvitation')}
        </Button>
      </form>
    </Sheet>
  );
}

function ResetApp({ tenantId, owner, onClose }: HelpProps) {
  const t = useTranslations();
  const api = useApi();
  const form = useForm({
    schema: ownerSecondFactorResetRequestSchema,
    send: (
      body: RequestBodyOf<'/platform/tenants/{id}/owners/{user_id}/reset-second-factor', 'post'>,
    ) =>
      api.request('post', '/platform/tenants/{id}/owners/{user_id}/reset-second-factor', {
        params: { id: tenantId, user_id: owner.user_id },
        body,
      }),
    onDone: useHelped('appReset', onClose),
  });
  return (
    <Sheet title={t('platform.resetAppFor', { name: owner.display_name })} onClose={onClose}>
      <form {...form.handlers} noValidate className="flex flex-col gap-4">
        <p>{t('platform.resetAppCheck')}</p>
        <p className="text-secondary">{t('platform.resetAppBody')}</p>
        <Failure error={form.failure} />
        <ReasonField error={form.messageFor('/reason')} />
        <Button type="submit" variant="destructive" loading={form.pending}>
          {t('platform.resetApp')}
        </Button>
      </form>
    </Sheet>
  );
}
