'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, StatusBadge } from '@kf/ui';
import { CheckCheck, Clock } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/children/section';
import { useViewer } from '@/components/roles';
import { Waited } from '@/components/waited';
import { recordHref } from '@/lib/surfaces';
import { REVIEW_WITHIN_MS, isWaiting, useIncidentZone, type Incident } from './data';

/** Severity and state for staff. A family sees only whether it has confirmed. */
export function IncidentBadges({ incident }: { incident: Incident }) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  const { severity, status, acknowledged_by_me: mine, review } = incident;
  return (
    <span className="flex flex-wrap gap-2">
      <StatusBadge of="IncidentSeverity" value={severity} locale={locale} />
      {review ? (
        <StatusBadge of="IncidentStatus" value={status} locale={locale} />
      ) : mine ? (
        <Badge tone="success" icon={CheckCheck}>
          {t('confirmed')}
        </Badge>
      ) : (
        <Badge tone="warning" icon={Clock}>
          {t('toConfirm')}
        </Badge>
      )}
      {review && isWaiting(incident) ? (
        <Waited since={review.filed_at} within={REVIEW_WITHIN_MS[severity]} />
      ) : null}
    </span>
  );
}

export function IncidentCard({ incident }: { incident: Incident }) {
  const t = useTranslations('incidents');
  const locale = useLocale();
  const { surface } = useViewer();
  const zone = useIncidentZone();
  const { id, child, type, occurred_at, description } = incident;
  return (
    <Card>
      <div className="relative flex flex-col gap-2">
        <h2 className="text-h3 font-semibold">
          <Link
            href={recordHref(surface, 'incidents', id)}
            className="focus-ring rounded-sm after:absolute after:inset-0"
          >
            {t(`types.${type}`)}: <bdi>{child.name[locale]}</bdi>
          </Link>
        </h2>
        <IncidentBadges incident={incident} />
        <p dir="auto" className="line-clamp-2">
          {description}
        </p>
        <p className="text-body-sm text-secondary">
          {formatDateTime(occurred_at, locale, { timeZone: zone(incident) })}
        </p>
      </div>
    </Card>
  );
}
