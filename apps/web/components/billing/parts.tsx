'use client';

import { INVOICE_STATUS, PAYMENT_METHOD } from '@kf/contracts';
import { Badge, STATUS, Select, StatusBadge, cn } from '@kf/ui';
import {
  CalendarRange,
  ChevronLeft,
  CircleHelp,
  Coins,
  Hourglass,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { usePlaces } from '@/components/children/data';
import type { InvoiceFlag, InvoiceSummary, Payment } from './data';

const FLAGS: Readonly<Record<InvoiceFlag, LucideIcon>> = {
  prorated: CalendarRange,
  unusual_amount: TrendingUp,
  zero_total: Coins,
};

/** What to look at before a draft is issued (KF-S6-FE-002). */
export function InvoiceFlags({
  invoice: { flags, needs_discount_approval },
}: {
  invoice: Pick<InvoiceSummary, 'flags' | 'needs_discount_approval'>;
}) {
  const t = useTranslations('billing.flags');
  if (flags.length === 0 && !needs_discount_approval) return null;
  return (
    <span className="flex flex-wrap gap-2">
      {needs_discount_approval ? (
        <Badge tone="danger" icon={Hourglass}>
          {t('needs_discount_approval')}
        </Badge>
      ) : null}
      {flags.map((flag) => (
        <Badge
          key={flag}
          tone={flag === 'prorated' ? 'info' : 'warning'}
          icon={FLAGS[flag] ?? CircleHelp}
        >
          {flag in FLAGS ? t(flag) : flag}
        </Badge>
      ))}
    </span>
  );
}

export function InvoiceBadge({ status }: { status: InvoiceSummary['status'] }) {
  return <StatusBadge of="InvoiceStatus" value={status} locale={useLocale()} />;
}

/** CLOSED is in the contract and not in use (DISC-048). */
export function InvoiceStatusOptions() {
  const locale = useLocale();
  return INVOICE_STATUS.filter((status) => status !== 'CLOSED').map((status) => (
    <option key={status} value={status}>
      {STATUS.InvoiceStatus[status][locale]}
    </option>
  ));
}

/** Nothing when the person has one branch. */
export function BranchFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (branch: string) => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { branches } = usePlaces();
  if (!branches || branches.length < 2) return null;
  return (
    <Select
      label={t('fields.branch')}
      value={value}
      onChange={({ target }) => onChange(target.value)}
    >
      <option value="">{t('children.allBranches')}</option>
      {branches.map(({ id, name }) => (
        <option key={id} value={id}>
          {name[locale]}
        </option>
      ))}
    </Select>
  );
}

export const Panel = ({
  title,
  className,
  children,
}: {
  title: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <section
    className={cn(
      'flex flex-col gap-4 rounded-lg border border-default bg-surface p-4 shadow-1',
      className,
    )}
  >
    <h2 className="text-h3 font-semibold">{title}</h2>
    {children}
  </section>
);

export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link
    href={href}
    className="focus-ring inline-flex min-h-touch items-center gap-1 rounded-md font-medium text-primary-600 underline-offset-4 hover:underline"
  >
    {children}
  </Link>
);

/** Back to the list that a record belongs to. */
export const BackLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link
    href={href}
    className="focus-ring inline-flex min-h-touch items-center gap-1 self-start rounded-md font-medium text-primary-600"
  >
    <ChevronLeft aria-hidden className="size-5 rtl:rotate-180" />
    {children}
  </Link>
);

export const MethodName = ({ method }: { method: Payment['method'] }) =>
  STATUS.PaymentMethod[method][useLocale()];

export function MethodOptions() {
  const locale = useLocale();
  return PAYMENT_METHOD.map((method) => (
    <option key={method} value={method}>
      {STATUS.PaymentMethod[method][locale]}
    </option>
  ));
}
