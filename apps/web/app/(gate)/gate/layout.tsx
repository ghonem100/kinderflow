import type { ReactNode } from 'react';
import { GateShell } from '@/components/gate-shell';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function GateLayout({ children }: { children: ReactNode }) {
  await requireSurface('gate');
  return (
    <GateShell>
      <DataProvider surface="gate">{children}</DataProvider>
    </GateShell>
  );
}
