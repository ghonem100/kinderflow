import type { ReactNode } from 'react';
import { GateShell } from '@/components/gate/shell';
import { ServiceWorkerSetup } from '@/components/service-worker';
import { DataProvider } from '@/lib/api/provider';
import { WriteQueueProvider } from '@/lib/offline/provider';
import { requireSurface } from '@/lib/require-access';
import { pagesOf } from '@/lib/surfaces';

export default async function GateLayout({ children }: { children: ReactNode }) {
  const access = await requireSurface('gate');
  return (
    <WriteQueueProvider surface="gate">
      <ServiceWorkerSetup pages={pagesOf(access)} />
      <DataProvider surface="gate">
        <GateShell>{children}</GateShell>
      </DataProvider>
    </WriteQueueProvider>
  );
}
