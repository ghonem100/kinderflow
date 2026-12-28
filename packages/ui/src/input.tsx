'use client';

import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from './lib/cn.js';

export interface InputProps extends Omit<ComponentProps<'input'>, 'prefix' | 'required'> {
  /** Always visible; a placeholder is never the label (Design §03). */
  readonly label: ReactNode;
  readonly helper?: ReactNode;
  /** Localized message for the field, usually from the API's `errors[]`. */
  readonly error?: ReactNode;
  /** Makes the field required and says so in words, e.g. "required" (Design §13). */
  readonly requiredText?: string;
  /** Fixed text before the value, such as a phone code. */
  readonly prefix?: ReactNode;
  /** Fixed text after the value, such as a currency. */
  readonly suffix?: ReactNode;
}

const affix = 'flex shrink-0 items-center text-secondary';

export function Input({
  label,
  helper,
  error,
  requiredText,
  prefix,
  suffix,
  id,
  dir,
  className,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;
  const prefixId = `${inputId}-prefix`;
  const suffixId = `${inputId}-suffix`;
  const description = [
    describedBy,
    prefix && prefixId,
    suffix && suffixId,
    error && errorId,
    helper && helperId,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={inputId} className="text-body-sm font-medium text-secondary">
        {label}
        {requiredText ? (
          <>
            {' '}
            <span className="font-regular">({requiredText})</span>
          </>
        ) : null}
      </label>
      {/* `dir` covers the affixes too, so a phone number reads +20 first in Arabic. */}
      <div
        dir={dir}
        className={cn(
          'flex min-h-touch items-stretch gap-2 rounded-md border bg-surface px-3',
          'outline-offset-(--kf-focus-offset) has-focus-visible:outline-(length:--kf-focus-width)',
          'has-disabled:bg-sunken has-disabled:opacity-disabled',
          error
            ? 'border-danger-600 has-focus-visible:outline-danger-600'
            : 'border-strong has-focus-visible:outline-primary-600',
        )}
      >
        {prefix ? (
          <span id={prefixId} className={affix}>
            {prefix}
          </span>
        ) : null}
        <input
          id={inputId}
          required={requiredText !== undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={description || undefined}
          className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-muted"
          {...props}
        />
        {suffix ? (
          <span id={suffixId} className={affix}>
            {suffix}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="text-body-sm text-danger-600">
          {error}
        </p>
      ) : null}
      {helper ? (
        <p id={helperId} className="text-body-sm text-secondary">
          {helper}
        </p>
      ) : null}
    </div>
  );
}
