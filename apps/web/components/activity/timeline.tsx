'use client';

import type { components } from '@kf/contracts';
import { formatTime } from '@kf/i18n';
import { STATUS } from '@kf/ui';
import { StickyNote } from 'lucide-react';
import { useLocale } from 'next-intl';
import { Gallery } from '@/components/reports/gallery';
import { useDescribe } from './describe';

type Activity = components['schemas']['PublishedActivity'];

/** Entries of one day in order, each with its time, icon, words and photos (Design §05). */
export function Timeline({
  activities,
  timeZone,
}: {
  activities: readonly Activity[];
  timeZone: string;
}) {
  const locale = useLocale();
  const clock = (moment: string) => formatTime(moment, locale, { timeZone });
  const describe = useDescribe(clock);
  return (
    <ol className="flex flex-col gap-4">
      {activities.map(({ id, type, payload, occurred_at, media }) => {
        const { title, words } = describe(type, payload);
        const Icon = (STATUS.ActivityType[type] as { icon: typeof StickyNote } | undefined)?.icon;
        return (
          <li key={id} className="flex gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-600">
              {Icon ? <Icon aria-hidden className="size-5" /> : <StickyNote aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{title}</p>
              {words ? (
                <p dir="auto" className="whitespace-pre-line">
                  {words}
                </p>
              ) : null}
              <p className="text-body-sm text-secondary">{clock(occurred_at)}</p>
              {media.length > 0 ? (
                <div className="mt-2">
                  <Gallery photos={media} label={title} />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
