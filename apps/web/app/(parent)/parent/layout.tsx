import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function ParentLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell access={await requireSurface('parent')}>
      <DataProvider surface="parent">{children}</DataProvider>
    </AppShell>
  );
}
