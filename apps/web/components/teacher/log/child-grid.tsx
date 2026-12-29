'use client';

import { Badge, cn } from '@kf/ui';
import { Check, Moon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useClock } from '@/components/attendance/parts';
import { RosterPhoto } from '@/components/attendance/photo';
import { AlertBadge } from '@/components/children/alerts';
import type { Nap } from '@/lib/activity/naps';
import { usePresence } from '@/lib/attendance/provider';
import type { RosterChild } from '@/lib/attendance/types';

interface ChildGridProps {
  readonly roster: readonly RosterChild[];
  readonly chosen: ReadonlySet<string>;
  readonly napOf: (child: RosterChild) => Nap | undefined;
  /** What a child must not eat, while a meal is logged (BR-05). */
  readonly showAllergies: boolean;
  readonly onToggle: (id: string) => void;
}

/** Who is in comes first. The others can still be chosen: this device may not know yet. */
export function ChildGrid({ roster, ...props }: ChildGridProps) {
  const t = useTranslations();
  const presence = usePresence();
  const present = roster.filter((child) => presence(child).state === 'present');
  const others = roster.filter((child) => !present.includes(child));

  if (roster.length === 0) {
    return (
      <div>
        <p className="text-h3 font-medium">{t('today.empty')}</p>
        <p className="mt-1 text-secondary">{t('today.emptyHint')}</p>
      </div>
    );
  }
  return (
    <>
      {present.length > 0 ? (
        <Tiles label={t('log.presentNow')} list={present} {...props} />
      ) : (
        <p className="text-secondary">{t('log.nobodyIn')}</p>
      )}
      {others.length > 0 ? (
        <>
          <h3 className="text-body-sm font-medium text-secondary">{t('log.notIn')}</h3>
          <Tiles label={t('log.notIn')} list={others} {...props} />
        </>
      ) : null}
    </>
  );
}

function Tiles({
  label,
  list,
  chosen,
  napOf,
  showAllergies,
  onToggle,
}: Omit<ChildGridProps, 'roster'> & { label: string; list: readonly RosterChild[] }) {
  const t = useTranslations('log');
  const locale = useLocale();
  const clock = useClock();
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-2 lg:grid-cols-3">
      {list.map((child) => {
        const on = chosen.has(child.id);
        const nap = napOf(child);
        const allergies = showAllergies
          ? child.alerts.filter(({ category }) => category === 'ALLERGY')
          : [];
        return (
          <li key={child.id} className="flex min-w-0">
            <button
              type="button"
              data-child={child.id}
              aria-pressed={on}
              onClick={() => onToggle(child.id)}
              className={cn(
                'focus-ring relative flex min-h-kiosk-action w-full min-w-0 flex-col justify-center gap-1 rounded-lg border p-2 text-start active:bg-sunken',
                on ? 'border-primary-600 bg-primary-100' : 'border-default bg-surface',
              )}
            >
              <span className="flex items-center gap-2">
                <RosterPhoto mediaId={child.photo_media_id} name={child.name[locale]} onTint={on} />
                <bdi className="line-clamp-2 min-w-0 font-medium">{child.name[locale]}</bdi>
              </span>
              {nap || allergies.length > 0 ? (
                <span className="flex flex-wrap gap-1">
                  {nap ? (
                    <Badge tone="info" icon={Moon}>
                      {t('sleepsSince', { time: clock(nap.startedAt) })}
                    </Badge>
                  ) : null}
                  {allergies.map((alert) => (
                    <AlertBadge key={alert.id} alert={alert} />
                  ))}
                </span>
              ) : null}
              {on ? (
                <span
                  aria-hidden
                  className="absolute end-1 top-1 rounded-full bg-primary-600 p-1 text-inverse"
                >
                  <Check className="size-4" />
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
