'use client';

import { Button, buttonVariants } from '@kf/ui';
import { CircleUser } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useStore } from 'zustand';
import { authState, signOut } from '@/lib/auth/session';
import { isRole, surfacesOf, type Surface } from '@/lib/surfaces';

/** Who is signed in, the other surfaces their roles open, and the way out. */
export function AccountMenu({ surface }: { surface: Surface }) {
  const t = useTranslations();
  const locale = useLocale();
  const id = useId();
  const user = useStore(authState, (state) => state.user);
  const [state, setState] = useState<'idle' | 'leaving' | 'failed'>('idle');
  const others = surfacesOf(user?.roles.map(({ role }) => role).filter(isRole) ?? []).filter(
    (other) => other !== surface,
  );

  const leave = () => {
    setState('leaving');
    signOut().catch(() => setState('failed'));
  };

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={t('shell.account')}
        className="focus-ring flex size-touch shrink-0 items-center justify-center rounded-md"
      >
        <CircleUser aria-hidden className="size-5" />
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={t('shell.account')}
        className="fixed inset-auto end-4 top-topbar m-0 w-sidebar rounded-md border border-default bg-raised p-4 text-primary shadow-2"
      >
        {user ? (
          <div className="mb-4">
            {user.display_name ? (
              <p className="font-medium">
                <bdi>{user.display_name}</bdi>
              </p>
            ) : null}
            <p className="text-body-sm break-words text-secondary">
              <bdi>{user.email}</bdi>
            </p>
            {user.tenant ? (
              <p className="mt-2 text-body-sm">
                <bdi>{user.tenant.name[locale]}</bdi>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          {others.map((other) => (
            <Link key={other} href={`/${other}`} className={buttonVariants({ variant: 'ghost' })}>
              {t('auth.goTo', { surface: t(`surfaces.${other}`) })}
            </Link>
          ))}
          <Button variant="secondary" loading={state === 'leaving'} onClick={leave}>
            {t('auth.signOut')}
          </Button>
        </div>
        {state === 'failed' ? (
          <p role="alert" className="mt-3 text-body-sm text-danger-600">
            {t('auth.signOutFailed')}
          </p>
        ) : null}
      </div>
    </>
  );
}
