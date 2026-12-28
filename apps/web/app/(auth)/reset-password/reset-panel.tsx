'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/auth/fields';
import { NewPasswordForm, useLinkToken } from '@/components/auth/new-password-form';
import { TextLink } from '@/components/auth/text-link';
import { FORGOT_PASSWORD_PATH, LOGIN_PATH } from '@/lib/auth/paths';
import { resetPassword } from '@/lib/auth/session';

export function ResetPanel() {
  const t = useTranslations();
  const token = useLinkToken();
  const [done, setDone] = useState(false);
  const newLink = <TextLink href={FORGOT_PASSWORD_PATH}>{t('auth.newLink')}</TextLink>;

  if (done) {
    return (
      <div role="status" className="flex flex-col gap-4">
        <p>{t('auth.resetDone')}</p>
        <TextLink href={LOGIN_PATH}>{t('auth.title')}</TextLink>
      </div>
    );
  }
  if (token === null) {
    return (
      <div className="flex flex-col gap-4">
        <FormError>{t('errors.auth_reset_token_invalid')}</FormError>
        {newLink}
      </div>
    );
  }
  return (
    <NewPasswordForm
      submitLabel={t('auth.resetSubmit')}
      recovery={newLink}
      onSubmit={async (password) => {
        await resetPassword({ token: token ?? '', password });
        setDone(true);
      }}
    />
  );
}
