'use client';

import { DEFAULT_TIME_ZONE, formatTime } from '@kf/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { useViewer } from '@/components/roles';
import { dayIn } from '@/lib/attendance/view';
import { isolate } from '@/lib/isolate';
import type { Conversation } from './data';

/** The other side: for a parent the teacher or the office, for staff the parent, for a manager both. */
export function useTitle(): (
  conversation: Pick<Conversation, 'parent' | 'teacher' | 'content_access'>,
) => string {
  const t = useTranslations('messages');
  const { surface } = useViewer();
  return ({ parent, teacher, content_access }) => {
    const nursery = teacher ? isolate(teacher.name) : t('office');
    if (surface === 'parent') return nursery;
    return content_access === 'participant'
      ? isolate(parent.name)
      : t('between', { parent: isolate(parent.name), nursery });
  };
}

/** "at 08:00", or "tomorrow at 08:00". Quiet hours never reach further than the next day. */
export function useArrival(): (moment: string) => string {
  const t = useTranslations('messages');
  const locale = useLocale();
  return (moment) => {
    const today = dayIn(DEFAULT_TIME_ZONE, Date.now()) === dayIn(DEFAULT_TIME_ZONE, moment);
    return t(today ? 'arrivesAt' : 'arrivesTomorrow', { time: formatTime(moment, locale) });
  };
}
