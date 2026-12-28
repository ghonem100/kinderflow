import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { OnlineStatus } from '@/components/online-status';
import { DataProvider } from '@/lib/api/provider';
import { requireSurface } from '@/lib/require-access';

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell access={await requireSurface('teacher')} raised="log" status={<OnlineStatus />}>
      <DataProvider surface="teacher">{children}</DataProvider>
    </AppShell>
  );
}
