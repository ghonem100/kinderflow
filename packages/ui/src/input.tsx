'use client';

import type { ComponentProps, ReactNode } from 'react';
import { FieldShell, type FieldProps } from './field.js';

export interface InputProps
  extends Omit<ComponentProps<'input'>, 'prefix' | 'required'>, FieldProps {
  /** Fixed text before the value, such as a phone code. */
  readonly prefix?: ReactNode;
  /** Fixed text after the value, such as a currency. */
  readonly suffix?: ReactNode;
}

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
  return (
    <FieldShell
      {...{ label, helper, error, requiredText, prefix, suffix, id, dir, className, describedBy }}
    >
      {(control) => (
        <input
          {...control}
          className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-muted"
          {...props}
        />
      )}
    </FieldShell>
  );
}
