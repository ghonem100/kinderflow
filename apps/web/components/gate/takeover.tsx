'use client';

import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRoster } from '@/lib/attendance/provider';
import { useOnline } from '@/lib/use-online';

const action =
  'flex min-h-kiosk-action flex-1 items-center justify-center rounded-xl px-8 text-h2 font-semibold ' +
  'focus-visible:outline-(length:--kf-focus-width) focus-visible:outline-offset-(--kf-focus-offset) focus-visible:outline-current';

export interface Refusal {
  readonly child: string;
  readonly person: string | null;
}

const KEY = 'kf-gate-refusal';

/** Survives a reload and leaving the page, so neither one dismisses the refusal. */
export function useRefusal() {
  const [refusal, setRefusal] = useState<Refusal | null>(
    () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Refusal | null,
  );
  const change = (next: Refusal | null) => {
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
    else sessionStorage.removeItem(KEY);
    setRefusal(next);
  };
  return [refusal, change] as const;
}

/**
 * SEC-SAFE-001 on screen (Design §07, §11). It appears at once, covers everything
 * and leaves only through its two buttons: not Escape, not a tap beside it, not
 * the back gesture. It offers no way to overrule the refusal.
 */
export function Takeover({ child, person, onBack }: Refusal & { onBack: () => void }) {
  const t = useTranslations('gate');
  const online = useOnline();
  const phone = useRoster(({ header }) => header?.branch.phone ?? null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const [calling, setCalling] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    closing.current = false;
    node?.showModal();
    return () => {
      closing.current = true;
      node?.close();
    };
  }, []);

  useEffect(() => {
    const stay = () => window.history.pushState(null, '');
    stay();
    window.addEventListener('popstate', stay);
    return () => window.removeEventListener('popstate', stay);
  }, []);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby="takeover-title"
      aria-describedby="takeover-body"
      onCancel={(event) => event.preventDefault()}
      // A browser lets a second Escape through.
      onClose={() => {
        if (!closing.current) dialog.current?.showModal();
      }}
      className="z-takeover m-0 h-dvh max-h-none w-full max-w-none flex-col items-center justify-center gap-6 bg-danger-600 p-8 text-center text-inverse open:flex"
    >
      <ShieldAlert aria-hidden className="size-illustration" />
      <h1 id="takeover-title" className="text-display font-bold">
        {t('deniedTitle')}
      </h1>
      <div id="takeover-body" className="flex flex-col gap-3 text-h2">
        <p className="font-semibold">{t('deniedBody', { name: child })}</p>
        {person ? <p>{t('deniedPerson', { name: person })}</p> : null}
        <p>{t(online ? 'deniedSent' : 'deniedSaved')}</p>
      </div>
      <div role="status" className="min-h-10 text-h1 font-bold">
        {calling ? (phone ? null : t('callNoNumber')) : null}
      </div>
      <div className="flex w-full max-w-form gap-4">
        {phone ? (
          <a
            href={`tel:${phone}`}
            onClick={() => setCalling(true)}
            className={`${action} bg-surface text-danger-600`}
          >
            {/* Most tablets cannot call, so the number is there to read. */}
            <span>
              {t('callManager')}{' '}
              <bdi dir="ltr" className="tabular block text-h3">
                {phone}
              </bdi>
            </span>
          </a>
        ) : (
          <button
            type="button"
            onClick={() => setCalling(true)}
            className={`${action} bg-surface text-danger-600`}
          >
            {t('callManager')}
          </button>
        )}
        <button type="button" onClick={onBack} className={`${action} border-2 border-current`}>
          {t('back')}
        </button>
      </div>
    </dialog>
  );
}
