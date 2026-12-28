'use client';

import type { ComponentProps } from 'react';
import { FieldShell, type FieldProps } from './field.js';

export interface TextareaProps extends Omit<ComponentProps<'textarea'>, 'required'>, FieldProps {}

export function Textarea({
  label,
  helper,
  error,
  requiredText,
  id,
  dir,
  className,
  rows = 3,
  'aria-describedby': describedBy,
  ...props
}: TextareaProps) {
  return (
    <FieldShell {...{ label, helper, error, requiredText, id, dir, className, describedBy }}>
      {(control) => (
        <textarea
          {...control}
          rows={rows}
          className="min-w-0 flex-1 resize-y bg-transparent py-2 text-body text-primary outline-none placeholder:text-muted"
          {...props}
        />
      )}
    </FieldShell>
  );
}
