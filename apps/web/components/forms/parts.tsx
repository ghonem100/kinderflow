'use client';

import { STATUS } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { ComponentProps, ReactNode } from 'react';
import { FormError } from '@/components/auth/fields';
import { ApiError, errorMessageKey } from '@/lib/api/error';

/** A failure that no field on screen explains, with the code support needs. */
export function Failure({ error, message }: { error: Error | null; message?: string | undefined }) {
  const t = useTranslations();
  if (!error) return null;
  return (
    <FormError>
      {message ?? t(errorMessageKey(error))}
      {error instanceof ApiError ? (
        <code dir="ltr" className="mt-1 block text-body-sm select-all">
          {error.digest}
        </code>
      ) : null}
    </FormError>
  );
}

interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type'> {
  readonly label: ReactNode;
  readonly helper?: ReactNode;
}

export function Checkbox({ label, helper, ...props }: CheckboxProps) {
  return (
    <label className="flex min-h-touch items-start gap-3 py-2">
      <input type="checkbox" className="focus-ring size-5 shrink-0 accent-primary-600" {...props} />
      <span>
        <span className="font-medium">{label}</span>
        {helper ? <span className="block text-body-sm text-secondary">{helper}</span> : null}
      </span>
    </label>
  );
}

/** The options of a contract enum, with the labels of the status table. */
export function EnumOptions({
  of,
}: {
  of: 'GuardianRelationship' | 'MedicalRecordCategory' | 'ChildDocumentType';
}) {
  const locale = useLocale();
  const t = useTranslations('common');
  return (
    <>
      <option value="">{t('choose')}</option>
      {Object.entries(STATUS[of]).map(([value, labels]) => (
        <option key={value} value={value}>
          {labels[locale]}
        </option>
      ))}
    </>
  );
}
