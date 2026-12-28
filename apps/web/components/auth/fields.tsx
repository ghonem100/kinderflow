'use client';

import { Input, type InputProps } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

/** Why a form was not accepted, above its fields. */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md bg-danger-100 p-3 font-medium text-danger-600">
      {children}
    </p>
  );
}

/** A password with a way to read it back, which is why no form asks for it twice. */
export function PasswordField(props: Omit<InputProps, 'type' | 'name' | 'dir'>) {
  const t = useTranslations('auth');
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Input {...props} type={visible ? 'text' : 'password'} name="password" dir="ltr" />
      <label className="flex min-h-touch items-center gap-3 self-start">
        <input
          type="checkbox"
          checked={visible}
          onChange={(event) => setVisible(event.target.checked)}
          className="focus-ring size-5 accent-primary-600"
        />
        {t('showPassword')}
      </label>
    </>
  );
}
