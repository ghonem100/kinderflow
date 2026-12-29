'use client';

import { formatDateTime } from '@kf/i18n';
import { Badge, StatusBadge } from '@kf/ui';
import { CheckCheck, Clock, Hourglass, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useNow } from '@/components/attendance/parts';
import { Card } from '@/components/children/section';
import { useViewer } from '@/components/roles';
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
      {review && isWaiting(incident) ? <Age severity={severity} filedAt={review.filed_at} /> : null}
    </span>
  );
}

/** How long the family has been waiting to hear, and whether that is too long. */
function Age({ severity, filedAt }: { severity: Incident['severity']; filedAt: string }) {
  const t = useTranslations('incidents');
  const waited = Math.max(0, useNow(60_000) - Date.parse(filedAt));
  const minutes = Math.floor(waited / 60_000);
  const hours = Math.floor(minutes / 60);
  const age =
    hours >= 48
      ? t('ageDays', { count: Math.floor(hours / 24) })
      : hours > 0
        ? t('ageHours', { count: hours })
        : t('ageMinutes', { count: minutes });
  return waited > REVIEW_WITHIN_MS[severity] ? (
    <Badge tone="danger" icon={TriangleAlert}>
      {t('late', { age })}
    </Badge>
  ) : (
    <Badge icon={Hourglass}>{age}</Badge>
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
