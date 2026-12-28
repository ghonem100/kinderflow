import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console-shell';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <DataProvider surface="platform">
      <ConsoleShell access={await requireSurface('platform')}>{children}</ConsoleShell>
    </DataProvider>
  );
}
