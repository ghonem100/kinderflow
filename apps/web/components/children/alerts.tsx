import { Badge, STATUS } from '@kf/ui';
import { useLocale, useTranslations } from 'next-intl';
import type { ChildAlert } from './data';

/** BR-05: always in view, each with an icon and words, never color alone. */
export function AlertChips({ alerts }: { alerts: readonly ChildAlert[] }) {
  const t = useTranslations('children');
  const locale = useLocale();
  if (alerts.length === 0) return null;
  return (
    <ul aria-label={t('alerts')} className="flex flex-wrap gap-2">
      {alerts.map(({ id, category, summary }) => {
        const { icon, [locale]: label } = STATUS.MedicalRecordCategory[category];
        return (
          <li key={id}>
            <Badge tone="danger" icon={icon}>
              <bdi>{t('alert', { category: label, summary })}</bdi>
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}
