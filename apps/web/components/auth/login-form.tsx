'use client';

import { Button, Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { errorMessageKey, type ErrorMessageKey } from '@/lib/api/error';
import { signIn } from '@/lib/auth/session';
import type { SessionHint } from '@/lib/session';

interface LoginFormProps {
  /** Fixes the account, so that a page left open goes back to the same person. */
  readonly email?: string;
  readonly onSignedIn: (session: SessionHint) => void;
}

export function LoginForm({ email, onSignedIn }: LoginFormProps) {
  const t = useTranslations();
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState({ email: false, password: false });
  const [failure, setFailure] = useState<ErrorMessageKey | 'auth.noAccess' | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const [address, password] = [emailField.current, passwordField.current];
    if (!address || !password || pending) return;

    const wrong = {
      email: !address.value || !address.validity.valid,
      password: !password.value,
    };
    setInvalid(wrong);
    setFailure(null);
    if (wrong.email || wrong.password) {
      (wrong.email ? address : password).focus();
      return;
    }

    setPending(true);
    try {
      const session = await signIn({ email: address.value.trim(), password: password.value });
      // The button stays busy while the next page loads.
      if (session) return onSignedIn(session);
      setFailure('auth.noAccess');
    } catch (error) {
      setFailure(errorMessageKey(error));
      password.focus();
    }
    setPending(false);
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      {failure ? (
        <p role="alert" className="rounded-md bg-danger-100 p-3 font-medium text-danger-600">
          {t(failure)}
        </p>
      ) : null}
      <Input
        ref={emailField}
        label={t('auth.email')}
        type="email"
        name="email"
        dir="ltr"
        maxLength={320}
        autoComplete="username"
        defaultValue={email}
        readOnly={email !== undefined}
        error={invalid.email ? t('auth.emailInvalid') : undefined}
      />
      <Input
        ref={passwordField}
        label={t('auth.password')}
        type={visible ? 'text' : 'password'}
        name="password"
        dir="ltr"
        maxLength={256}
        autoComplete="current-password"
        error={invalid.password ? t('auth.passwordMissing') : undefined}
      />
      <label className="flex min-h-touch items-center gap-3 self-start">
        <input
          type="checkbox"
          checked={visible}
          onChange={(event) => setVisible(event.target.checked)}
          className="focus-ring size-5 accent-primary-600"
        />
        {t('auth.showPassword')}
      </label>
      <Button type="submit" loading={pending}>
        {t('auth.submit')}
      </Button>
    </form>
  );
}
