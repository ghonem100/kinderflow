'use client';

import type { ErrorCode } from '@kf/contracts';
import { Button, Input } from '@kf/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { QrCode } from '@/components/qr-code';
import { ApiError, errorMessageKey, type ErrorMessageKey } from '@/lib/api/error';
import { giveSecondFactor, type Challenge, type SecondFactorResult } from '@/lib/auth/session';
import { toLatinDigits } from '@/lib/forms';
import type { SessionHint } from '@/lib/session';
import { FormError } from './fields';

/** The password has to be entered again: the challenge ran out, or the password changed. */
const CHALLENGE_IS_OVER = new Set<ErrorCode>(['AUTH_TOKEN_EXPIRED', 'AUTH_TOKEN_INVALID']);

interface SecondFactorProps {
  readonly challenge: Challenge;
  readonly onSignedIn: (session: SessionHint) => void;
  /** Back to the password, with the reason if there is one. */
  readonly onBack: (reason: ErrorMessageKey | 'auth.noAccess' | null) => void;
}

/** What comes after the password of platform staff and owners (RBAC §1.1). */
export function SecondFactor({ challenge, onSignedIn, onBack }: SecondFactorProps) {
  const [result, setResult] = useState<SecondFactorResult | null>(null);

  const proceed = async (from: SecondFactorResult) => {
    const session = await from.begin();
    if (session) onSignedIn(session);
    else onBack('auth.noAccess');
  };

  if (result?.recoveryCodes)
    return <RecoveryCodes codes={result.recoveryCodes} onSaved={() => proceed(result)} />;
  return (
    <CodeForm
      challenge={challenge}
      onAccepted={async (accepted) => {
        if (accepted.recoveryCodes) setResult(accepted);
        else await proceed(accepted);
      }}
      onBack={onBack}
    />
  );
}

/** Takes the focus, so that a screen reader starts at what is new. */
function StepTitle({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <h2 ref={title} tabIndex={-1} className="text-h2 font-semibold outline-none">
      {children}
    </h2>
  );
}

function CodeForm({
  challenge,
  onAccepted,
  onBack,
}: {
  readonly challenge: Challenge;
  readonly onAccepted: (result: SecondFactorResult) => Promise<void>;
  readonly onBack: SecondFactorProps['onBack'];
}) {
  const t = useTranslations();
  const field = useRef<HTMLInputElement>(null);
  const { setup } = challenge;
  const [byRecovery, setByRecovery] = useState(false);
  const [pending, setPending] = useState(false);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<ErrorMessageKey | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!field.current || pending) return;
    const code = toLatinDigits(field.current.value).replace(/[\s-]/g, '');
    const isWhole = byRecovery ? code.length === 16 : /^\d{6}$/.test(code);
    setFailure(null);
    setMissing(!isWhole);
    if (!isWhole) return field.current.focus();

    setPending(true);
    try {
      // The button stays busy while the next page loads.
      return await onAccepted(await giveSecondFactor(challenge, code));
    } catch (error) {
      const reason = errorMessageKey(error);
      if (error instanceof ApiError && error.code && CHALLENGE_IS_OVER.has(error.code))
        return onBack(reason);
      setFailure(reason);
      field.current?.select();
    }
    setPending(false);
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <StepTitle>{t(setup ? 'auth.mfaSetupTitle' : 'auth.mfaTitle')}</StepTitle>
      {setup ? <Setup {...setup} /> : null}
      {failure ? <FormError>{t(failure)}</FormError> : null}
      <Input
        // The two are different things to type, so nothing is carried over.
        key={String(byRecovery)}
        ref={field}
        label={t(byRecovery ? 'auth.mfaRecoveryCode' : 'auth.mfaCode')}
        helper={t(byRecovery ? 'auth.mfaRecoveryHelp' : 'auth.mfaCodeHelp')}
        name="code"
        dir="ltr"
        maxLength={32}
        inputMode={byRecovery ? 'text' : 'numeric'}
        autoComplete={byRecovery ? 'off' : 'one-time-code'}
        autoCapitalize="characters"
        spellCheck={false}
        error={
          missing
            ? t(byRecovery ? 'auth.mfaRecoveryIncomplete' : 'auth.mfaCodeIncomplete')
            : undefined
        }
      />
      <Button type="submit" loading={pending}>
        {t('auth.submit')}
      </Button>
      {setup ? null : (
        <Button
          variant="ghost"
          onClick={() => {
            setByRecovery(!byRecovery);
            setMissing(false);
            setFailure(null);
          }}
        >
          {t(byRecovery ? 'auth.mfaUseApp' : 'auth.mfaUseRecovery')}
        </Button>
      )}
      <Button variant="ghost" onClick={() => onBack(null)}>
        {t('auth.backToSignIn')}
      </Button>
    </form>
  );
}

function Setup({ secret, otpauth_url: url }: NonNullable<Challenge['setup']>) {
  const t = useTranslations('auth');
  return (
    <>
      <p className="text-secondary">{t('mfaSetupBody')}</p>
      <div className="light mx-auto w-1/2 rounded-lg border border-default bg-surface text-primary">
        <QrCode text={url} label={t('mfaQr')} />
      </div>
      <a
        href={url}
        className="focus-ring self-start rounded-sm font-medium text-primary-600 underline"
      >
        {t('mfaOpenApp')}
      </a>
      <div>
        <p className="text-secondary">{t('mfaKey')}</p>
        <p dir="ltr" className="text-start font-medium break-words select-all">
          {secret.match(/.{1,4}/g)?.join(' ')}
        </p>
      </div>
    </>
  );
}

function RecoveryCodes({
  codes,
  onSaved,
}: {
  readonly codes: readonly string[];
  readonly onSaved: () => Promise<void>;
}) {
  const t = useTranslations();
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failure, setFailure] = useState<ErrorMessageKey | null>(null);

  const proceed = async () => {
    setPending(true);
    setFailure(null);
    try {
      return await onSaved();
    } catch (error) {
      setFailure(errorMessageKey(error));
    }
    setPending(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <StepTitle>{t('auth.mfaCodesTitle')}</StepTitle>
      <p className="text-secondary">{t('auth.mfaCodesBody')}</p>
      {failure ? <FormError>{t(failure)}</FormError> : null}
      <ul dir="ltr" className="rounded-md bg-sunken p-4 text-center font-medium select-all">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button
        variant="secondary"
        onClick={() =>
          // Refused by some browsers: the codes can still be selected by hand.
          void navigator.clipboard.writeText(codes.join('\n')).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {t('auth.mfaCodesCopy')}
      </Button>
      <p role="status" className="text-secondary empty:hidden">
        {copied ? t('auth.mfaCodesCopied') : null}
      </p>
      <Button loading={pending} onClick={() => void proceed()}>
        {t('auth.mfaCodesSaved')}
      </Button>
    </div>
  );
}
