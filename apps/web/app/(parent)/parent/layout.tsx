import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { NotificationBell } from '@/components/notifications/bell';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { DataProvider } from '@/lib/api/provider';
import { installableMetadata } from '@/lib/manifest';
import { requireSurface } from '@/lib/require-access';
import { pagesOf } from '@/lib/surfaces';

export const generateMetadata = () => installableMetadata('parent');

export default async function ParentLayout({ children }: { children: ReactNode }) {
  const access = await requireSurface('parent');
  return (
    <DataProvider surface="parent">
      <ServiceWorkerSetup pages={pagesOf(access)} />
      <AppShell access={access} status={<NotificationBell surface="parent" />}>
        {children}
      </AppShell>
    </DataProvider>
  );
}
