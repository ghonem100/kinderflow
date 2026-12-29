'use client';

import { Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@/components/auth/fields';
import { NewPasswordForm, useLinkToken } from '@/components/auth/new-password-form';
import { SecondFactor } from '@/components/auth/second-factor';
import { acceptInvitation, isChallenge, type Challenge } from '@/lib/auth/session';
import { LOGIN_PATH } from '@/lib/auth/paths';
import type { SessionHint } from '@/lib/session';
import { homeFor } from '@/lib/surfaces';

export function InvitePanel() {
  const t = useTranslations();
  const router = useRouter();
  const token = useLinkToken();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const enter = ({ roles }: SessionHint) => router.replace(homeFor(roles));

  // The account is active by now, so going back means signing in.
  if (challenge)
    return (
      <SecondFactor
        challenge={challenge}
        onSignedIn={enter}
        onBack={() => router.replace(LOGIN_PATH)}
      />
    );
  if (token === null) return <FormError>{t('errors.auth_invite_expired')}</FormError>;
  return (
    <>
      <p className="mb-6 text-secondary">{t('auth.inviteBody')}</p>
      <NewPasswordForm
        submitLabel={t('auth.inviteSubmit')}
        onSubmit={async (password, form) => {
          const name = String(form.get('display_name')).trim();
          const result = await acceptInvitation({
            token: token ?? '',
            password,
            ...(name ? { display_name: name } : {}),
          });
          if (isChallenge(result)) setChallenge(result);
          else if (result) enter(result);
          else return 'auth.noAccess';
        }}
      >
        <Input
          label={t('auth.displayName')}
          name="display_name"
          maxLength={120}
          autoComplete="name"
        />
      </NewPasswordForm>
    </>
  );
}
