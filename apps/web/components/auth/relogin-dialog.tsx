'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { LOGIN_PATH } from '@/lib/auth/paths';
import { authState } from '@/lib/auth/session';
import { LoginForm } from './login-form';

/**
 * Signs the same person in again over the page they were using (Design §16).
 * The page stays mounted and its calls wait, so what they typed is still there
 * and the action that found the session gone completes by itself.
 */
export function ReloginDialog() {
  const t = useTranslations('auth');
  const dialog = useRef<HTMLDialogElement>(null);
  const user = useStore(authState, (state) => state.user);

  const open = () => {
    dialog.current?.showModal();
    // The address is filled in and fixed, so the password is what is missing.
    dialog.current?.querySelector<HTMLInputElement>('input[name="password"]')?.focus();
  };
  useEffect(open, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="relogin-title"
      aria-describedby="relogin-body"
      // Every call behind it is waiting, so it stays. A browser lets a second Escape through.
      onCancel={(event) => event.preventDefault()}
      onClose={open}
      className="m-auto w-full max-w-sheet rounded-xl bg-surface p-6 text-primary shadow-3 backdrop:bg-neutral-950/50"
    >
      <h2 id="relogin-title" className="text-h2 font-semibold">
        {t('expiredTitle')}
      </h2>
      <p id="relogin-body" className="mt-2 mb-6 text-secondary">
        {t('expiredBody')}
      </p>
      {user ? (
        <LoginForm
          account={{ email: user.email, ...(user.tenant ? { tenant: user.tenant.slug } : {}) }}
          onSignedIn={() => undefined}
        />
      ) : null}
      <p className="mt-6 text-body-sm text-secondary">
        <a
          href={LOGIN_PATH}
          className="focus-ring rounded-sm font-medium text-primary-600 underline"
        >
          {t('otherAccount')}
        </a>{' '}
        {t('otherAccountWarning')}
      </p>
    </dialog>
  );
}
