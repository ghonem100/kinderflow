'use client';

import { Button } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { ApiError, errorMessageKey, type ErrorMessageKey } from '@/lib/api/error';
import { FormError, PasswordField } from './fields';

/** RBAC §1.1. The API decides; this only saves a round trip. */
const MIN_LENGTH = 10;

const PROBLEMS = {
  PASSWORD_TOO_SHORT: 'auth.passwordShort',
  PASSWORD_TOO_LONG: 'auth.passwordLong',
  PASSWORD_BREACHED: 'auth.passwordBreached',
} as const;
type PasswordProblem = (typeof PROBLEMS)[keyof typeof PROBLEMS];

/** The API's verdict on the password itself, if that is what it refused. */
function passwordProblem(error: unknown): PasswordProblem | null {
  const items = error instanceof ApiError ? (error.problem?.errors ?? []) : [];
  const code = items.map((item) => item.code).find((item) => Object.hasOwn(PROBLEMS, item));
  return code ? PROBLEMS[code as keyof typeof PROBLEMS] : null;
}

const onHashChange = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

/** Emailed links carry their token after `#`, which browsers never send to a server. */
export const useLinkToken = (): string | null | undefined =>
  useSyncExternalStore(
    onHashChange,
    () => new URLSearchParams(window.location.hash.slice(1)).get('token'),
    () => undefined,
  );

interface NewPasswordFormProps {
  readonly submitLabel: string;
  /** Fields before the password. */
  readonly children?: ReactNode;
  /** Shown under a failure that another try will not fix. */
  readonly recovery?: ReactNode;
  /** Resolves to a message when the account cannot continue. */
  readonly onSubmit: (password: string, form: FormData) => Promise<'auth.noAccess' | void>;
}

export function NewPasswordForm({
  submitLabel,
  children,
  recovery,
  onSubmit,
}: NewPasswordFormProps) {
  const t = useTranslations();
  const field = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<PasswordProblem | null>(null);
  const [failure, setFailure] = useState<ErrorMessageKey | 'auth.noAccess' | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    setFailure(null);
    setProblem(null);
    if ([...password].length < MIN_LENGTH) {
      setProblem('auth.passwordShort');
      field.current?.focus();
      return;
    }
    setPending(true);
    try {
      const refused = await onSubmit(password, form);
      // The button stays busy while the next page loads.
      if (!refused) return;
      setFailure(refused);
    } catch (error) {
      const reason = passwordProblem(error);
      if (reason) {
        setProblem(reason);
        field.current?.focus();
      } else setFailure(errorMessageKey(error));
    }
    setPending(false);
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      {failure ? (
        <>
          <FormError>{t(failure)}</FormError>
          {recovery}
        </>
      ) : null}
      {children}
      <PasswordField
        ref={field}
        label={t('auth.newPassword')}
        helper={t('auth.newPasswordHelp')}
        autoComplete="new-password"
        error={problem ? t(problem) : undefined}
      />
      <Button type="submit" loading={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}
