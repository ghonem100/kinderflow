'use client';

import { cn } from '@kf/ui';
import { formatNumber } from '@kf/i18n';
import { Delete } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';

interface PinPadProps {
  readonly label: string;
  readonly length: number;
  /** Shown under the dots, and read out. */
  readonly message?: ReactNode;
  readonly disabled?: boolean;
  /** Gets the digits once the last one is in. The pad is then empty again. */
  readonly onComplete: (pin: string) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const key = cn(
  'focus-ring tabular flex min-h-touch-lg items-center justify-center rounded-lg border',
  'border-strong bg-surface text-h2 font-semibold active:bg-sunken',
  'disabled:pointer-events-none disabled:opacity-disabled',
);

/** Digits from the buttons or from a keyboard. The digits themselves are never shown. */
export function PinPad({ label, length, message, disabled = false, onComplete }: PinPadProps) {
  const t = useTranslations('gate');
  const locale = useLocale();
  const [digits, setDigits] = useState('');

  const press = (digit: string) => {
    if (disabled) return;
    const next = digits + digit;
    if (next.length < length) return setDigits(next);
    setDigits('');
    onComplete(next);
  };
  const erase = () => setDigits((typed) => typed.slice(0, -1));

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement) return;
    if (/^[0-9]$/.test(event.key)) press(event.key);
    else if (event.key === 'Backspace') erase();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const digitKey = (digit: string) => (
    <button
      key={digit}
      type="button"
      disabled={disabled}
      onClick={() => press(digit)}
      className={key}
    >
      {formatNumber(Number(digit), locale)}
    </button>
  );

  return (
    <div role="group" aria-label={label} className="flex w-full flex-col gap-4">
      <div aria-hidden dir="ltr" className="flex justify-center gap-4">
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            className={cn(
              'size-4 rounded-full border border-strong',
              index < digits.length && 'border-primary-600 bg-primary-600',
            )}
          />
        ))}
      </div>
      <p role="status" className="sr-only">
        {t('pinTyped', { count: digits.length, length })}
      </p>
      <p role="alert" className="min-h-6 text-center font-medium text-danger-600">
        {message}
      </p>
      {/* A phone keypad reads the same way in both languages. */}
      <div dir="ltr" className="grid grid-cols-3 gap-3">
        {KEYS.map(digitKey)}
        <span />
        {digitKey('0')}
        <button
          type="button"
          aria-label={t('erase')}
          disabled={disabled || digits === ''}
          onClick={erase}
          className={key}
        >
          <Delete aria-hidden className="size-6" />
        </button>
      </div>
    </div>
  );
}
