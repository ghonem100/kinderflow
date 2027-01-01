'use client';

import { useTranslations } from 'next-intl';
import { Tabs } from '@/components/tabs';
import { Days } from './days';
import { PaperList } from './paper-list';
import { Requests } from './requests';
import { ReviewQueue } from './review';

const PANELS = { review: ReviewQueue, days: Days, requests: Requests, paper: PaperList } as const;
type Panel = keyof typeof PANELS;

export function AttendanceTabs() {
  const t = useTranslations('attendanceAdmin');
  return (
    <Tabs<Panel>
      label={t('tabs')}
      tabs={[
        { id: 'review', label: t('tabReview') },
        { id: 'days', label: t('tabDays') },
        { id: 'requests', label: t('tabRequests') },
        { id: 'paper', label: t('tabPaper') },
      ]}
    >
      {(id) => {
        const Content = PANELS[id];
        return <Content />;
      }}
    </Tabs>
  );
}
