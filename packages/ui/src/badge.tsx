import { cva } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import { CircleQuestionMark } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './lib/cn.js';
import { STATUS, type StatusEnum, type StatusTone, type StatusValue } from './status.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2 py-1 text-caption font-medium text-primary',
  {
    variants: {
      tone: {
        neutral: 'bg-neutral-500/15',
        info: 'bg-primary-100',
        success: 'bg-success-100',
        warning: 'bg-warning-100',
        danger: 'bg-danger-100',
        ai: 'bg-ai-100',
      } satisfies Record<StatusTone, string>,
    },
  },
);

/** The label is text-primary, not the status color: see DISC-028 (contrast). */
const ICON_COLOR: Readonly<Record<StatusTone, string>> = {
  neutral: 'text-secondary',
  info: 'text-primary-600',
  success: 'text-success-600',
  warning: 'text-warning-600',
  danger: 'text-danger-600',
  ai: 'text-ai-600',
};

export interface BadgeProps extends ComponentProps<'span'> {
  readonly tone?: StatusTone;
  /** Required: color is never the only carrier of meaning (Design §13). */
  readonly icon: LucideIcon;
  readonly children: ReactNode;
}

export function Badge({ tone = 'neutral', icon: Icon, className, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      <Icon aria-hidden className={cn('size-4 shrink-0', ICON_COLOR[tone])} />
      {children}
    </span>
  );
}

export interface StatusBadgeProps<E extends StatusEnum> extends Omit<
  BadgeProps,
  'tone' | 'icon' | 'children'
> {
  /** The enum's name in `@kf/contracts`. */
  readonly of: E;
  readonly value: StatusValue<E>;
  readonly locale: 'ar' | 'en';
}

/** The one canonical color, icon and label for a domain status (Design §05). */
export function StatusBadge<E extends StatusEnum>({
  of,
  value,
  locale,
  ...props
}: StatusBadgeProps<E>) {
  const table: Readonly<Record<string, (typeof STATUS)['InvoiceStatus']['PAID'] | undefined>> =
    STATUS[of];
  const status = table[value];
  // API Contract §3.1: a server newer than this client may send a new value.
  if (!status) {
    return (
      <Badge icon={CircleQuestionMark} {...props}>
        {value}
      </Badge>
    );
  }
  return (
    <Badge tone={status.tone} icon={status.icon} {...props}>
      {status[locale]}
    </Badge>
  );
}
