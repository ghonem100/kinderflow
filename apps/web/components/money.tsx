import { formatMoney, type Money as MoneyValue } from '@kf/i18n';
import { cn } from '@kf/ui';
import { useLocale } from 'next-intl';

/** Design §03: semibold tabular figures; a negative amount is red with a minus. */
export function Money({ value, className }: { value: MoneyValue; className?: string }) {
  return (
    <bdi
      className={cn(
        'tabular font-semibold whitespace-nowrap',
        value.amount_minor < 0 && 'text-danger-600',
        className,
      )}
    >
      {formatMoney(value, useLocale())}
    </bdi>
  );
}
