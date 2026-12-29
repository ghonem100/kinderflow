'use client';

import { currencyLabel } from '@kf/i18n';
import { Input, type InputProps } from '@kf/ui';
import { useLocale } from 'next-intl';

interface AmountInputProps extends Omit<InputProps, 'type' | 'dir' | 'suffix' | 'inputMode'> {
  readonly currency: string;
}

/**
 * An amount of money. In a form, `lib/forms.ts` reads it into minor units, and
 * it is text here so that no browser turns it into a float on the way.
 */
export function AmountInput({ currency, ...props }: AmountInputProps) {
  return (
    <Input
      {...props}
      inputMode="decimal"
      autoComplete="off"
      dir="ltr"
      suffix={currencyLabel(currency, useLocale())}
      data-currency={currency}
    />
  );
}
