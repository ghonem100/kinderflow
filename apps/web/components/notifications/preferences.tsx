'use client';

import type { components } from '@kf/contracts';
import { Button, Skeleton, toast } from '@kf/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Loaded } from '@/components/children/section';
import { Checkbox, Failure } from '@/components/forms/parts';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { canPush, currentPush, startPush } from '@/lib/push/browser';
import { rememberLocale } from '@/lib/push/worker';

type Schemas = components['schemas'];
type Preferences = Schemas['NotificationPreferences'];
type Preference = Schemas['NotificationPreference'];

/** What this person is told and how (KF-S5-NOTIF-002). Each box is saved when it is ticked. */
export function PreferencesPage() {
  const t = useTranslations('preferences');
  const api = useApi();
  const { surface, can } = useViewer();
  const key = queryKey(surface, 'notification-preferences');
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.request('get', '/notification-preferences', { signal }),
    select: ({ data }) => data,
  });
  return (
    <div className="flex max-w-form flex-col gap-6">
      <Link
        href={`/${surface}/inbox`}
        className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
      >
        <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
        {t('back')}
      </Link>
      <h1 className="text-h1 font-semibold">{t('title')}</h1>
      <Loaded query={query}>
        {(preferences) => (
          <>
            {preferences.push_public_key ? (
              <ThisDevice publicKey={preferences.push_public_key} />
            ) : null}
            {can('notification:update') ? null : (
              <p className="rounded-md bg-neutral-100 p-4">{t('readOnly')}</p>
            )}
            <Categories preferences={preferences} cacheKey={key} />
          </>
        )}
      </Loaded>
    </div>
  );
}

function Categories({
  preferences,
  cacheKey,
}: {
  preferences: Preferences;
  cacheKey: ReturnType<typeof queryKey>;
}) {
  const t = useTranslations('preferences');
  const api = useApi();
  const queries = useQueryClient();
  const { can } = useViewer();
  const change = useMutation({
    mutationFn: ({
      category,
      channel,
      enabled,
    }: Pick<Preference, 'category' | 'channel' | 'enabled'>) =>
      api.request('put', '/notification-preferences', {
        body: { preferences: [{ category, channel, enabled }] },
      }),
    onMutate: async (next) => {
      await queries.cancelQueries({ queryKey: cacheKey });
      const before = queries.getQueryData<{ data: Preferences }>(cacheKey);
      if (before) {
        const rows = before.data.preferences.map((row) =>
          row.category === next.category && row.channel === next.channel
            ? { ...row, ...next }
            : row,
        );
        queries.setQueryData(cacheKey, { data: { ...before.data, preferences: rows } });
      }
    },
    onSuccess: () => toast.success(t('saved')),
    // Also after a failure, so that a box never shows what was not saved.
    onSettled: () => queries.invalidateQueries({ queryKey: cacheKey }),
  });
  const categories = [...new Set(preferences.preferences.map(({ category }) => category))];
  return (
    <>
      <Failure error={change.error} />
      {categories.map((category) => {
        const rows = preferences.preferences.filter(
          (row) => row.category === category && preferences.channels.includes(row.channel),
        );
        const locked = rows.every((row) => row.is_locked);
        return (
          <fieldset
            key={category}
            className="min-w-0 rounded-lg border border-default bg-surface p-4 shadow-1"
          >
            <legend className="float-start mb-1 w-full text-h3 font-semibold">
              {t(`category.${category}`)}
            </legend>
            <p className="clear-both text-body-sm text-secondary">
              {t(locked ? 'locked' : `about.${category}`)}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-8">
              {rows.map(({ channel, enabled, is_locked }) => (
                <Checkbox
                  key={channel}
                  label={t(`channel.${channel}`)}
                  checked={enabled}
                  disabled={is_locked || !can('notification:update')}
                  onChange={({ target }) =>
                    change.mutate({ category, channel, enabled: target.checked })
                  }
                />
              ))}
            </div>
          </fieldset>
        );
      })}
    </>
  );
}

/** Push belongs to a browser, not to a person, so each device is switched on by itself. */
function ThisDevice({ publicKey }: { publicKey: string }) {
  const t = useTranslations('preferences');
  const locale = useLocale();
  const api = useApi();
  const queries = useQueryClient();
  const { surface } = useViewer();
  const key = queryKey(surface, 'push', { device: true });
  const tell = async (subscription: PushSubscription) => {
    const { endpoint, keys } = subscription.toJSON();
    const { data } = await api.request('post', '/push-subscriptions', {
      body: { endpoint: endpoint ?? '', keys: { p256dh: '', auth: '', ...keys } },
    });
    return data.id;
  };
  const state = useQuery({
    queryKey: key,
    queryFn: async () => {
      if (!canPush()) return 'unsupported' as const;
      if (Notification.permission === 'denied') return 'refused' as const;
      const subscription = await currentPush();
      // Told again each time: someone else may have signed in here since it was made.
      if (subscription) await tell(subscription);
      return subscription ? ('on' as const) : ('off' as const);
    },
  });
  useEffect(() => {
    rememberLocale(locale).catch(() => undefined);
  }, [locale]);
  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      if (on) {
        const made = await startPush(publicKey);
        if (made) await tell(made);
        return;
      }
      const subscription = await currentPush();
      if (!subscription) return;
      const id = await tell(subscription);
      await subscription.unsubscribe();
      await api.request('delete', '/push-subscriptions/{id}', { params: { id } });
    },
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  const on = state.data === 'on';
  return (
    <section className="flex flex-col items-start gap-3 rounded-lg border border-default bg-surface p-4 shadow-1">
      <h2 className="text-h3 font-semibold">{t('device')}</h2>
      <Failure error={toggle.error ?? state.error} />
      {state.data ? (
        <>
          <p role="status">{t(`push.${state.data}`)}</p>
          {on || state.data === 'off' ? (
            <Button
              variant={on ? 'secondary' : 'primary'}
              loading={toggle.isPending}
              onClick={() => toggle.mutate(!on)}
            >
              {t(on ? 'turnOff' : 'turnOn')}
            </Button>
          ) : null}
        </>
      ) : state.error ? null : (
        <Skeleton className="h-touch w-full" />
      )}
    </section>
  );
}
