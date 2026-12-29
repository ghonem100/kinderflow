'use client';

import type { components } from '@kf/contracts';
import { formatTime } from '@kf/i18n';
import { STATUS } from '@kf/ui';
import { StickyNote } from 'lucide-react';
import { useLocale } from 'next-intl';
import { Gallery } from '@/components/reports/gallery';
import { useDescribe } from './describe';

type Activity = components['schemas']['PublishedActivity'];

/** Brings an entry of a timeline with `anchored` into view, and the focus with it. */
export function showActivity(id: string) {
  const entry = document.getElementById(`activity-${id}`);
  entry?.scrollIntoView({ block: 'center' });
  entry?.focus({ preventScroll: true });
}

/** Entries of one day in order, each with its time, icon, words and photos (Design §05). */
export function Timeline({
  activities,
  timeZone,
  anchored = false,
}: {
  activities: readonly Activity[];
  timeZone: string;
  /** For the one timeline of a page that `showActivity` leads to. */
  anchored?: boolean;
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
          <li
            key={id}
            {...(anchored ? { id: `activity-${id}`, tabIndex: -1 } : {})}
            className="flex gap-3 rounded-md outline-offset-4 outline-ai-600 focus:outline-2"
          >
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
