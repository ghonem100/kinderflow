'use client';

import { Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { FormError } from '@/components/auth/fields';
import { NewPasswordForm, useLinkToken } from '@/components/auth/new-password-form';
import { acceptInvitation } from '@/lib/auth/session';
import { homeFor } from '@/lib/surfaces';

export function InvitePanel() {
  const t = useTranslations();
  const router = useRouter();
  const token = useLinkToken();

  if (token === null) return <FormError>{t('errors.auth_invite_expired')}</FormError>;
  return (
    <>
      <p className="mb-6 text-secondary">{t('auth.inviteBody')}</p>
      <NewPasswordForm
        submitLabel={t('auth.inviteSubmit')}
        onSubmit={async (password, form) => {
          const name = String(form.get('display_name')).trim();
          const session = await acceptInvitation({
            token: token ?? '',
            password,
            ...(name ? { display_name: name } : {}),
          });
          if (!session) return 'auth.noAccess';
          router.replace(homeFor(session.roles));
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
