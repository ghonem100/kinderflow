'use client';

import { Button, Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/fields';
import { TextLink } from '@/components/auth/text-link';
import { errorMessageKey, type ErrorMessageKey } from '@/lib/api/error';
import { LOGIN_PATH } from '@/lib/auth/paths';
import { requestPasswordReset } from '@/lib/auth/session';

export function ForgotPanel() {
  const t = useTranslations();
  const field = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [invalid, setInvalid] = useState(false);
  const [failure, setFailure] = useState<ErrorMessageKey | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = field.current;
    if (!address || state === 'sending') return;
    const wrong = !address.value || !address.validity.valid;
    setInvalid(wrong);
    setFailure(null);
    if (wrong) return address.focus();

    setState('sending');
    try {
      await requestPasswordReset(address.value);
      setState('sent');
    } catch (error) {
      setFailure(errorMessageKey(error));
      setState('idle');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Always in the page, so that a screen reader hears it change. */}
      <p role="status" className="text-secondary">
        {t(state === 'sent' ? 'auth.forgotDone' : 'auth.forgotBody')}
      </p>
      {state === 'sent' ? null : (
        <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
          {failure ? <FormError>{t(failure)}</FormError> : null}
          <Input
            ref={field}
            label={t('auth.email')}
            type="email"
            name="email"
            dir="ltr"
            maxLength={320}
            autoComplete="username"
            error={invalid ? t('auth.emailInvalid') : undefined}
          />
          <Button type="submit" loading={state === 'sending'}>
            {t('auth.forgotSubmit')}
          </Button>
        </form>
      )}
      <TextLink href={LOGIN_PATH}>{t('auth.backToSignIn')}</TextLink>
    </div>
  );
}
