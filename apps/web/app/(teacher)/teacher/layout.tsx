import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { QueueNotices } from '@/components/attendance/queue-notices';
import { OfflineBanner } from '@/components/offline-banner';
import { OnlineStatus } from '@/components/online-status';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { DataProvider } from '@/lib/api/provider';
import { AttendanceProvider } from '@/lib/attendance/provider';
import { installableMetadata } from '@/lib/manifest';
import { requireSurface } from '@/lib/require-access';
import { pagesOf } from '@/lib/surfaces';

export const generateMetadata = () => installableMetadata('teacher');

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  const access = await requireSurface('teacher');
  return (
    <DataProvider surface="teacher">
      <ServiceWorkerSetup pages={pagesOf(access)} />
      <AttendanceProvider surface="teacher">
        <AppShell
          access={access}
          raised="log"
          status={<OnlineStatus />}
          banner={
            <>
              <OfflineBanner />
              <QueueNotices />
            </>
          }
        >
          {children}
        </AppShell>
      </AttendanceProvider>
    </DataProvider>
  );
}
