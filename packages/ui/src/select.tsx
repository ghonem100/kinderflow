'use client';

import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { FieldShell, type FieldProps } from './field.js';

export interface SelectProps extends Omit<ComponentProps<'select'>, 'required'>, FieldProps {}

/** The platform's own select, so a phone opens its native picker. Pass `<option>`s. */
export function Select({
  label,
  helper,
  error,
  requiredText,
  id,
  dir,
  className,
  'aria-describedby': describedBy,
  children,
  ...props
}: SelectProps) {
  return (
    <FieldShell
      {...{ label, helper, error, requiredText, id, dir, className, describedBy }}
      boxClassName="relative px-0"
    >
      {(control) => (
        <>
          <select
            {...control}
            className="min-w-0 flex-1 appearance-none rounded-md bg-surface ps-3 pe-10 text-body text-primary outline-none"
            {...props}
          >
            {children}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute end-3 top-1/2 size-5 -translate-y-1/2 text-secondary"
          />
        </>
      )}
    </FieldShell>
  );
}
