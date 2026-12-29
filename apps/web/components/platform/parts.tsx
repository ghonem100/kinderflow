'use client';

import type { components } from '@kf/contracts';
import { formatNumber } from '@kf/i18n';
import { Badge, Select, Textarea, type InputProps } from '@kf/ui';
import { CircleCheck, CircleX, Clock, Hourglass, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTenantNames } from './data';

type ExportStatus = components['schemas']['ExportStatus'];

const EXPORT_LOOKS: Readonly<
  Record<ExportStatus, { tone: 'info' | 'success' | 'danger' | 'neutral'; icon: LucideIcon }>
> = {
  pending: { tone: 'info', icon: Hourglass },
  ready: { tone: 'success', icon: CircleCheck },
  failed: { tone: 'danger', icon: CircleX },
  expired: { tone: 'neutral', icon: Clock },
};

export function ExportBadge({ status }: { status: ExportStatus }) {
  const t = useTranslations('exports.status');
  const { tone, icon } = EXPORT_LOOKS[status];
  return (
    <Badge tone={tone} icon={icon}>
      {t(status)}
    </Badge>
  );
}

/** Why. The owners of the nursery can read it, and the field says so. */
export function ReasonField({ error }: { error: InputProps['error'] }) {
  const t = useTranslations();
  return (
    <Textarea
      label={t('platform.reason')}
      helper={t('platform.reasonHelp')}
      name="/reason"
      dir="auto"
      rows={3}
      maxLength={500}
      requiredText={t('common.required')}
      error={error}
    />
  );
}

export function TenantField({
  value,
  name,
  error,
  onChange,
  without = [],
}: {
  value?: string;
  name?: string;
  error?: InputProps['error'];
  onChange?: (id: string) => void;
  without?: readonly string[];
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { data } = useTenantNames();
  return (
    <Select
      label={t('platform.tenant')}
      requiredText={t('common.required')}
      error={error}
      {...(name ? { name } : {})}
      {...(onChange ? { value, onChange: ({ target }) => onChange(target.value) } : {})}
    >
      <option value="">{t('common.choose')}</option>
      {data
        ?.filter(({ id }) => !without.includes(id))
        .map(({ id, name: names, slug }) => (
          <option key={id} value={id}>
            {names[locale]} ({slug})
          </option>
        ))}
    </Select>
  );
}

const GIGA = 1_000_000_000;

/** `1.2 GB`, and `340 MB` below one. */
export function useBytes() {
  const t = useTranslations('platform');
  const locale = useLocale();
  // The unit comes from the messages: `formatNumber` keeps what it returns left to right,
  // which would put an Arabic unit before its number.
  return (bytes: number) => {
    const giga = bytes >= GIGA;
    const n = formatNumber(giga ? bytes / GIGA : bytes / (GIGA / 1_000), locale, {
      maximumFractionDigits: 1,
    });
    return giga ? t('gigabytes', { n }) : t('megabytes', { n });
  };
}
