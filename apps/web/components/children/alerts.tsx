import { Badge, STATUS } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { ChildAlert } from './data';

/** One alert, for places where a list cannot stand, such as inside a button. */
export function AlertBadge({ alert: { category, summary } }: { alert: ChildAlert }) {
  const t = useTranslations('children');
  const locale = useLocale();
  const { icon, [locale]: label } = STATUS.MedicalRecordCategory[category];
  return (
    <Badge tone="danger" icon={icon}>
      <bdi>{t('alert', { category: label, summary })}</bdi>
    </Badge>
  );
}

/** BR-05: always in view, each with an icon and words, never color alone. */
export function AlertChips({ alerts }: { alerts: readonly ChildAlert[] }) {
  const t = useTranslations('children');
  if (alerts.length === 0) return null;
  return (
    <ul aria-label={t('alerts')} className="flex flex-wrap gap-2">
      {alerts.map((alert) => (
        <li key={alert.id}>
          <AlertBadge alert={alert} />
        </li>
      ))}
    </ul>
  );
}
