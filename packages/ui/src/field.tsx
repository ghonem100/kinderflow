'use client';

import { useId, type ReactNode } from 'react';
import { cn } from './lib/cn.js';

export interface FieldProps {
  /** Always visible; a placeholder is never the label (Design §03). */
  readonly label: ReactNode;
  readonly helper?: ReactNode;
  /** Localized message for the field, usually from the API's `errors[]`. */
  readonly error?: ReactNode;
  /** Makes the field required and says so in words, e.g. "required" (Design §13). */
  readonly requiredText?: string | undefined;
}

interface ControlProps {
  readonly id: string;
  readonly required: boolean;
  readonly 'aria-invalid': true | undefined;
  readonly 'aria-describedby': string | undefined;
}

interface FieldShellProps extends FieldProps {
  readonly id: string | undefined;
  readonly dir?: string | undefined;
  readonly className?: string | undefined;
  readonly boxClassName?: string;
  readonly describedBy?: string | undefined;
  /** Fixed text before and after the control. */
  readonly prefix?: ReactNode;
  readonly suffix?: ReactNode;
  readonly children: (control: ControlProps) => ReactNode;
}

const affix = 'flex shrink-0 items-center text-secondary';

/** Label, bordered box, error and helper around one control. Input, Select and Textarea use it. */
export function FieldShell({
  label,
  helper,
  error,
  requiredText,
  id,
  dir,
  className,
  boxClassName,
  describedBy,
  prefix,
  suffix,
  children,
}: FieldShellProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const helperId = `${controlId}-helper`;
  const errorId = `${controlId}-error`;
  const prefixId = `${controlId}-prefix`;
  const suffixId = `${controlId}-suffix`;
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
      <label htmlFor={controlId} className="text-body-sm font-medium text-secondary">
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
          // The calendar button inside a date field has the focus without the field having it.
          'has-[input:focus-within:not(:focus)]:outline-(length:--kf-focus-width)',
          'has-disabled:bg-sunken has-disabled:opacity-disabled',
          error ? 'border-danger-600 outline-danger-600' : 'border-strong outline-primary-600',
          boxClassName,
        )}
      >
        {prefix ? (
          <span id={prefixId} className={affix}>
            {prefix}
          </span>
        ) : null}
        {children({
          id: controlId,
          required: requiredText !== undefined,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': description || undefined,
        })}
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
