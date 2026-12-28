import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console-shell';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <ConsoleShell access={await requireSurface('platform')}>
      <DataProvider surface="platform">{children}</DataProvider>
    </ConsoleShell>
  );
}
