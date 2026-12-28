import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { OfflineBanner } from '@/components/offline-banner';
import { OnlineStatus } from '@/components/online-status';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { DataProvider } from '@/lib/api/provider';
import { installableMetadata } from '@/lib/manifest';
import { WriteQueueProvider } from '@/lib/offline/provider';
import { requireSurface } from '@/lib/require-access';
import { pagesOf } from '@/lib/surfaces';

export const generateMetadata = () => installableMetadata('teacher');

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  const access = await requireSurface('teacher');
  return (
    <WriteQueueProvider surface="teacher">
      <ServiceWorkerSetup pages={pagesOf(access)} />
      <DataProvider surface="teacher">
        <AppShell access={access} raised="log" status={<OnlineStatus />} banner={<OfflineBanner />}>
          {children}
        </AppShell>
      </DataProvider>
    </WriteQueueProvider>
  );
}
