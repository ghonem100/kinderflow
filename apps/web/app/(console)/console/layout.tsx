import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console-shell';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <DataProvider surface="console">
      <ConsoleShell access={await requireSurface('console')}>{children}</ConsoleShell>
    </DataProvider>
  );
}
