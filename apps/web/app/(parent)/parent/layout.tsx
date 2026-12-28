import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { DataProvider } from '@/lib/api/provider';
import { installableMetadata } from '@/lib/manifest';
import { requireSurface } from '@/lib/require-access';
import { pagesOf } from '@/lib/surfaces';

export const generateMetadata = () => installableMetadata('parent');

export default async function ParentLayout({ children }: { children: ReactNode }) {
  const access = await requireSurface('parent');
  return (
    <AppShell access={access}>
      <ServiceWorkerSetup pages={pagesOf(access)} />
      <DataProvider surface="parent">{children}</DataProvider>
    </AppShell>
  );
}
