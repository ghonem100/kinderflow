'use client';

import { Button, buttonVariants } from '@kf/ui';
import { LockKeyhole, LogOut, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { LoginForm } from '@/components/auth/login-form';
import { LocaleSwitch } from '@/components/locale-switch';
import { authState, signOut } from '@/lib/auth/session';
import {
  PIN_LENGTH,
  forgetGateLock,
  gateLock,
  lockAgain,
  lockWithNewPin,
  unlock,
  watchGateLock,
} from '@/lib/gate/lock';
import { useOnline } from '@/lib/use-online';
import { PinPad } from './pin-pad';

export function useGateLock() {
  useEffect(() => watchGateLock(), []);
  return useStore(gateLock);
}

/** Hides the browser's own controls. Some browsers refuse, and gate mode works without it. */
const enterFullScreen = () => void document.documentElement.requestFullscreen?.().catch(() => {});
const leaveFullScreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
};

/** The gate while the tablet is in gate mode, else the page that starts it. */
export function GateLockSwitch({ children }: { children: ReactNode }) {
  const { known, locked } = useGateLock();
  if (!known) return null;
  return locked ? children : <StartGate />;
}

/** Also the page after leaving gate mode, so it holds the ways out. */
function StartGate() {
  const t = useTranslations('gate');
  const { hasPin } = useStore(gateLock);
  const [choosing, setChoosing] = useState(false);
  const [leaving, setLeaving] = useState<'no' | 'yes' | 'failed'>('no');

  if (choosing) return <ChoosePin onCancel={() => setChoosing(false)} />;
  return (
    <section className="m-auto flex w-full max-w-sheet flex-col gap-4">
      <h1 className="text-h1 font-semibold">{t('startTitle')}</h1>
      <p className="text-secondary">{t('startBody')}</p>
      <Button
        variant="kiosk"
        onClick={() => {
          if (!hasPin) return setChoosing(true);
          enterFullScreen();
          lockAgain();
        }}
      >
        {t('start')}
      </Button>
      {hasPin ? (
        <Button variant="secondary" className="min-h-touch-lg" onClick={() => setChoosing(true)}>
          {t('changePin')}
        </Button>
      ) : null}
      <Link
        href="/console"
        className={buttonVariants({ variant: 'secondary', className: 'min-h-touch-lg' })}
      >
        {t('toConsole')}
      </Link>
      <div className="flex items-center justify-between">
        <LocaleSwitch />
        <Button
          variant="ghost"
          icon={<LogOut />}
          loading={leaving === 'yes'}
          onClick={() => {
            setLeaving('yes');
            signOut().catch(() => setLeaving('failed'));
          }}
        >
          {t('signOut')}
        </Button>
      </div>
      {leaving === 'failed' ? (
        <p role="alert" className="text-danger-600">
          {t('signOutFailed')}
        </p>
      ) : null}
    </section>
  );
}

function ChoosePin({ onCancel }: { onCancel: () => void }) {
  const t = useTranslations('gate');
  const [first, setFirst] = useState<string | null>(null);
  const [differs, setDiffers] = useState(false);

  const complete = (pin: string) => {
    setDiffers(false);
    if (first === null) return setFirst(pin);
    if (pin === first) {
      enterFullScreen();
      return void lockWithNewPin(pin);
    }
    setFirst(null);
    setDiffers(true);
  };

  return (
    <section className="m-auto flex w-full max-w-sheet flex-col gap-4">
      <h1 className="text-h1 font-semibold">{t(first === null ? 'choosePin' : 'repeatPin')}</h1>
      <p className="text-secondary">{t('choosePinHelp')}</p>
      <PinPad
        key={first ?? 'first'}
        label={t(first === null ? 'choosePin' : 'repeatPin')}
        length={PIN_LENGTH}
        message={differs ? t('pinDiffers') : null}
        onComplete={complete}
      />
      <Button variant="secondary" className="min-h-touch-lg" onClick={onCancel}>
        {t('cancel')}
      </Button>
    </section>
  );
}

/** The one way out of gate mode. It sits in the status strip. */
export function GateExit() {
  const t = useTranslations('gate');
  const { locked } = useStore(gateLock);
  const [open, setOpen] = useState(false);
  if (!locked) return null;
  return (
    <>
      <Button
        variant="ghost"
        icon={<LockKeyhole />}
        className="min-h-touch-lg"
        onClick={() => setOpen(true)}
      >
        {t('exit')}
      </Button>
      {open ? <ExitDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ExitDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('gate');
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [problem, setProblem] = useState<'wrong' | 'paused' | null>(null);
  const [checking, setChecking] = useState(false);
  const [forgot, setForgot] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const complete = async (pin: string) => {
    setChecking(true);
    setProblem(null);
    const result = await unlock(pin);
    setChecking(false);
    if (result === 'ok') return leaveFullScreen();
    setProblem(result);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-sheet flex-col gap-4 rounded-lg bg-surface p-6 text-primary shadow-3 backdrop:bg-neutral-950/50 open:flex"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-h2 font-semibold">
          {t(forgot ? 'forgotPin' : 'enterPin')}
        </h2>
        <button
          type="button"
          aria-label={t('cancel')}
          onClick={onClose}
          className="focus-ring flex size-touch-lg shrink-0 items-center justify-center rounded-md"
        >
          <X aria-hidden className="size-6" />
        </button>
      </div>
      {forgot ? (
        <ForgotPin />
      ) : (
        <>
          <PinPad
            label={t('enterPin')}
            length={PIN_LENGTH}
            message={problem ? t(problem === 'wrong' ? 'pinWrong' : 'pinPaused') : null}
            disabled={checking}
            onComplete={(pin) => void complete(pin)}
          />
          <Button variant="ghost" className="min-h-touch-lg" onClick={() => setForgot(true)}>
            {t('forgotPin')}
          </Button>
        </>
      )}
    </dialog>
  );
}

/** The account's password also ends gate mode. The next start then asks for a new PIN. */
function ForgotPin() {
  const t = useTranslations('gate');
  const online = useOnline();
  const user = useStore(authState, (state) => state.user);
  if (!online || !user) return <p className="text-secondary">{t('forgotOffline')}</p>;
  return (
    <>
      <p className="text-secondary">{t('forgotBody')}</p>
      <LoginForm
        account={{ email: user.email, ...(user.tenant ? { tenant: user.tenant.slug } : {}) }}
        onSignedIn={() => {
          leaveFullScreen();
          forgetGateLock();
        }}
      />
    </>
  );
}

/** On the surfaces a receptionist also uses: a tablet in gate mode goes back to the gate. */
export function GateGuard() {
  const { locked } = useGateLock();
  useEffect(() => {
    if (locked) window.location.replace('/gate');
  }, [locked]);
  return null;
}
