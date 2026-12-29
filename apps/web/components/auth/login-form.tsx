'use client';

import { Button, Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errorMessageKey, type ErrorMessageKey } from '@/lib/api/error';
import { isChallenge, signIn, type Challenge } from '@/lib/auth/session';
import type { SessionHint } from '@/lib/session';
import { FormError, PasswordField } from './fields';
import { SecondFactor } from './second-factor';

interface LoginFormProps {
  /** Fixes the account, so that a page left open goes back to the same person. */
  readonly account?: { readonly email: string; readonly tenant?: string };
  readonly onSignedIn: (session: SessionHint) => void;
  /** After the button, for as long as the password is what is asked for. */
  readonly children?: ReactNode;
}

export function LoginForm({ account, onSignedIn, children }: LoginFormProps) {
  const t = useTranslations();
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const tenantField = useRef<HTMLInputElement>(null);
  /** The API cannot say that an address is at two nurseries, so a refusal offers the field. */
  const [askTenant, setAskTenant] = useState(false);
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState({ email: false, password: false });
  const [challenge, setChallenge] = useState<Challenge | null>(null);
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
      const tenant = account?.tenant ?? tenantField.current?.value.trim().toLowerCase();
      const result = await signIn({
        email: address.value.trim(),
        password: password.value,
        ...(tenant ? { tenant } : {}),
      });
      if (isChallenge(result)) setChallenge(result);
      // The button stays busy while the next page loads.
      else if (result) return onSignedIn(result);
      else setFailure('auth.noAccess');
    } catch (error) {
      const reason = errorMessageKey(error);
      setFailure(reason);
      if (reason === 'errors.auth_invalid_credentials' && !account) setAskTenant(true);
      password.focus();
    }
    setPending(false);
  };

  if (challenge)
    return (
      <SecondFactor
        challenge={challenge}
        onSignedIn={onSignedIn}
        onBack={(reason) => {
          setFailure(reason);
          setChallenge(null);
        }}
      />
    );
  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      {failure ? <FormError>{t(failure)}</FormError> : null}
      <Input
        ref={emailField}
        label={t('auth.email')}
        type="email"
        name="email"
        dir="ltr"
        maxLength={320}
        autoComplete="username"
        defaultValue={account?.email}
        readOnly={account !== undefined}
        error={invalid.email ? t('auth.emailInvalid') : undefined}
      />
      <PasswordField
        ref={passwordField}
        label={t('auth.password')}
        autoComplete="current-password"
        error={invalid.password ? t('auth.passwordMissing') : undefined}
      />
      {askTenant ? (
        <Input
          ref={tenantField}
          label={t('auth.tenant')}
          helper={t('auth.tenantHelp')}
          name="tenant"
          dir="ltr"
          maxLength={63}
          autoCapitalize="none"
          autoComplete="organization"
          spellCheck={false}
        />
      ) : null}
      <Button type="submit" loading={pending}>
        {t('auth.submit')}
      </Button>
      {children}
    </form>
  );
}
