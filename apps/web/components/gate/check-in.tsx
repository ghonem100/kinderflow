'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CheckInCard } from '@/components/attendance/check-in-card';
import type { RosterChild } from '@/lib/attendance/types';
import { BackButton } from './back-button';
import type { StepProps } from './gate';

export function CheckIn({
  child,
  onBack,
  onDone,
}: Pick<StepProps, 'onBack' | 'onDone'> & { child: RosterChild }) {
  const t = useTranslations('attendance');
  const locale = useLocale();
  return (
    <section className="mx-auto flex w-full max-w-form flex-1 flex-col gap-6">
      <h1 className="sr-only">{t('checkIn')}</h1>
      <BackButton onBack={onBack} />
      <CheckInCard
        child={child}
        onDone={({ kind }) =>
          onDone({
            text: t('checkedIn', { name: child.name[locale] }),
            tone: 'success',
            ...(kind === 'waiting' ? { note: t('saved') } : {}),
          })
        }
      />
    </section>
  );
}
